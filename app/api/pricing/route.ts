import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIpHash } from "@/lib/security";
import { corsJson, corsOptions } from "@/lib/apiHelpers";
import {
  detectCountryAndCurrency,
  getAllPlansForCurrency,
} from "@/lib/pricing";
import { getRazorpayConfig } from "@/lib/razorpay";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return corsOptions();
}

/**
 * Returns geo-detected country pricing (INR for India, USD for international)
 * alongside Razorpay public checkout readiness (never exposes secrets).
 */
export async function GET(req: NextRequest) {
  const rl = checkRateLimit(`pricing:${getClientIpHash(req)}`, 120, 60_000);
  if (!rl.allowed) {
    return corsJson(
      { ok: false, error: `Too many requests. Retry in ${rl.retryAfterSec}s.` },
      429
    );
  }

  const url = new URL(req.url);
  const { country, currency } = detectCountryAndCurrency({
    countryHeader:
      req.headers.get("x-vercel-ip-country") ||
      req.headers.get("cf-ipcountry") ||
      req.headers.get("x-country-code"),
    acceptLanguage: req.headers.get("accept-language"),
    overrideCountry: url.searchParams.get("country"),
    overrideCurrency: url.searchParams.get("currency"),
  });

  const razorpay = getRazorpayConfig();

  return corsJson({
    ok: true,
    country,
    currency,
    plans: getAllPlansForCurrency(currency),
    allCurrencies: {
      INR: getAllPlansForCurrency("INR"),
      USD: getAllPlansForCurrency("USD"),
    },
    razorpay: {
      configured: razorpay.configured,
      mode: razorpay.mode,
      keyId: razorpay.keyId,
    },
  });
}
