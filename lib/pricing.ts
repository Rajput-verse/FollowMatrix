export type CurrencyCode = "INR" | "USD";
export type PlanId = "1w" | "1m" | "3m" | "6m";

export type PlanPrice = {
  currency: CurrencyCode;
  symbol: "₹" | "$";
  /** Minor currency unit required by Razorpay (paise for INR, cents for USD). */
  amountMinor: number;
  display: string;
  perDay: string;
};

export type ProPlanDefinition = {
  id: PlanId;
  label: string;
  durationDays: number;
  badge: string;
  accent: string;
  ring: string;
  prices: Record<CurrencyCode, PlanPrice>;
};

export const PRO_PLAN_CATALOG: Record<PlanId, ProPlanDefinition> = {
  "1w": {
    id: "1w",
    label: "1 Week",
    durationDays: 7,
    badge: "Quick Try",
    accent: "from-sky-400 to-indigo-400",
    ring: "border-sky-400/70 bg-sky-500/15 shadow-[0_0_32px_rgba(56,189,248,0.35)]",
    prices: {
      INR: {
        currency: "INR",
        symbol: "₹",
        amountMinor: 900,
        display: "₹9",
        perDay: "₹1.29 / day",
      },
      USD: {
        currency: "USD",
        symbol: "$",
        amountMinor: 50,
        display: "$0.50",
        perDay: "$0.07 / day",
      },
    },
  },
  "1m": {
    id: "1m",
    label: "1 Month",
    durationDays: 30,
    badge: "Most Popular",
    accent: "from-amber-300 via-pink-400 to-fuchsia-400",
    ring: "border-amber-400/80 bg-gradient-to-br from-amber-500/20 via-rose-500/15 to-purple-500/20 shadow-[0_0_40px_rgba(245,158,11,0.38)]",
    prices: {
      INR: {
        currency: "INR",
        symbol: "₹",
        amountMinor: 2900,
        display: "₹29",
        perDay: "₹0.97 / day",
      },
      USD: {
        currency: "USD",
        symbol: "$",
        amountMinor: 200,
        display: "$2",
        perDay: "$0.07 / day",
      },
    },
  },
  "3m": {
    id: "3m",
    label: "3 Months",
    durationDays: 90,
    badge: "Save More",
    accent: "from-fuchsia-400 to-purple-400",
    ring: "border-fuchsia-400/75 bg-fuchsia-500/15 shadow-[0_0_34px_rgba(217,70,239,0.35)]",
    prices: {
      INR: {
        currency: "INR",
        symbol: "₹",
        amountMinor: 7900,
        display: "₹79",
        perDay: "₹0.88 / day",
      },
      USD: {
        currency: "USD",
        symbol: "$",
        amountMinor: 500,
        display: "$5",
        perDay: "$0.06 / day",
      },
    },
  },
  "6m": {
    id: "6m",
    label: "6 Months",
    durationDays: 180,
    badge: "Best Value",
    accent: "from-emerald-300 to-cyan-300",
    ring: "border-emerald-400/80 bg-emerald-500/15 shadow-[0_0_38px_rgba(16,185,129,0.38)]",
    prices: {
      INR: {
        currency: "INR",
        symbol: "₹",
        amountMinor: 14900,
        display: "₹149",
        perDay: "₹0.83 / day",
      },
      USD: {
        currency: "USD",
        symbol: "$",
        amountMinor: 1000,
        display: "$10",
        perDay: "$0.06 / day",
      },
    },
  },
};

export const PRO_PLAN_ORDER: PlanId[] = ["1w", "1m", "3m", "6m"];

export function isPlanId(value: unknown): value is PlanId {
  return value === "1w" || value === "1m" || value === "3m" || value === "6m";
}

export function normalizeCurrency(value: unknown): CurrencyCode | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  if (upper === "INR") return "INR";
  if (upper === "USD") return "USD";
  return null;
}

export function getPlanQuote(planId: PlanId, currency: CurrencyCode) {
  const plan = PRO_PLAN_CATALOG[planId];
  const price = plan.prices[currency];
  return {
    id: plan.id,
    label: plan.label,
    durationDays: plan.durationDays,
    badge: plan.badge,
    accent: plan.accent,
    ring: plan.ring,
    ...price,
  };
}

export function getAllPlansForCurrency(currency: CurrencyCode) {
  return PRO_PLAN_ORDER.map((id) => getPlanQuote(id, currency));
}

export function formatMinorAmount(amountMinor: number, currency: CurrencyCode): string {
  const major = amountMinor / 100;
  if (currency === "INR") {
    return Number.isInteger(major) ? `₹${major}` : `₹${major.toFixed(2)}`;
  }
  return Number.isInteger(major) ? `$${major}` : `$${major.toFixed(2)}`;
}

/**
 * Resolves country & billing currency from Vercel/Cloudflare geo headers or explicit override.
 * India ("IN") -> INR (₹9 / ₹29 / ₹79 / ₹149)
 * All other countries -> USD ($0.50 / $2 / $5 / $10)
 */
export function detectCountryAndCurrency(opts: {
  countryHeader?: string | null;
  acceptLanguage?: string | null;
  overrideCountry?: string | null;
  overrideCurrency?: string | null;
}): { country: string; currency: CurrencyCode } {
  const explicitCurrency = normalizeCurrency(opts.overrideCurrency);
  const rawCountry = (opts.overrideCountry || opts.countryHeader || "")
    .trim()
    .toUpperCase();

  if (explicitCurrency) {
    return {
      country: rawCountry || (explicitCurrency === "INR" ? "IN" : "US"),
      currency: explicitCurrency,
    };
  }

  if (/^[A-Z]{2}$/.test(rawCountry)) {
    return {
      country: rawCountry,
      currency: rawCountry === "IN" ? "INR" : "USD",
    };
  }

  const lang = (opts.acceptLanguage || "").toLowerCase();
  if (/(^|,|\s)(en-in|hi|ta|te|bn|mr|gu|kn|ml|pa)\b/.test(lang)) {
    return { country: "IN", currency: "INR" };
  }

  return { country: "IN", currency: "INR" };
}

/**
 * Client-side instant fallback before /api/pricing resolves (zero price flicker).
 */
export function detectBrowserCurrency(): CurrencyCode {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") return "INR";
    const langs = navigator.languages || [navigator.language || ""];
    if (langs.some((l) => /(-IN|^hi\b)/i.test(l))) return "INR";
    return tz ? "USD" : "INR";
  } catch {
    return "INR";
  }
}
