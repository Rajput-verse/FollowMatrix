import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";
import {
  attachAdminCookie,
  authenticateAdminSecret,
  clearAdminCookie,
  getAdminActorLabel,
  getAdminSession,
  getClientIpHash,
  isAdminConfigured,
} from "@/lib/security";
import { noStoreJson } from "@/lib/apiHelpers";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const configured = isAdminConfigured();
  const session = configured
    ? getAdminSession(req)
    : { authenticated: false, actor: null, ownerLabel: "Owner Console" };
  return noStoreJson({
    configured,
    authenticated: session.authenticated,
    actor: session.actor,
    ownerLabel: session.ownerLabel,
  });
}

export async function POST(req: NextRequest) {
  if (!isAdminConfigured()) {
    return noStoreJson(
      { error: "Admin passphrase is not configured on the server." },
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

  const actor = authenticateAdminSecret(secret);
  if (!actor) {
    return noStoreJson({ error: "Invalid co-founder passphrase." }, 401);
  }

  return attachAdminCookie(
    noStoreJson({
      ok: true,
      actor,
      ownerLabel: getAdminActorLabel(actor),
    }),
    actor
  );
}

export async function DELETE() {
  return clearAdminCookie(noStoreJson({ ok: true }));
}
