import { Suspense } from "react";
import { headers } from "next/headers";
import CheckoutClient from "@/components/CheckoutClient";
import { detectCountryAndCurrency } from "@/lib/pricing";

export const dynamic = "force-dynamic";

export default function CheckoutPage({
  searchParams,
}: {
  searchParams?: { country?: string; currency?: string };
}) {
  const hdrs = headers();
  const { country, currency } = detectCountryAndCurrency({
    countryHeader:
      hdrs.get("x-vercel-ip-country") ||
      hdrs.get("cf-ipcountry") ||
      hdrs.get("x-country-code"),
    acceptLanguage: hdrs.get("accept-language"),
    overrideCountry:
      typeof searchParams?.country === "string" ? searchParams.country : null,
    overrideCurrency:
      typeof searchParams?.currency === "string" ? searchParams.currency : null,
  });

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#03040c] text-white flex items-center justify-center text-sm text-purple-200">
          Loading FOLLOWMATRIX Checkout...
        </div>
      }
    >
      <CheckoutClient initialCountry={country} initialCurrency={currency} />
    </Suspense>
  );
}
