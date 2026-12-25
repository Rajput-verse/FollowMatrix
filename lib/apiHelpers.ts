import { NextRequest, NextResponse } from "next/server";
import { verifyAdminCookie } from "./security";
import type { IgUser } from "./followStats";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function corsOptions(): NextResponse {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function corsJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "no-store",
    },
  });
}

export function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * Guards every /api/admin/** route with signed HttpOnly cookie verification.
 * Returns a 401 NextResponse when unauthorized, or null when authorized.
 */
export function requireAdmin(req: NextRequest): NextResponse | null {
  if (!verifyAdminCookie(req)) {
    return noStoreJson({ error: "Unauthorized. Please unlock Admin Console." }, 401);
  }
  return null;
}

export function sanitizeCompactUsers(raw: unknown, limit = 15000): IgUser[] {
  if (!Array.isArray(raw)) return [];
  const out: IgUser[] = [];
  for (const item of raw.slice(0, limit)) {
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
