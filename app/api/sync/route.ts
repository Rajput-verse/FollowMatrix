import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { computeFollowDiff, IgUser } from "@/lib/followStats";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIpHash, sha256Hex } from "@/lib/security";
import { recordUserActivity } from "@/lib/telemetryServer";

const MAX_LIST_SIZE = 50000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: { ...CORS_HEADERS, ...(init?.headers || {}) },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function sanitizeUsers(raw: unknown): IgUser[] {
  if (!Array.isArray(raw)) return [];
  const out: IgUser[] = [];
  for (const item of raw.slice(0, MAX_LIST_SIZE)) {
    if (item && typeof item.username === "string" && item.username.trim()) {
      out.push({
        username: item.username.trim().slice(0, 64),
        pk: item.pk ? String(item.pk).slice(0, 32) : undefined,
        full_name:
          typeof item.full_name === "string" ? item.full_name.slice(0, 100) : "",
        is_verified: Boolean(item.is_verified),
      });
    }
  }
  return out;
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`sync:${getClientIpHash(req)}`, 30, 60_000);
  if (!rl.allowed) {
    return jsonResponse(
      { error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return jsonResponse({ error: "Missing sync token" }, { status: 401 });
  }

  const tokenHash = sha256Hex(token);
  let { data: tokenRow, error: tokenErr } = await supabaseServer
    .from("sync_tokens")
    .select("user_id, revoked, expires_at")
    .or(`token_hash.eq.${tokenHash},token.eq.${token}`)
    .maybeSingle();

  if (tokenErr && /column .* does not exist|schema cache/i.test(tokenErr.message || "")) {
    const legacy = await supabaseServer
      .from("sync_tokens")
      .select("user_id")
      .eq("token", token)
      .maybeSingle();
    tokenRow = legacy.data ? { ...legacy.data, revoked: false, expires_at: null } : null;
    tokenErr = legacy.error;
  }

  if (tokenErr || !tokenRow) {
    return jsonResponse({ error: "Invalid sync token" }, { status: 401 });
  }
  if (tokenRow.revoked) {
    return jsonResponse({ error: "Sync token revoked" }, { status: 401 });
  }
  if (tokenRow.expires_at && new Date(tokenRow.expires_at).getTime() < Date.now()) {
    return jsonResponse({ error: "Sync token expired" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return jsonResponse({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const userId = tokenRow.user_id;
  const followers = sanitizeUsers(body.followers);
  const following = sanitizeUsers(body.following);
  const syncedAt: string =
    typeof body.syncedAt === "string" && !isNaN(Date.parse(body.syncedAt))
      ? body.syncedAt
      : new Date().toISOString();
  const accountUsername =
    typeof body.accountUsername === "string"
      ? body.accountUsername.trim().replace(/^@/, "").slice(0, 64)
      : null;
  const source = body.source === "extension" ? "extension" : "web";

  const { notFollowingBack, youDontFollowBack, mutuals } = computeFollowDiff(
    followers,
    following
  );

  let { error: insertErr } = await supabaseServer.from("snapshots").insert({
    user_id: userId,
    account_username: accountUsername,
    synced_at: syncedAt,
    followers_count: followers.length,
    following_count: following.length,
    mutuals_count: mutuals.length,
    you_dont_follow_back_count: youDontFollowBack.length,
    source,
    not_following_back: notFollowingBack.map((u) => u.username),
    raw_followers: followers,
    raw_following: following,
  });

  if (insertErr && /column .* does not exist|schema cache/i.test(insertErr.message || "")) {
    ({ error: insertErr } = await supabaseServer.from("snapshots").insert({
      user_id: userId,
      synced_at: syncedAt,
      followers_count: followers.length,
      following_count: following.length,
      not_following_back: notFollowingBack.map((u) => u.username),
      raw_followers: followers,
      raw_following: following,
    }));
  }

  if (insertErr) {
    await recordUserActivity({
      userId,
      igUsername: accountUsername,
      eventType: "sync_failed",
      source,
      details: { reason: insertErr.message },
      req,
    });
    return jsonResponse({ error: "Failed to store snapshot" }, { status: 500 });
  }

  await supabaseServer
    .from("sync_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("user_id", userId);

  await recordUserActivity({
    userId,
    igUsername: accountUsername,
    eventType: "sync_completed",
    source,
    followersCount: followers.length,
    followingCount: following.length,
    details: {
      notFollowingBackCount: notFollowingBack.length,
      youDontFollowBackCount: youDontFollowBack.length,
      mutualsCount: mutuals.length,
    },
    req,
  });

  return jsonResponse({
    ok: true,
    notFollowingBackCount: notFollowingBack.length,
    youDontFollowBackCount: youDontFollowBack.length,
    mutualsCount: mutuals.length,
    notFollowingBack: notFollowingBack.map((u) => u.username),
  });
}
