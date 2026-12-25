const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * Formats ISO dates cleanly as "25 December 2026, 4:00:15 PM".
 */
export function formatFullDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const day = d.getDate();
  const month = MONTH_NAMES[d.getMonth()];
  const year = d.getFullYear();
  const time = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return `${day} ${month} ${year}, ${time}`;
}

/**
 * Formats ISO dates cleanly as "25 December 2026".
 */
export function formatFullDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

export type ApiEndpointDoc = {
  method: string;
  path: string;
  auth: "Public" | "CORS + Rate-Limited" | "Admin Cookie" | "HMAC Signed";
  purpose: string;
};

export const BACKEND_API_CATALOG: ApiEndpointDoc[] = [
  {
    method: "GET",
    path: "/api/health",
    auth: "Public",
    purpose: "Live Supabase connectivity, latency (ms), table row counts, env & Razorpay status.",
  },
  {
    method: "GET",
    path: "/api/pricing",
    auth: "CORS + Rate-Limited",
    purpose: "Geo-detected INR (India) / USD (International) Pro pricing & Razorpay public key.",
  },
  {
    method: "POST",
    path: "/api/payments/create-order",
    auth: "CORS + Rate-Limited",
    purpose: "Creates a server-priced Razorpay order (INR paise or USD cents) bound to an IG handle.",
  },
  {
    method: "POST",
    path: "/api/payments/verify",
    auth: "HMAC Signed",
    purpose: "Verifies Razorpay HMAC-SHA256 payment signature & immediately unlocks Pro in Supabase.",
  },
  {
    method: "POST",
    path: "/api/payments/webhook",
    auth: "HMAC Signed",
    purpose: "Handles Razorpay payment.captured / order.paid webhooks for guaranteed Pro unlock.",
  },
  {
    method: "POST",
    path: "/api/track",
    auth: "CORS + Rate-Limited",
    purpose: "Receives Chrome extension sync events, snapshots & PDF download telemetry.",
  },
  {
    method: "POST",
    path: "/api/plan/status",
    auth: "CORS + Rate-Limited",
    purpose: "Syncs each Instagram account's live Free/Pro plan & expiry from Supabase.",
  },
  {
    method: "POST",
    path: "/api/license/verify",
    auth: "CORS + Rate-Limited",
    purpose: "Strict owner-only key verifier (DB-registered keys only, no demo bypasses).",
  },
  {
    method: "GET · POST · DELETE",
    path: "/api/admin/auth",
    auth: "Admin Cookie",
    purpose: "Timing-safe Co-Founder verification (Krish & Bhumika), 7-day HttpOnly session & logout.",
  },
  {
    method: "GET",
    path: "/api/admin/overview",
    auth: "Admin Cookie",
    purpose: "Unified admin feed: KPIs, users, snapshots, payments/revenue, Pro keys, logs & health.",
  },
  {
    method: "GET · POST · PATCH · DELETE",
    path: "/api/admin/licenses",
    auth: "Admin Cookie",
    purpose: "Full CRUD for private Pro license keys: generate, revoke/activate, edit & delete.",
  },
  {
    method: "PATCH · DELETE",
    path: "/api/admin/users",
    auth: "Admin Cookie",
    purpose: "Upgrade/downgrade user plans, delete users/snapshots & clear demo or log data.",
  },
];
