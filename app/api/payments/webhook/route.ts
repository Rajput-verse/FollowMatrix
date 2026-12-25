import { NextRequest } from "next/server";
import { noStoreJson } from "@/lib/apiHelpers";
import { isPlanId, normalizeCurrency } from "@/lib/pricing";
import {
  getRazorpayConfig,
  verifyRazorpayWebhookSignature,
} from "@/lib/razorpay";
import {
  grantProAfterPayment,
  normalizeIgUsername,
} from "@/lib/paymentsServer";

export const dynamic = "force-dynamic";

/**
 * Razorpay Server-to-Server Webhook (payment.captured & order.paid).
 * Guarantees Pro unlocks even if a user closes the tab immediately after paying UPI/Card.
 */
export async function POST(req: NextRequest) {
  const cfg = getRazorpayConfig();
  if (!cfg.webhookConfigured) {
    return noStoreJson(
      { ok: false, error: "RAZORPAY_WEBHOOK_SECRET is not configured." },
      503
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature") || "";

  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    return noStoreJson({ ok: false, error: "Invalid webhook signature." }, 401);
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return noStoreJson({ ok: false, error: "Invalid JSON payload." }, 400);
  }

  const eventName = String(event?.event || "");
  if (eventName !== "payment.captured" && eventName !== "order.paid") {
    return noStoreJson({ ok: true, ignored: eventName });
  }

  const paymentEntity = event?.payload?.payment?.entity || {};
  const orderEntity = event?.payload?.order?.entity || {};
  const notes = {
    ...(orderEntity.notes || {}),
    ...(paymentEntity.notes || {}),
  };

  const paymentId = String(paymentEntity.id || "").trim();
  const orderId = String(
    paymentEntity.order_id || orderEntity.id || ""
  ).trim();
  const igUsername = normalizeIgUsername(notes.ig_username);

  if (!paymentId || !orderId || !igUsername) {
    return noStoreJson({
      ok: true,
      skipped: "Missing paymentId, orderId, or ig_username in notes.",
    });
  }

  const planId = isPlanId(notes.plan_id) ? notes.plan_id : "1m";
  const currency =
    normalizeCurrency(
      paymentEntity.currency || orderEntity.currency || notes.currency
    ) || "INR";
  const amountMinor =
    typeof paymentEntity.amount === "number"
      ? paymentEntity.amount
      : typeof orderEntity.amount === "number"
        ? orderEntity.amount
        : undefined;

  const grant = await grantProAfterPayment({
    orderId,
    paymentId,
    planId,
    currency,
    amountMinor,
    igUsername,
    igUserId: typeof notes.ig_user_id === "string" ? notes.ig_user_id : null,
    source: notes.source === "extension" ? "extension" : "web",
    via: "webhook",
    req,
  });

  return noStoreJson({
    ok: true,
    processed: eventName,
    paymentId: grant.paymentId,
    igUsername: grant.igUsername,
    alreadyProcessed: grant.alreadyProcessed,
  });
}
