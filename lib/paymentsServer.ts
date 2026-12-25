import { NextRequest } from "next/server";
import { getSupabaseServer } from "./supabaseServer";
import { deriveExtensionUserId, getClientIpHash } from "./security";
import {
  CurrencyCode,
  formatMinorAmount,
  getPlanQuote,
  PlanId,
} from "./pricing";
import {
  readLocalAuditDb,
  recordLocalActivity,
  writeLocalAuditDb,
} from "./localAuditStore";

export type GrantProPaymentInput = {
  orderId: string;
  paymentId: string;
  planId: PlanId;
  currency: CurrencyCode;
  amountMinor?: number;
  igUsername: string;
  igUserId?: string | null;
  source?: "web" | "extension";
  via: "checkout_verify" | "webhook";
  req?: NextRequest;
  dbPath?: string;
};

export type GrantProPaymentResult = {
  ok: true;
  alreadyProcessed: boolean;
  userId: string;
  igUsername: string;
  planId: PlanId;
  currency: CurrencyCode;
  amountMinor: number;
  displayPrice: string;
  expiresAt: string;
  paymentId: string;
  orderId: string;
};

export function normalizeIgUsername(raw: string | null | undefined): string {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-zA-Z0-9._]/g, "")
    .slice(0, 64);
}

export function buildRazorpayGrantTag(planId: PlanId, paymentId: string): string {
  const suffix = paymentId.replace(/[^a-zA-Z0-9]/g, "").slice(-10) || "PAID";
  return `RZP:${planId.toUpperCase()}:${suffix}`;
}

/**
 * Unlocks FOLLOWMATRIX Pro for an Instagram account after verified Razorpay payment.
 * Idempotent by paymentId so verify + webhook calls never duplicate records or revenue.
 */
export async function grantProAfterPayment(
  input: GrantProPaymentInput
): Promise<GrantProPaymentResult> {
  const quote = getPlanQuote(input.planId, input.currency);
  const amountMinor =
    typeof input.amountMinor === "number" && input.amountMinor > 0
      ? input.amountMinor
      : quote.amountMinor;
  const displayPrice = formatMinorAmount(amountMinor, input.currency);
  const cleanUsername = normalizeIgUsername(input.igUsername);
  const cleanIgUserId = input.igUserId ? String(input.igUserId).trim().slice(0, 64) : null;
  const source = input.source === "extension" ? "extension" : "web";
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(
    now + quote.durationDays * 24 * 60 * 60 * 1000
  ).toISOString();
  const grantTag = buildRazorpayGrantTag(input.planId, input.paymentId);
  const derivedUserId = cleanIgUserId
    ? deriveExtensionUserId(cleanIgUserId)
    : deriveExtensionUserId(`handle:${cleanUsername.toLowerCase()}`);

  const ipHash = input.req ? getClientIpHash(input.req) : null;
  const userAgent = input.req
    ? (input.req.headers.get("user-agent") || "").slice(0, 180)
    : null;

  const paymentDetails = {
    provider: "razorpay",
    orderId: input.orderId,
    paymentId: input.paymentId,
    planId: quote.id,
    planLabel: quote.label,
    durationDays: quote.durationDays,
    currency: input.currency,
    amountMinor,
    displayPrice,
    expiresAt,
    via: input.via,
  };

  let alreadyProcessed = false;
  let resolvedUserId = derivedUserId;
  const supabase = input.dbPath ? null : getSupabaseServer();
  let cloudSaved = false;

  if (supabase) {
    try {
      // 1. Idempotency check in activity_logs (works even without optional payments table)
      const { data: existingLogs } = await supabase
        .from("activity_logs")
        .select("id, user_id, details")
        .eq("event_type", "payment_completed")
        .order("created_at", { ascending: false })
        .limit(100);

      const dupLog = (existingLogs || []).find(
        (l: any) => l?.details?.paymentId === input.paymentId
      );
      if (dupLog) {
        alreadyProcessed = true;
        if (dupLog.user_id) resolvedUserId = dupLog.user_id;
      }

      // 2. Find matching app_users rows by derivedId OR ig_username (case-insensitive)
      const matchedIds = new Set<string>();
      const { data: byId } = await supabase
        .from("app_users")
        .select("id")
        .eq("id", derivedUserId)
        .maybeSingle();
      if (byId?.id) matchedIds.add(byId.id);

      if (cleanUsername) {
        const { data: byName } = await supabase
          .from("app_users")
          .select("id")
          .ilike("ig_username", cleanUsername)
          .limit(5);
        for (const row of byName || []) {
          if (row?.id) matchedIds.add(row.id);
        }
      }

      if (matchedIds.size > 0) {
        const ids = Array.from(matchedIds);
        resolvedUserId = ids[0];
        const { error: updErr } = await supabase
          .from("app_users")
          .update({
            plan: "pro",
            pro_key_used: grantTag,
            ig_username: cleanUsername || undefined,
            last_seen_at: nowIso,
          })
          .in("id", ids);
        if (!updErr) cloudSaved = true;
      } else {
        const { error: insErr } = await supabase.from("app_users").upsert(
          {
            id: derivedUserId,
            ig_username: cleanUsername || null,
            ig_user_id: cleanIgUserId,
            plan: "pro",
            pro_key_used: grantTag,
            total_scans: 0,
            monthly_scans: 0,
            usage_month: nowIso.slice(0, 7),
            pdf_downloads: 0,
            last_followers_count: 0,
            last_following_count: 0,
            source,
            first_seen_at: nowIso,
            last_seen_at: nowIso,
          },
          { onConflict: "id" }
        );
        if (!insErr) cloudSaved = true;
      }

      // 3. Best-effort insert into dedicated payments table (if migrated in Supabase)
      try {
        await supabase.from("payments").upsert(
          {
            razorpay_payment_id: input.paymentId,
            razorpay_order_id: input.orderId,
            user_id: resolvedUserId,
            ig_username: cleanUsername || null,
            ig_user_id: cleanIgUserId,
            plan_tier: quote.id,
            currency: input.currency,
            amount_minor: amountMinor,
            display_price: displayPrice,
            status: "captured",
            source,
            expires_at: expiresAt,
            created_at: nowIso,
          },
          { onConflict: "razorpay_payment_id" }
        );
      } catch {
        // Optional table — activity_logs + app_users already hold full payment audit record
      }

      // 4. Write audit log once per paymentId
      if (!alreadyProcessed) {
        const { error: logErr } = await supabase.from("activity_logs").insert({
          user_id: resolvedUserId,
          ig_username: cleanUsername || null,
          event_type: "payment_completed",
          source,
          details: paymentDetails,
          ip_hash: ipHash,
          user_agent: userAgent,
        });
        if (!logErr) cloudSaved = true;
      }
    } catch (err) {
      console.warn("Supabase payment persistence warning, using local fallback:", err);
    }
  }

  // Always mirror in dev / tests / offline fallback
  if (input.dbPath || !cloudSaved || process.env.NODE_ENV !== "production") {
    const localDb = readLocalAuditDb(input.dbPath);
    const localDup = localDb.logs.find(
      (l) =>
        l.event_type === "payment_completed" &&
        l.details?.paymentId === input.paymentId
    );
    if (localDup) {
      alreadyProcessed = true;
    }

    // Upgrade any matching local user by username too
    for (const u of Object.values(localDb.users)) {
      if (
        cleanUsername &&
        (u.ig_username || "").toLowerCase() === cleanUsername.toLowerCase()
      ) {
        u.plan = "pro";
        u.pro_key_used = grantTag;
        u.last_seen_at = nowIso;
        resolvedUserId = u.id;
      }
    }
    writeLocalAuditDb(localDb, input.dbPath);

    if (!localDup) {
      recordLocalActivity({
        userId: resolvedUserId,
        igUsername: cleanUsername || null,
        igUserId: cleanIgUserId,
        eventType: "payment_completed",
        source,
        plan: "pro",
        proKeyUsed: grantTag,
        details: paymentDetails,
        ipHash,
        userAgent,
        dbPath: input.dbPath,
      });
    }
  }

  return {
    ok: true,
    alreadyProcessed,
    userId: resolvedUserId,
    igUsername: cleanUsername,
    planId: quote.id,
    currency: input.currency,
    amountMinor,
    displayPrice,
    expiresAt,
    paymentId: input.paymentId,
    orderId: input.orderId,
  };
}
