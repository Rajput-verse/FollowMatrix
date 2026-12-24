import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { attachUserCookie, getUserIdFromCookie } from "@/lib/userSession";
import { checkRateLimit } from "@/lib/rateLimit";
import { deriveExtensionUserId, getClientIpHash, isUuid } from "@/lib/security";
import { ActivityEventType, recordUserActivity } from "@/lib/telemetryServer";
import type { IgUser } from "@/lib/followStats";

const ALLOWED_EVENTS = new Set<ActivityEventType>([
  "sync_completed",
  "sync_failed",
  "demo_scan",
  "pdf_downloaded",
  "pro_activated",
  "plan_switched",
  "backfill_snapshot",
]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function sanitizeCompactUsers(raw: unknown): IgUser[] {
  if (!Array.isArray(raw)) return [];
  const out: IgUser[] = [];
  for (const item of raw.slice(0, 15000)) {
    if (item && typeof item.username === "string" && item.username.trim()) {
      out.push({
        username: item.username.trim().slice(0, 64),
        pk:
          item.pk !== undefined && item.pk !== null && String(item.pk).trim()
            ? String(item.pk).trim().slice(0, 40)
            : undefined,
        full_name:
          typeof item.full_name === "string" ? item.full_name.slice(0, 80) : "",
        is_verified: Boolean(item.is_verified),
      });
    }
  }
  return out;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`track:${getClientIpHash(req)}`, 80, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      { status: 429, headers: CORS_HEADERS }
    );
  }

  const body = await req.json().catch(() => null);
  const eventType = body?.eventType as ActivityEventType;
  if (!eventType || !ALLOWED_EVENTS.has(eventType)) {
    return NextResponse.json(
      { error: "Invalid eventType" },
      { status: 400, headers: CORS_HEADERS }
    );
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

  const res = NextResponse.json(
    { ok: true, userId: finalUserId },
    { headers: CORS_HEADERS }
  );
  return shouldAttachCookie ? attachUserCookie(res, finalUserId) : res;
}
