import { NextRequest } from "next/server";
import { getSupabaseServer } from "./supabaseServer";
import { getClientIpHash, isUuid } from "./security";
import { recordLocalActivity } from "./localAuditStore";
import type { IgUser } from "./followStats";

export type ActivityEventType =
  | "sync_completed"
  | "sync_failed"
  | "demo_scan"
  | "pdf_downloaded"
  | "pro_activated"
  | "plan_switched"
  | "backfill_snapshot"
  | "payment_initiated"
  | "payment_completed";

export type RecordActivityInput = {
  userId?: string | null;
  igUsername?: string | null;
  igUserId?: string | null;
  eventType: ActivityEventType;
  source?: "web" | "extension";
  details?: Record<string, unknown>;
  followersCount?: number;
  followingCount?: number;
  plan?: "free" | "pro";
  proKeyUsed?: string | null;
  req?: NextRequest;
  snapshotData?: {
    id?: string;
    syncedAt?: string;
    notFollowingBack?: IgUser[];
    youDontFollowBack?: IgUser[];
    mutuals?: IgUser[];
  };
};

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

/**
 * Persists user stats, snapshots, and audit logs.
 * Primary store: Supabase cloud PostgreSQL.
 * Automatic fallback: local .followmatrix-audit.json when Supabase is unreachable.
 */
export async function recordUserActivity(input: RecordActivityInput): Promise<void> {
  const nowIso = new Date().toISOString();
  const monthKey = currentMonthKey();
  const source = input.source === "extension" ? "extension" : "web";
  const cleanUserId = isUuid(input.userId) ? input.userId.trim() : null;
  const cleanUsername = input.igUsername
    ? String(input.igUsername).trim().replace(/^@/, "").slice(0, 64)
    : null;
  const ipHash = input.req ? getClientIpHash(input.req) : null;
  const userAgent = input.req
    ? (input.req.headers.get("user-agent") || "").slice(0, 180)
    : null;

  const supabase = getSupabaseServer();
  let cloudSaved = false;

  if (supabase) {
    try {
      if (cleanUserId) {
        const { data: existing, error: fetchErr } = await supabase
          .from("app_users")
          .select(
            "id, ig_username, ig_user_id, plan, pro_key_used, total_scans, monthly_scans, usage_month, pdf_downloads, last_followers_count, last_following_count"
          )
          .eq("id", cleanUserId)
          .maybeSingle();

        if (!fetchErr) {
          const isScan =
            input.eventType === "sync_completed" || input.eventType === "demo_scan";
          const isBackfillInitial =
            input.eventType === "backfill_snapshot" &&
            (!existing || (existing.total_scans || 0) === 0);
          const isPdf = input.eventType === "pdf_downloaded";

          const prevMonthly =
            existing?.usage_month === monthKey ? existing.monthly_scans || 0 : 0;

          const resolvedUsername =
            cleanUsername && !/^ig_\d+$/i.test(cleanUsername)
              ? cleanUsername
              : existing?.ig_username || cleanUsername || null;

          const { error: upsertErr } = await supabase.from("app_users").upsert(
            {
              id: cleanUserId,
              ig_username: resolvedUsername,
              ig_user_id: input.igUserId || existing?.ig_user_id || null,
              plan: input.plan || existing?.plan || "free",
              pro_key_used: input.proKeyUsed || existing?.pro_key_used || null,
              total_scans:
                (existing?.total_scans || 0) + (isScan || isBackfillInitial ? 1 : 0),
              monthly_scans:
                prevMonthly + (isScan || isBackfillInitial ? 1 : 0),
              usage_month: monthKey,
              pdf_downloads: (existing?.pdf_downloads || 0) + (isPdf ? 1 : 0),
              last_followers_count:
                typeof input.followersCount === "number"
                  ? input.followersCount
                  : existing?.last_followers_count || 0,
              last_following_count:
                typeof input.followingCount === "number"
                  ? input.followingCount
                  : existing?.last_following_count || 0,
              source,
              first_seen_at: existing ? undefined : nowIso,
              last_seen_at: nowIso,
            },
            { onConflict: "id" }
          );

          if (!upsertErr) {
            cloudSaved = true;
          }

          if (input.snapshotData && input.eventType !== "demo_scan") {
            const syncedAt = input.snapshotData.syncedAt || nowIso;
            const nfb = input.snapshotData.notFollowingBack || [];
            const ydfb = input.snapshotData.youDontFollowBack || [];
            const mut = input.snapshotData.mutuals || [];

            const { data: dupSnap } = await supabase
              .from("snapshots")
              .select("id")
              .eq("user_id", cleanUserId)
              .eq("synced_at", syncedAt)
              .maybeSingle();

            if (!dupSnap) {
              const rawFollowers = [...mut, ...ydfb];
              const rawFollowing = [...mut, ...nfb];
              await supabase.from("snapshots").insert({
                user_id: cleanUserId,
                account_username: resolvedUsername,
                synced_at: syncedAt,
                followers_count:
                  typeof input.followersCount === "number"
                    ? input.followersCount
                    : rawFollowers.length,
                following_count:
                  typeof input.followingCount === "number"
                    ? input.followingCount
                    : rawFollowing.length,
                mutuals_count: mut.length,
                you_dont_follow_back_count: ydfb.length,
                source,
                not_following_back: nfb.map((u) => u.username),
                raw_followers: rawFollowers,
                raw_following: rawFollowing,
              });
            }
          }
        }
      }

      const { error: logErr } = await supabase.from("activity_logs").insert({
        user_id: cleanUserId,
        ig_username: cleanUsername,
        event_type: input.eventType,
        source,
        details: input.details || {},
        ip_hash: ipHash,
        user_agent: userAgent,
      });
      if (!logErr) cloudSaved = true;
    } catch (err) {
      console.warn("Supabase telemetry unavailable, writing local fallback:", err);
    }
  }

  // Always mirror locally in dev or when Supabase is unreachable so zero events are lost
  if (!cloudSaved || process.env.NODE_ENV !== "production") {
    recordLocalActivity({
      userId: cleanUserId,
      igUsername: cleanUsername,
      igUserId: input.igUserId,
      eventType: input.eventType,
      source,
      details: input.details,
      followersCount: input.followersCount,
      followingCount: input.followingCount,
      plan: input.plan,
      proKeyUsed: input.proKeyUsed,
      ipHash,
      userAgent,
      snapshotData: input.snapshotData,
    });
  }
}
