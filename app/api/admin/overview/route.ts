import { NextRequest } from "next/server";
import { getSupabaseServer, isSupabaseConfigured } from "@/lib/supabaseServer";
import { readLocalAuditDb } from "@/lib/localAuditStore";
import { computeFollowDiff, IgUser } from "@/lib/followStats";
import { noStoreJson, requireAdmin } from "@/lib/apiHelpers";
import { formatMinorAmount } from "@/lib/pricing";
import { getRazorpayConfig } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const eventFilter = url.searchParams.get("event")?.trim() || "";
  const searchFilter = url.searchParams.get("q")?.trim().toLowerCase() || "";

  const supabase = getSupabaseServer();
  const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL?.trim());
  const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const hasAdminSecret = Boolean(process.env.ADMIN_SECRET?.trim());
  const razorpay = getRazorpayConfig();

  let supabaseConnected = false;
  let latencyMs: number | null = null;
  let dbError: string | null = null;

  let cloudUsers: any[] = [];
  let cloudLogs: any[] = [];
  let cloudLicenses: any[] = [];
  let cloudSnapsRaw: any[] = [];

  if (supabase && isSupabaseConfigured()) {
    const start = Date.now();
    try {
      const [usersRes, logsRes, licensesRes, snapshotsRes] = await Promise.all([
        supabase
          .from("app_users")
          .select("*")
          .order("last_seen_at", { ascending: false })
          .limit(300),
        supabase
          .from("activity_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(300),
        supabase
          .from("pro_licenses")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
        supabase
          .from("snapshots")
          .select(
            "id, user_id, account_username, synced_at, followers_count, following_count, mutuals_count, you_dont_follow_back_count, raw_followers, raw_following, source, created_at"
          )
          .order("synced_at", { ascending: false })
          .limit(120),
      ]);
      latencyMs = Date.now() - start;

      const firstErr =
        usersRes.error || logsRes.error || licensesRes.error || snapshotsRes.error;
      if (!firstErr) {
        supabaseConnected = true;
        cloudUsers = usersRes.data || [];
        cloudLogs = logsRes.data || [];
        cloudLicenses = licensesRes.data || [];
        cloudSnapsRaw = snapshotsRes.data || [];
      } else {
        dbError = firstErr.message;
      }
    } catch (err) {
      latencyMs = Date.now() - start;
      dbError = err instanceof Error ? err.message : "Failed to reach Supabase";
    }
  }

  // Use Supabase as single source of truth when connected; fall back to local JSON only if offline
  const localDb = supabaseConnected ? null : readLocalAuditDb();

  const users = (supabaseConnected ? cloudUsers : Object.values(localDb!.users)).sort(
    (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()
  );

  const allLogsSorted = (supabaseConnected ? cloudLogs : localDb!.logs).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  // Extract deduplicated verified Razorpay payments from activity_logs (works before & after optional payments table migration)
  const seenPaymentIds = new Set<string>();
  const payments: Array<{
    payment_id: string;
    order_id: string;
    user_id: string | null;
    ig_username: string | null;
    plan_tier: string;
    plan_label: string;
    currency: "INR" | "USD";
    amount_minor: number;
    display_price: string;
    expires_at: string | null;
    source: string;
    via: string;
    created_at: string;
  }> = [];

  for (const log of allLogsSorted) {
    if (log.event_type !== "payment_completed") continue;
    const d = (log.details || {}) as Record<string, any>;
    const pid = typeof d.paymentId === "string" ? d.paymentId : "";
    if (!pid || seenPaymentIds.has(pid)) continue;
    seenPaymentIds.add(pid);
    const curr = d.currency === "USD" ? "USD" : "INR";
    const amt = typeof d.amountMinor === "number" ? d.amountMinor : 0;
    payments.push({
      payment_id: pid,
      order_id: typeof d.orderId === "string" ? d.orderId : "—",
      user_id: log.user_id || null,
      ig_username: log.ig_username || null,
      plan_tier: typeof d.planId === "string" ? d.planId : "1m",
      plan_label: typeof d.planLabel === "string" ? d.planLabel : String(d.planId || "Pro"),
      currency: curr,
      amount_minor: amt,
      display_price:
        typeof d.displayPrice === "string"
          ? d.displayPrice
          : formatMinorAmount(amt, curr),
      expires_at: typeof d.expiresAt === "string" ? d.expiresAt : null,
      source: log.source || "web",
      via: typeof d.via === "string" ? d.via : "checkout_verify",
      created_at: log.created_at,
    });
  }

  let inrMinor = 0;
  let usdMinor = 0;
  for (const p of payments) {
    if (p.currency === "USD") usdMinor += p.amount_minor;
    else inrMinor += p.amount_minor;
  }

  let logs = [...allLogsSorted];

  const totalLogsCount = logs.length;
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const eventsLast24h = logs.filter(
    (l) => new Date(l.created_at).getTime() >= dayAgo
  ).length;

  if (eventFilter) {
    logs = logs.filter((l) => l.event_type === eventFilter);
  }
  if (searchFilter) {
    logs = logs.filter(
      (l) =>
        (l.ig_username || "").toLowerCase().includes(searchFilter) ||
        (l.user_id || "").toLowerCase().includes(searchFilter) ||
        (l.event_type || "").toLowerCase().includes(searchFilter)
    );
  }

  const licenses = (
    supabaseConnected ? cloudLicenses : Object.values(localDb!.licenses)
  ).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const snapshots = supabaseConnected
    ? cloudSnapsRaw.map((sn: any) => {
        const rawFollowers: IgUser[] = Array.isArray(sn.raw_followers)
          ? sn.raw_followers
          : [];
        const rawFollowing: IgUser[] = Array.isArray(sn.raw_following)
          ? sn.raw_following
          : [];
        const diff = computeFollowDiff(rawFollowers, rawFollowing);
        return {
          id: sn.id,
          user_id: sn.user_id,
          account_username: sn.account_username || null,
          synced_at: sn.synced_at,
          followers_count: sn.followers_count,
          following_count: sn.following_count,
          mutuals_count: sn.mutuals_count || diff.mutuals.length,
          not_following_back_count: diff.notFollowingBack.length,
          you_dont_follow_back_count:
            sn.you_dont_follow_back_count || diff.youDontFollowBack.length,
          not_following_back: diff.notFollowingBack,
          you_dont_follow_back: diff.youDontFollowBack,
          mutuals: diff.mutuals,
          source: sn.source || "extension",
          created_at: sn.created_at,
        };
      })
    : [...localDb!.snapshots].sort(
        (a, b) => new Date(b.synced_at).getTime() - new Date(a.synced_at).getTime()
      );

  const summary = {
    totalUsers: users.length,
    proUsers: users.filter((u) => u.plan === "pro").length,
    freeUsers: users.filter((u) => u.plan !== "pro").length,
    totalScans: users.reduce((acc, u) => acc + (u.total_scans || 0), 0),
    totalPdfs: users.reduce((acc, u) => acc + (u.pdf_downloads || 0), 0),
    totalSnapshots: snapshots.length,
    activeLicenses: licenses.filter((l) => l.active).length,
    eventsLast24h,
    totalPayments: payments.length,
    revenueInr: formatMinorAmount(inrMinor, "INR"),
    revenueUsd: formatMinorAmount(usdMinor, "USD"),
  };

  return noStoreJson({
    storageMode: supabaseConnected ? "Supabase Cloud" : "Local Fallback",
    health: {
      connected: supabaseConnected,
      latencyMs,
      error: dbError,
      env: {
        supabaseUrl: hasSupabaseUrl,
        supabaseServiceKey: hasServiceKey,
        adminSecret: hasAdminSecret,
        razorpayConfigured: razorpay.configured,
        razorpayMode: razorpay.mode,
        razorpayWebhook: razorpay.webhookConfigured,
      },
      razorpay: {
        configured: razorpay.configured,
        mode: razorpay.mode,
        webhookConfigured: razorpay.webhookConfigured,
      },
      tables: {
        app_users: users.length,
        snapshots: snapshots.length,
        activity_logs: totalLogsCount,
        pro_licenses: licenses.length,
        payments: payments.length,
      },
    },
    summary,
    users,
    logs: logs.slice(0, 300),
    licenses,
    payments,
    snapshots: snapshots.slice(0, 120),
  });
}
