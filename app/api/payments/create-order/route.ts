import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIpHash } from "@/lib/security";
import { corsJson, corsOptions } from "@/lib/apiHelpers";
import {
  detectCountryAndCurrency,
  getPlanQuote,
  isPlanId,
} from "@/lib/pricing";
import { createRazorpayOrder, getRazorpayConfig } from "@/lib/razorpay";
import { normalizeIgUsername } from "@/lib/paymentsServer";
import { recordUserActivity } from "@/lib/telemetryServer";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return corsOptions();
}

/**
 * Creates a server-priced Razorpay order (INR paise for India, USD cents for international).
 * Never trusts client-supplied prices.
 */
export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`rzp_order:${getClientIpHash(req)}`, 20, 60_000);
  if (!rl.allowed) {
    return corsJson(
      { ok: false, error: `Too many checkout attempts. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  const body = await req.json().catch(() => ({}));
  const planId = body?.planId;
  if (!isPlanId(planId)) {
    return corsJson(
      { ok: false, error: "Please select a valid Pro pass (1w, 1m, 3m, or 6m)." },
      400
    );
  }

  const igUsername = normalizeIgUsername(body?.igUsername || body?.account);
  if (!igUsername || igUsername.length < 2) {
    return corsJson(
      { ok: false, error: "Enter a valid Instagram @username to link your Pro pass." },
      400
    );
  }

  const igUserId =
    typeof body?.igUserId === "string" && body.igUserId.trim()
      ? body.igUserId.trim().slice(0, 64)
      : null;
  const source = body?.source === "extension" ? "extension" : "web";

  const geoCountryHeader =
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("cf-ipcountry") ||
    req.headers.get("x-country-code");

  // Authoritative geo-pricing: when Vercel/Cloudflare geo header is present,
  // India ("IN") always bills in INR and all other countries always bill in USD.
  const { country, currency } = detectCountryAndCurrency({
    countryHeader: geoCountryHeader,
    acceptLanguage: req.headers.get("accept-language"),
    overrideCurrency: geoCountryHeader
      ? null
      : typeof body?.currency === "string"
        ? body.currency
        : null,
  });

  const quote = getPlanQuote(planId, currency);
  const rzp = getRazorpayConfig();
  if (!rzp.configured || !rzp.keyId) {
    return corsJson(
      {
        ok: false,
        code: "RAZORPAY_NOT_CONFIGURED",
        error:
          "Razorpay checkout is ready on the backend — add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel to go live.",
        quote,
        country,
      },
      503
    );
  }

  try {
    const order = await createRazorpayOrder({
      planId,
      currency,
      igUsername,
      igUserId,
      source,
    });

    await recordUserActivity({
      igUsername,
      igUserId,
      eventType: "payment_initiated",
      source,
      details: {
        provider: "razorpay",
        orderId: order.id,
        planId: quote.id,
        currency: quote.currency,
        amountMinor: quote.amountMinor,
        displayPrice: quote.display,
        country,
      },
      req,
    }).catch(() => {});

    return corsJson({
      ok: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: rzp.keyId,
      mode: rzp.mode,
      plan: quote,
      igUsername,
      country,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not create Razorpay order.";
    return corsJson({ ok: false, error: message }, 502);
  }
}
