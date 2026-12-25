import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabaseServer";
import { isValidProKey } from "@/lib/followStats";
import { attachUserCookie, getUserIdFromCookie } from "@/lib/userSession";
import { checkRateLimit } from "@/lib/rateLimit";
import { deriveExtensionUserId, getClientIpHash } from "@/lib/security";
import { recordUserActivity } from "@/lib/telemetryServer";
import { readLocalAuditDb, writeLocalAuditDb } from "@/lib/localAuditStore";
import { corsJson, corsOptions } from "@/lib/apiHelpers";

export async function OPTIONS() {
  return corsOptions();
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`lic:${getClientIpHash(req)}`, 15, 60_000);
  if (!rl.allowed) {
    return corsJson(
      { ok: false, error: `Too many attempts. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  const body = await req.json().catch(() => ({}));
  const demo = Boolean(body?.demo);
  const rawKey = typeof body?.key === "string" ? body.key.trim().toUpperCase() : "";
  const keyToCheck = demo ? "FM-PRO-2026" : rawKey;

  if (!keyToCheck) {
    return corsJson({ ok: false, error: "License key is required." }, 400);
  }

  const source = body?.source === "extension" ? "extension" : "web";
  const igUserId =
    typeof body?.igUserId === "string" && body.igUserId.trim()
      ? body.igUserId.trim().slice(0, 64)
      : null;
  const igUsername =
    typeof body?.igUsername === "string"
      ? body.igUsername.trim().replace(/^@/, "").slice(0, 64)
      : null;

  let userId = getUserIdFromCookie(req);
  let attachWebCookie = false;
  if (!userId) {
    if (source === "extension" && igUserId) {
      userId = deriveExtensionUserId(igUserId);
    } else {
      userId = randomUUID();
      if (source === "web") attachWebCookie = true;
    }
  }

  let planTier = "demo";
  let verified = false;
  let supabaseReachable = false;

  // 1. Primary: validate against Supabase pro_licenses
  const supabase = getSupabaseServer();
  if (supabase) {
    const { data: row, error } = await supabase
      .from("pro_licenses")
      .select("key_code, plan_tier, max_uses, used_count, active, expires_at")
      .eq("key_code", keyToCheck)
      .maybeSingle();

    if (!error) {
      supabaseReachable = true;
      if (row) {
        if (!row.active) {
          return corsJson({ ok: false, error: "This license key has been revoked." }, 403);
        }
        if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
          return corsJson({ ok: false, error: "This license key has expired." }, 403);
        }
        if (row.used_count >= row.max_uses) {
          return corsJson(
            { ok: false, error: "This license key has reached its activation limit." },
            403
          );
        }
        verified = true;
        planTier = row.plan_tier || "pro";
        await supabase
          .from("pro_licenses")
          .update({ used_count: (row.used_count || 0) + 1 })
          .eq("key_code", row.key_code);
      }
    }
  }

  // 2. Fallback: local store when Supabase is offline/unconfigured
  if (!supabaseReachable) {
    const localDb = readLocalAuditDb();
    const localLic = localDb.licenses[keyToCheck];
    if (localLic) {
      if (!localLic.active) {
        return corsJson({ ok: false, error: "This license key has been revoked." }, 403);
      }
      if (localLic.expires_at && new Date(localLic.expires_at).getTime() < Date.now()) {
        return corsJson({ ok: false, error: "This license key has expired." }, 403);
      }
      if (localLic.used_count >= localLic.max_uses) {
        return corsJson(
          { ok: false, error: "This license key has reached its activation limit." },
          403
        );
      }
      verified = true;
      planTier = localLic.plan_tier || "pro";
      localLic.used_count = (localLic.used_count || 0) + 1;
      writeLocalAuditDb(localDb);
    } else if (isValidProKey(keyToCheck)) {
      verified = true;
      planTier = keyToCheck === "FM-PRO-2026" ? "demo" : "pro";
    }
  }

  if (!verified) {
    return corsJson(
      { ok: false, error: "Invalid or unregistered Pro license key." },
      401
    );
  }

  await recordUserActivity({
    userId,
    igUsername,
    igUserId,
    eventType: "pro_activated",
    source,
    plan: "pro",
    proKeyUsed: keyToCheck,
    details: { planTier, demo, keyCode: keyToCheck },
    req,
  });

  const res = corsJson({ ok: true, plan: "pro", planTier, keyCode: keyToCheck });
  return attachWebCookie ? attachUserCookie(res, userId) : res;
}
