import { createHash, createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const ADMIN_COOKIE_NAME = "fm_admin";
export type AdminActor = "krish" | "bhumika";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_RE.test(value.trim()));
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/**
 * Generates a deterministic valid UUID from an Instagram numeric/string user ID
 * so extension-only users map consistently to app_users / activity_logs.
 */
export function deriveExtensionUserId(igUserId: string): string {
  const hex = sha256Hex(`fm_ext_uid:${igUserId.trim()}`);
  const b = hex.slice(0, 32).split("");
  // Set version 4 and variant bits for valid RFC-4122 UUID formatting
  b[12] = "4";
  b[16] = ["8", "9", "a", "b"][parseInt(b[16], 16) % 4];
  const s = b.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

export function getClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export function getClientIpHash(req: NextRequest): string {
  const ip = getClientIp(req);
  const salt =
    process.env.ADMIN_SECRET ||
    process.env.BHUMIKA_ADMIN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "fm-salt";
  return sha256Hex(`${salt}:${ip}`).slice(0, 24);
}

function getSigningSecret(): string {
  return (
    process.env.ADMIN_SECRET ||
    process.env.BHUMIKA_ADMIN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
}

function safeCompare(candidate: string, expected: string | undefined): boolean {
  const cleanExpected = expected?.trim();
  if (!cleanExpected || !candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(cleanExpected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isAdminConfigured(): boolean {
  return Boolean(
    process.env.ADMIN_SECRET?.trim() || process.env.BHUMIKA_ADMIN_SECRET?.trim()
  );
}

export function getAdminActorLabel(actor: AdminActor | null): string {
  if (actor === "bhumika") return "Bhumika Rajput · Co-Founder";
  if (actor === "krish") return "Krish Kumar · Co-Founder";
  return "Owner Console";
}

export function authenticateAdminSecret(candidate: string): AdminActor | null {
  const clean = candidate.trim();
  if (!clean) return null;
  if (safeCompare(clean, process.env.ADMIN_SECRET)) return "krish";
  if (safeCompare(clean, process.env.BHUMIKA_ADMIN_SECRET)) return "bhumika";
  return null;
}

export function isValidAdminSecret(candidate: string): boolean {
  return Boolean(authenticateAdminSecret(candidate));
}

export function createAdminSessionToken(actor: AdminActor = "krish"): string {
  const secret = getSigningSecret();
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7; // 7 days
  const payload = `admin.${exp}.${actor}`;
  const sig = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function getAdminSession(req: NextRequest): {
  authenticated: boolean;
  actor: AdminActor | null;
  ownerLabel: string;
} {
  const secret = getSigningSecret();
  if (!secret || !isAdminConfigured()) {
    return { authenticated: false, actor: null, ownerLabel: "Owner Console" };
  }
  const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value?.trim();
  if (!token) {
    return { authenticated: false, actor: null, ownerLabel: "Owner Console" };
  }

  const parts = token.split(".");
  let exp = 0;
  let actor: AdminActor = "krish";
  let payload = "";
  let sig = "";

  if (parts.length === 4 && parts[0] === "admin") {
    exp = Number(parts[1]);
    actor = parts[2] === "bhumika" ? "bhumika" : "krish";
    payload = `${parts[0]}.${parts[1]}.${parts[2]}`;
    sig = parts[3];
  } else if (parts.length === 3 && parts[0] === "admin") {
    // Legacy 3-part token backwards compatibility
    exp = Number(parts[1]);
    actor = "krish";
    payload = `${parts[0]}.${parts[1]}`;
    sig = parts[2];
  } else {
    return { authenticated: false, actor: null, ownerLabel: "Owner Console" };
  }

  if (!Number.isFinite(exp) || exp < Date.now()) {
    return { authenticated: false, actor: null, ownerLabel: "Owner Console" };
  }

  const expectedSig = createHmac("sha256", secret).update(payload).digest("hex");
  if (!safeCompare(sig, expectedSig)) {
    return { authenticated: false, actor: null, ownerLabel: "Owner Console" };
  }

  return {
    authenticated: true,
    actor,
    ownerLabel: getAdminActorLabel(actor),
  };
}

export function verifyAdminCookie(req: NextRequest): boolean {
  return getAdminSession(req).authenticated;
}

export function attachAdminCookie(
  res: NextResponse,
  actor: AdminActor = "krish"
): NextResponse {
  res.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: createAdminSessionToken(actor),
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}

export function clearAdminCookie(res: NextResponse): NextResponse {
  res.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
