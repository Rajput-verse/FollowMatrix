import { headers } from "next/headers";
import LandingExperience from "@/components/LandingExperience";
import { detectCountryAndCurrency } from "@/lib/pricing";

export const dynamic = "force-dynamic";

export default function Home({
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
    <LandingExperience
      initialCountry={country}
      initialCurrency={currency}
    />
  );
}
