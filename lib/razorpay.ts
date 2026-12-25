import { createHmac, timingSafeEqual } from "crypto";
import { CurrencyCode, getPlanQuote, PlanId } from "./pricing";

export type RazorpayMode = "live" | "test" | "unconfigured";

export type RazorpayConfigInfo = {
  configured: boolean;
  keyId: string | null;
  mode: RazorpayMode;
  webhookConfigured: boolean;
};

export type RazorpayOrderResponse = {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
  notes?: Record<string, string>;
  created_at: number;
};

function safeHexEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a.trim(), "utf8");
  const bufB = Buffer.from(b.trim(), "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function getRazorpayConfig(): RazorpayConfigInfo {
  const keyId = (
    process.env.RAZORPAY_KEY_ID ||
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
    ""
  ).trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim();

  const configured = Boolean(keyId && keySecret);
  let mode: RazorpayMode = "unconfigured";
  if (configured) {
    mode = keyId.startsWith("rzp_live_") ? "live" : "test";
  }

  return {
    configured,
    keyId: configured ? keyId : null,
    mode,
    webhookConfigured: Boolean(webhookSecret),
  };
}

function getAuthHeader(): string {
  const keyId = (
    process.env.RAZORPAY_KEY_ID ||
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
    ""
  ).trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  if (!keyId || !keySecret) {
    throw new Error("Razorpay keys are not configured on the server.");
  }
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
}

export async function createRazorpayOrder(input: {
  planId: PlanId;
  currency: CurrencyCode;
  igUsername: string;
  igUserId?: string | null;
  source?: "web" | "extension";
}): Promise<RazorpayOrderResponse> {
  const quote = getPlanQuote(input.planId, input.currency);
  const receipt = `fm_${input.planId}_${Date.now()}`.slice(0, 40);

  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: getAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: quote.amountMinor,
      currency: quote.currency,
      receipt,
      notes: {
        product: "FOLLOWMATRIX Pro",
        plan_id: quote.id,
        plan_label: quote.label,
        duration_days: String(quote.durationDays),
        currency: quote.currency,
        display_price: quote.display,
        ig_username: input.igUsername,
        ig_user_id: input.igUserId || "",
        source: input.source || "web",
      },
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      json?.error?.description ||
      json?.error?.reason ||
      `Razorpay order creation failed (${res.status}).`;
    throw new Error(msg);
  }

  return json as RazorpayOrderResponse;
}

export async function fetchRazorpayOrder(
  orderId: string
): Promise<RazorpayOrderResponse | null> {
  const res = await fetch(
    `https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`,
    {
      method: "GET",
      headers: {
        Authorization: getAuthHeader(),
      },
      cache: "no-store",
    }
  );
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as RazorpayOrderResponse | null;
}

/**
 * Verifies Razorpay Checkout callback signature:
 * HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)
 */
export function verifyRazorpayPaymentSignature(input: {
  orderId: string;
  paymentId: string;
  signature: string;
  secretOverride?: string;
}): boolean {
  const secret = (
    input.secretOverride ?? process.env.RAZORPAY_KEY_SECRET ?? ""
  ).trim();
  if (!secret || !input.orderId || !input.paymentId || !input.signature) {
    return false;
  }
  const expected = createHmac("sha256", secret)
    .update(`${input.orderId}|${input.paymentId}`)
    .digest("hex");
  return safeHexEqual(input.signature, expected);
}

/**
 * Verifies Razorpay server-to-server webhook signature (X-Razorpay-Signature header).
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secretOverride?: string
): boolean {
  const secret = (
    secretOverride ?? process.env.RAZORPAY_WEBHOOK_SECRET ?? ""
  ).trim();
  if (!secret || !rawBody || !signatureHeader) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeHexEqual(signatureHeader, expected);
}
