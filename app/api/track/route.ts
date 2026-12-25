import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { attachUserCookie, getUserIdFromCookie } from "@/lib/userSession";
import { checkRateLimit } from "@/lib/rateLimit";
import { deriveExtensionUserId, getClientIpHash, isUuid } from "@/lib/security";
import { ActivityEventType, recordUserActivity } from "@/lib/telemetryServer";
import { corsJson, corsOptions, sanitizeCompactUsers } from "@/lib/apiHelpers";

const ALLOWED_EVENTS = new Set<ActivityEventType>([
  "sync_completed",
  "sync_failed",
  "demo_scan",
  "pdf_downloaded",
  "pro_activated",
  "plan_switched",
  "backfill_snapshot",
]);

export async function OPTIONS() {
  return corsOptions();
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`track:${getClientIpHash(req)}`, 80, 60_000);
  if (!rl.allowed) {
    return corsJson({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }, 429);
  }

  const body = await req.json().catch(() => null);
  const eventType = body?.eventType as ActivityEventType;
  if (!eventType || !ALLOWED_EVENTS.has(eventType)) {
    return corsJson({ error: "Invalid eventType" }, 400);
  }

  const source = body?.source === "extension" ? "extension" : "web";
  const igUserId =
    typeof body?.igUserId === "string" && body.igUserId.trim()
      ? body.igUserId.trim().slice(0, 64)
      : null;

  let finalUserId = getUserIdFromCookie(req) || "";
  let shouldAttachCookie = false;

  if (!finalUserId) {
    const rawClientId =
      typeof body?.clientId === "string" ? body.clientId.trim() : "";
    if (source === "extension" && igUserId) {
      finalUserId = deriveExtensionUserId(igUserId);
    } else if (isUuid(rawClientId)) {
      finalUserId = rawClientId;
    } else {
      finalUserId = randomUUID();
      if (source === "web") shouldAttachCookie = true;
    }
  }

  const igUsername =
    typeof body?.igUsername === "string"
      ? body.igUsername.trim().replace(/^@/, "").slice(0, 64)
      : null;

  const plan =
    body?.plan === "pro" ? "pro" : body?.plan === "free" ? "free" : undefined;

  const details =
    body?.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? body.details
      : {};

  const rawSnap =
    body?.snapshotData && typeof body.snapshotData === "object"
      ? body.snapshotData
      : null;

  const snapshotData = rawSnap
    ? {
        id: typeof rawSnap.id === "string" ? rawSnap.id.slice(0, 64) : undefined,
        syncedAt:
          typeof rawSnap.syncedAt === "string" ? rawSnap.syncedAt : undefined,
        notFollowingBack: sanitizeCompactUsers(rawSnap.notFollowingBack),
        youDontFollowBack: sanitizeCompactUsers(rawSnap.youDontFollowBack),
        mutuals: sanitizeCompactUsers(rawSnap.mutuals),
      }
    : undefined;

  await recordUserActivity({
    userId: finalUserId,
    igUsername,
    igUserId,
    eventType,
    source,
    details,
    followersCount:
      typeof body?.followersCount === "number" ? body.followersCount : undefined,
    followingCount:
      typeof body?.followingCount === "number" ? body.followingCount : undefined,
    plan,
    proKeyUsed:
      typeof body?.proKeyUsed === "string" ? body.proKeyUsed.slice(0, 48) : undefined,
    req,
    snapshotData,
  });

  const res = corsJson({ ok: true, userId: finalUserId });
  return shouldAttachCookie ? attachUserCookie(res, finalUserId) : res;
}
