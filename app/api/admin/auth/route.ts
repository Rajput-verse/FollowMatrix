import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  attachAdminCookie,
  clearAdminCookie,
  getClientIpHash,
  isValidAdminSecret,
  verifyAdminCookie,
} from "@/lib/security";
import { noStoreJson } from "@/lib/apiHelpers";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const configured = Boolean(process.env.ADMIN_SECRET?.trim());
  const authenticated = configured && verifyAdminCookie(req);
  return noStoreJson({ configured, authenticated });
}

export async function POST(req: NextRequest) {
  if (!process.env.ADMIN_SECRET?.trim()) {
    return noStoreJson(
      { error: "ADMIN_SECRET is not configured on the server." },
      500
    );
  }

  const rl = checkRateLimit(`admin_login:${getClientIpHash(req)}`, 10, 300_000);
  if (!rl.allowed) {
    return noStoreJson(
      { error: `Too many login attempts. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  const body = await req.json().catch(() => ({}));
  const secret = typeof body?.secret === "string" ? body.secret.trim() : "";

  if (!isValidAdminSecret(secret)) {
    return noStoreJson({ error: "Invalid admin passphrase." }, 401);
  }

  return attachAdminCookie(noStoreJson({ ok: true }));
}

export async function DELETE() {
  return clearAdminCookie(noStoreJson({ ok: true }));
}
