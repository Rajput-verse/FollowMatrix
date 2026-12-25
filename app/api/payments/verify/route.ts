import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIpHash } from "@/lib/security";
import { corsJson, corsOptions } from "@/lib/apiHelpers";
import { getPlanQuote, isPlanId, normalizeCurrency } from "@/lib/pricing";
import {
  fetchRazorpayOrder,
  getRazorpayConfig,
  verifyRazorpayPaymentSignature,
} from "@/lib/razorpay";
import {
  grantProAfterPayment,
  normalizeIgUsername,
} from "@/lib/paymentsServer";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return corsOptions();
}

/**
 * Verifies Razorpay Checkout signature (HMAC-SHA256) and double-checks order metadata
 * server-side before unlocking FOLLOWMATRIX Pro in Supabase.
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`rzp_verify:${getClientIpHash(req)}`, 25, 60_000);
  if (!rl.allowed) {
    return corsJson(
      { ok: false, error: `Too many verification requests. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  const rzp = getRazorpayConfig();
  if (!rzp.configured) {
    return corsJson(
      { ok: false, error: "Razorpay is not configured on the server." },
      503
    );
  }

  const body = await req.json().catch(() => ({}));
  const orderId =
    typeof body?.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
  const paymentId =
    typeof body?.razorpay_payment_id === "string"
      ? body.razorpay_payment_id.trim()
      : "";
  const signature =
    typeof body?.razorpay_signature === "string"
      ? body.razorpay_signature.trim()
      : "";

  if (!orderId || !paymentId || !signature) {
    return corsJson(
      { ok: false, error: "Missing Razorpay payment confirmation fields." },
      400
    );
  }

  const validSig = verifyRazorpayPaymentSignature({
    orderId,
    paymentId,
    signature,
  });
  if (!validSig) {
    return corsJson(
      { ok: false, error: "Invalid payment signature. Verification rejected." },
      401
    );
  }

  // Authoritative order lookup from Razorpay so plan/currency/username cannot be spoofed
  const order = await fetchRazorpayOrder(orderId).catch(() => null);
  const notes = order?.notes || {};

  const planIdCandidate = notes.plan_id || body?.planId;
  const planId = isPlanId(planIdCandidate) ? planIdCandidate : "1m";
  const currency =
    normalizeCurrency(order?.currency || notes.currency || body?.currency) || "INR";
  const quote = getPlanQuote(planId, currency);

  if (order && typeof order.amount === "number" && order.amount < quote.amountMinor) {
    return corsJson(
      { ok: false, error: "Order amount mismatch detected." },
      400
    );
  }

  const igUsername = normalizeIgUsername(notes.ig_username || body?.igUsername);
  if (!igUsername) {
    return corsJson(
      { ok: false, error: "Instagram username missing from payment order." },
      400
    );
  }

  const igUserId =
    (typeof notes.ig_user_id === "string" && notes.ig_user_id.trim()) ||
    (typeof body?.igUserId === "string" && body.igUserId.trim()) ||
    null;
  const source =
    (notes.source || body?.source) === "extension" ? "extension" : "web";

  const grant = await grantProAfterPayment({
    orderId,
    paymentId,
    planId,
    currency,
    amountMinor: order?.amount || quote.amountMinor,
    igUsername,
    igUserId,
    source,
    via: "checkout_verify",
    req,
  });

  return corsJson({
    ok: true,
    plan: "pro",
    planId: grant.planId,
    planLabel: quote.label,
    currency: grant.currency,
    displayPrice: grant.displayPrice,
    igUsername: grant.igUsername,
    paymentId: grant.paymentId,
    orderId: grant.orderId,
    expiresAt: grant.expiresAt,
    alreadyProcessed: grant.alreadyProcessed,
  });
}
