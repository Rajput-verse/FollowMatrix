import { NextRequest } from "next/server";
import { getSupabaseServer } from "@/lib/supabaseServer";
import { readLocalAuditDb } from "@/lib/localAuditStore";
import { checkRateLimit } from "@/lib/rateLimit";
import { deriveExtensionUserId, getClientIpHash } from "@/lib/security";
import { corsJson, corsOptions } from "@/lib/apiHelpers";

export const dynamic = "force-dynamic";

const DEFAULT_OWNER_VIP_USERNAMES = ["_krishrajput_18", "bhumikarajput_30"];

function getOwnerVipUsernames(): Set<string> {
  const fromEnv = (process.env.OWNER_VIP_USERNAMES || "")
    .split(",")
    .map((s) => s.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_OWNER_VIP_USERNAMES, ...fromEnv]);
}

export async function OPTIONS() {
  return corsOptions();
}

/**
 * Checks whether an Instagram account has an active Pro plan on the backend.
 * Users never see or enter license keys — Pro unlocks automatically after payment,
 * when enabled by the owner in /admin, or for permanent Owner VIP accounts.
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`plan_status:${getClientIpHash(req)}`, 60, 60_000);
  if (!rl.allowed) {
    return corsJson(
      { ok: false, error: `Too many checks. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  const body = await req.json().catch(() => ({}));
  const igUserId =
    typeof body?.igUserId === "string" && body.igUserId.trim()
      ? body.igUserId.trim().slice(0, 64)
      : null;
  const igUsername =
    typeof body?.igUsername === "string" && body.igUsername.trim()
      ? body.igUsername.trim().replace(/^@/, "").toLowerCase().slice(0, 64)
      : null;

  if (!igUserId && !igUsername) {
    return corsJson({ ok: true, plan: "free", found: false });
  }

  // Permanent Owner VIP accounts always get Pro free without ever paying
  if (igUsername && getOwnerVipUsernames().has(igUsername)) {
    return corsJson({
      ok: true,
      found: true,
      plan: "pro",
      ownerVip: true,
      igUsername,
    });
  }

  const derivedId = igUserId ? deriveExtensionUserId(igUserId) : null;
  const supabase = getSupabaseServer();

  if (supabase) {
    let row: { id: string; plan: string; ig_username: string | null } | null = null;
    let queryError = false;

    if (derivedId) {
      const { data, error } = await supabase
        .from("app_users")
        .select("id, plan, ig_username")
        .eq("id", derivedId)
        .maybeSingle();
      if (error) queryError = true;
      else if (data) row = data;
    }

    if (!row && !queryError && igUsername) {
      const { data, error } = await supabase
        .from("app_users")
        .select("id, plan, ig_username")
        .ilike("ig_username", igUsername)
        .order("last_seen_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) queryError = true;
      else if (data) row = data;
    }

    if (!queryError) {
      return corsJson({
        ok: true,
        found: Boolean(row),
        plan: row?.plan === "pro" ? "pro" : "free",
        igUsername: row?.ig_username || igUsername,
      });
    }
  }

  // Offline fallback
  const localDb = readLocalAuditDb();
  const localUser =
    (derivedId && localDb.users[derivedId]) ||
    (igUsername
      ? Object.values(localDb.users).find(
          (u) => (u.ig_username || "").toLowerCase() === igUsername
        )
      : null) ||
    null;

  return corsJson({
    ok: true,
    found: Boolean(localUser),
    plan: localUser?.plan === "pro" ? "pro" : "free",
    igUsername: localUser?.ig_username || igUsername,
  });
}
