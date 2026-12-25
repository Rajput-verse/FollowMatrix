"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CurrencyCode,
  detectBrowserCurrency,
  getAllPlansForCurrency,
  isPlanId,
  normalizeCurrency,
  PlanId,
} from "@/lib/pricing";
import { formatFullDate } from "@/lib/adminMeta";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (resp: any) => void) => void;
    };
  }
}

type PaymentReceipt = {
  planLabel: string;
  displayPrice: string;
  igUsername: string;
  paymentId: string;
  orderId: string;
  expiresAt: string;
};

const TIER_VISUALS: Record<
  PlanId,
  {
    priceGradient: string;
    activeBorder: string;
    activeBg: string;
    activeGlow: string;
  }
> = {
  "1w": {
    priceGradient: "linear-gradient(90deg, #7dd3fc 0%, #38bdf8 50%, #a5b4fc 100%)",
    activeBorder: "rgba(56, 189, 248, 0.85)",
    activeBg: "linear-gradient(135deg, rgba(14,165,233,0.22), rgba(99,102,241,0.16))",
    activeGlow: "0 0 32px rgba(56, 189, 248, 0.35)",
  },
  "1m": {
    priceGradient: "linear-gradient(90deg, #fde047 0%, #fb7185 52%, #e879f9 100%)",
    activeBorder: "rgba(251, 191, 36, 0.88)",
    activeBg: "linear-gradient(135deg, rgba(245,158,11,0.24), rgba(244,63,94,0.18), rgba(168,85,247,0.2))",
    activeGlow: "0 0 38px rgba(245, 158, 11, 0.4)",
  },
  "3m": {
    priceGradient: "linear-gradient(90deg, #f0abfc 0%, #e879f9 50%, #c084fc 100%)",
    activeBorder: "rgba(232, 121, 249, 0.88)",
    activeBg: "linear-gradient(135deg, rgba(217,70,239,0.24), rgba(139,92,246,0.18))",
    activeGlow: "0 0 34px rgba(217, 70, 239, 0.4)",
  },
  "6m": {
    priceGradient: "linear-gradient(90deg, #6ee7b7 0%, #34d399 48%, #67e8f9 100%)",
    activeBorder: "rgba(52, 211, 153, 0.88)",
    activeBg: "linear-gradient(135deg, rgba(16,185,129,0.24), rgba(6,182,212,0.18))",
    activeGlow: "0 0 36px rgba(16, 185, 129, 0.38)",
  },
};

let razorpayScriptPromise: Promise<boolean> | null = null;

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.onload = () => resolve(Boolean(window.Razorpay));
      script.onerror = () => {
        razorpayScriptPromise = null;
        resolve(false);
      };
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}

const PRO_PERKS = [
  "3D Cosmic Orbit Dashboard, Distribution & Trends",
  "Unlimited Monthly Instagram Syncs (No 5/month cap)",
  "History Timeline with Rename-Safe Unfollower Detection",
  "One-Click Pastel Follow Matrix PDF Reports",
  "Multi-Account Switching + 5 Luxury Themes",
];

export default function CheckoutClient({
  initialCountry = "IN",
  initialCurrency = "INR",
}: {
  initialCountry?: string;
  initialCurrency?: CurrencyCode;
}) {
  const searchParams = useSearchParams();

  const initialPlan: PlanId = useMemo(() => {
    const p = searchParams.get("plan");
    return isPlanId(p) ? p : "1m";
  }, [searchParams]);

  const initialHandle = useMemo(() => {
    const raw =
      searchParams.get("ig") ||
      searchParams.get("account") ||
      searchParams.get("username") ||
      "";
    return raw.trim().replace(/^@+/, "");
  }, [searchParams]);

  const igUserId = useMemo(
    () => (searchParams.get("uid") || "").trim(),
    [searchParams]
  );
  const source = useMemo(
    () => (searchParams.get("source") === "extension" ? "extension" : "web"),
    [searchParams]
  );

  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [detectedCountry, setDetectedCountry] = useState<string>(initialCountry);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(initialPlan);
  const [igUsername, setIgUsername] = useState<string>(initialHandle);
  const [razorpayReady, setRazorpayReady] = useState<boolean>(false);
  const [razorpayMode, setRazorpayMode] = useState<"live" | "test" | "unconfigured">(
    "unconfigured"
  );
  const [pricingLoaded, setPricingLoaded] = useState(false);

  const [paying, setPaying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);

  useEffect(() => {
    setSelectedPlan(initialPlan);
  }, [initialPlan]);

  useEffect(() => {
    if (initialHandle) setIgUsername(initialHandle);
  }, [initialHandle]);

  useEffect(() => {
    const previewCountry = searchParams.get("country");
    const explicitCurr = normalizeCurrency(searchParams.get("currency"));

    const qs = new URLSearchParams();
    if (previewCountry) qs.set("country", previewCountry);
    if (explicitCurr) qs.set("currency", explicitCurr);
    if (!previewCountry && !explicitCurr && initialCountry === "IN") {
      const browserCurr = detectBrowserCurrency();
      if (browserCurr === "USD") setCurrency("USD");
    }

    fetch(`/api/pricing?${qs.toString()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) {
          if (d.currency === "INR" || d.currency === "USD") {
            setCurrency(d.currency);
          }
          if (typeof d.country === "string") setDetectedCountry(d.country);
          setRazorpayReady(Boolean(d.razorpay?.configured));
          if (d.razorpay?.mode) setRazorpayMode(d.razorpay.mode);
        }
      })
      .catch(() => {})
      .finally(() => setPricingLoaded(true));
  }, [searchParams, initialCountry]);

  const plans = useMemo(() => getAllPlansForCurrency(currency), [currency]);
  const activeQuote = useMemo(
    () => plans.find((p) => p.id === selectedPlan) || plans[1],
    [plans, selectedPlan]
  );

  async function handleCheckout(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const cleanHandle = igUsername
      .trim()
      .replace(/^@+/, "")
      .replace(/[^a-zA-Z0-9._]/g, "");
    if (!cleanHandle || cleanHandle.length < 2) {
      setErrorMsg("Enter your Instagram @username first so Pro unlocks on your account.");
      return;
    }

    setPaying(true);
    try {
      const orderRes = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: selectedPlan,
          currency,
          igUsername: cleanHandle,
          igUserId: igUserId || undefined,
          source,
        }),
      });
      const orderJson = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderJson?.ok) {
        setErrorMsg(orderJson?.error || "Could not initialize Razorpay checkout.");
        setPaying(false);
        return;
      }

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        setErrorMsg("Could not load Razorpay Checkout script. Check your internet connection.");
        setPaying(false);
        return;
      }

      const rzp = new window.Razorpay({
        key: orderJson.keyId,
        amount: orderJson.amount,
        currency: orderJson.currency,
        name: "FOLLOWMATRIX",
        description: `Pro Pass · ${activeQuote.label} (@${cleanHandle})`,
        image: `${window.location.origin}/extension-icon.png`,
        order_id: orderJson.orderId,
        notes: {
          ig_username: cleanHandle,
          plan_id: selectedPlan,
          currency: orderJson.currency,
        },
        theme: {
          color: "#a855f7",
        },
        modal: {
          ondismiss: () => {
            setPaying(false);
          },
        },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await fetch("/api/payments/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...response,
                planId: selectedPlan,
                currency: orderJson.currency,
                igUsername: cleanHandle,
                igUserId: igUserId || undefined,
                source,
              }),
            });
            const verifyJson = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok || !verifyJson?.ok) {
              setErrorMsg(
                verifyJson?.error ||
                  "Payment captured, verifying status. Return to the extension and tap Refresh Status."
              );
              setPaying(false);
              return;
            }

            setReceipt({
              planLabel: verifyJson.planLabel || activeQuote.label,
              displayPrice: verifyJson.displayPrice || activeQuote.display,
              igUsername: verifyJson.igUsername || cleanHandle,
              paymentId: verifyJson.paymentId,
              orderId: verifyJson.orderId,
              expiresAt: verifyJson.expiresAt,
            });
            setPaying(false);
          } catch {
            setErrorMsg(
              "Network hiccup during confirmation — your payment is safe. Open the extension and tap Refresh Status."
            );
            setPaying(false);
          }
        },
      });

      rzp.on("payment.failed", (failResp: any) => {
        setErrorMsg(
          failResp?.error?.description ||
            "Payment did not complete. You can retry safely."
        );
        setPaying(false);
      });

      rzp.open();
    } catch {
      setErrorMsg("Could not connect to payment server. Please retry.");
      setPaying(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#03040c] text-white relative overflow-hidden px-4 py-8 sm:py-12">
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute -top-36 left-1/4 w-[520px] h-[360px] rounded-full bg-purple-700/20 blur-[140px]" />
        <div className="absolute bottom-0 right-1/4 w-[480px] h-[360px] rounded-full bg-pink-600/15 blur-[130px]" />
      </div>

      <div className="relative z-10 max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl p-[1.5px] bg-gradient-to-br from-purple-400 via-pink-500 to-amber-300 shadow-[0_0_24px_rgba(168,85,247,0.55)]">
              <img
                src="/extension-icon.png"
                alt="FollowMatrix"
                className="w-full h-full rounded-[10px] object-cover brightness-110 contrast-105"
              />
            </div>
            <span className="font-black tracking-[0.14em] text-sm bg-gradient-to-r from-white via-purple-200 to-amber-200 bg-clip-text text-transparent">
              FOLLOWMATRIX CHECKOUT
            </span>
          </Link>

          {/* Auto-Detected Region Badge */}
          <div
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold ${
              currency === "INR"
                ? "border-amber-400/45 bg-amber-500/15 text-amber-200"
                : "border-sky-400/45 bg-sky-500/15 text-sky-200"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            {currency === "INR"
              ? "🇮🇳 India · INR (₹)"
              : `🌍 ${detectedCountry} · USD ($)`}
          </div>
        </div>

        {receipt ? (
          <div className="rounded-3xl border border-emerald-400/40 bg-gradient-to-br from-emerald-950/50 via-[#090c1e] to-[#0a0818] p-7 sm:p-9 shadow-[0_25px_90px_rgba(16,185,129,0.22)]">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
              ✦ Payment Verified · Pro Active
            </div>
            <h1 className="text-3xl font-black mt-3">FOLLOWMATRIX Pro Unlocked!</h1>
            <p className="text-sm text-emerald-100/80 mt-2">
              Your <strong>{receipt.planLabel}</strong> pass is now active for{" "}
              <strong className="text-white">@{receipt.igUsername}</strong>. Return to
              Instagram and open the FollowMatrix extension — Pro unlocks automatically!
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6 text-xs">
              <div className="rounded-xl border border-white/10 bg-black/35 p-3.5">
                <div className="text-gray-400 text-[10px] uppercase">Instagram Account</div>
                <div className="font-bold text-white mt-0.5">@{receipt.igUsername}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/35 p-3.5">
                <div className="text-gray-400 text-[10px] uppercase">Amount Paid</div>
                <div className="font-bold text-amber-300 mt-0.5">
                  {receipt.displayPrice} ({receipt.planLabel})
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/35 p-3.5">
                <div className="text-gray-400 text-[10px] uppercase">Razorpay Payment ID</div>
                <div className="font-mono text-emerald-300 mt-0.5">{receipt.paymentId}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/35 p-3.5">
                <div className="text-gray-400 text-[10px] uppercase">Valid Until</div>
                <div className="font-bold text-white mt-0.5">
                  {formatFullDate(receipt.expiresAt)}
                </div>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap gap-3">
              <a
                href="https://www.instagram.com/"
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400 text-[#031214] font-black text-xs"
              >
                Open Instagram &amp; Use Pro →
              </a>
              <Link
                href="/"
                className="px-5 py-3 rounded-xl border border-white/15 text-xs font-semibold hover:bg-white/10 transition"
              >
                ← Back to Home
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleCheckout}
            className="rounded-3xl border border-purple-400/30 bg-gradient-to-br from-[#120a21] via-[#090a1a] to-[#140a16] p-6 sm:p-9 shadow-[0_30px_100px_rgba(168,85,247,0.22)]"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-white/10">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-extrabold uppercase tracking-[0.2em] text-amber-200">
                  ★ Secure Razorpay Checkout ·{" "}
                  {currency === "INR" ? "UPI / Cards / Netbanking" : "International Cards / PayPal"}
                </div>
                <h1 className="text-2xl sm:text-3xl font-black mt-3">
                  Unlock FOLLOWMATRIX Pro
                </h1>
                <p className="text-xs text-indigo-200/75 mt-1">
                  Auto-detected region: <strong>{detectedCountry}</strong> ({currency}).
                  Instant activation — zero license keys needed.
                </p>
              </div>
              <div className="rounded-2xl border border-amber-400/45 bg-amber-500/10 px-5 py-3 text-right">
                <div className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                  {activeQuote.label}
                </div>
                <div className="text-3xl font-black text-white">{activeQuote.display}</div>
                <div className="text-[11px] text-amber-200/80">{activeQuote.perDay}</div>
              </div>
            </div>

            {/* Step 1: Select Pass */}
            <div className="mt-6">
              <label className="block text-xs font-bold uppercase tracking-wider text-indigo-200/85 mb-3">
                1. Choose Your Pro Pass ({currency})
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {plans.map((tier) => {
                  const active = tier.id === selectedPlan;
                  const visual = TIER_VISUALS[tier.id];
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setSelectedPlan(tier.id)}
                      style={
                        active
                          ? {
                              borderColor: visual.activeBorder,
                              background: visual.activeBg,
                              boxShadow: visual.activeGlow,
                            }
                          : undefined
                      }
                      className={`text-left rounded-2xl p-4 border transition-all ${
                        active
                          ? "scale-[1.03]"
                          : "border-white/15 bg-white/[0.04] hover:border-white/35 hover:bg-white/[0.07]"
                      }`}
                    >
                      <div className="text-xs font-bold text-indigo-100/95">
                        {tier.label}
                      </div>
                      <div
                        className="text-3xl font-black mt-1.5 tracking-tight"
                        style={{
                          backgroundImage: visual.priceGradient,
                          WebkitBackgroundClip: "text",
                          backgroundClip: "text",
                          color: "transparent",
                          WebkitTextFillColor: "transparent",
                        }}
                      >
                        {tier.display}
                      </div>
                      <div className="text-[11px] text-indigo-100/75 mt-0.5">
                        {tier.perDay}
                      </div>
                      <div className="mt-2 inline-block px-2 py-0.5 rounded-full text-[9px] font-bold uppercase bg-white/15 text-white">
                        {tier.badge}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Instagram Username */}
            <div className="mt-6">
              <label
                htmlFor="igUsernameInput"
                className="block text-xs font-bold uppercase tracking-wider text-indigo-200/85 mb-2"
              >
                2. Instagram Account to Unlock Pro On
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-purple-300 font-bold text-sm">
                  @
                </span>
                <input
                  id="igUsernameInput"
                  type="text"
                  required
                  value={igUsername}
                  onChange={(e) => setIgUsername(e.target.value.replace(/^@+/, ""))}
                  placeholder="your_instagram_username"
                  className="w-full pl-8 pr-4 py-3 rounded-xl bg-black/55 border border-white/15 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-purple-400"
                />
              </div>
              <p className="text-[11px] text-gray-400 mt-1.5">
                Pro activates automatically on this exact Instagram handle inside the Chrome Extension.
              </p>
            </div>

            {/* Included Pro Perks */}
            <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-purple-300 mb-2">
                Included Instantly With Your Pass
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-indigo-100/80">
                {PRO_PERKS.map((perk) => (
                  <li key={perk} className="flex items-start gap-2">
                    <span className="text-emerald-400 font-bold">✓</span>
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            </div>

            {pricingLoaded && !razorpayReady && (
              <div className="mt-5 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <strong>Gateway Activation Pending:</strong> Razorpay checkout engine is installed and ready. Add <code>RAZORPAY_KEY_ID</code> &amp; <code>RAZORPAY_KEY_SECRET</code> in Vercel environment variables to start accepting live {currency} payments immediately.
              </div>
            )}

            {razorpayMode === "test" && (
              <div className="mt-5 rounded-xl border border-sky-400/40 bg-sky-500/10 p-3 text-xs text-sky-200">
                Razorpay <strong>Test Mode</strong> is active — safe to test payments with Razorpay test UPI / cards.
              </div>
            )}

            {errorMsg && (
              <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200">
                ⚠ {errorMsg}
              </div>
            )}

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="submit"
                disabled={paying || !igUsername.trim()}
                className="w-full sm:w-auto flex-1 px-7 py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 via-rose-500 to-purple-600 text-sm font-black text-white shadow-[0_14px_45px_rgba(244,63,94,0.45)] hover:brightness-110 transition disabled:opacity-55"
              >
                {paying
                  ? "Opening Razorpay..."
                  : `Pay ${activeQuote.display} (${currency}) & Unlock Pro →`}
              </button>
              <Link
                href="/"
                className="text-xs text-gray-400 hover:text-white transition px-3 py-2"
              >
                ← Back
              </Link>
            </div>

            <div className="mt-4 text-[11px] text-center text-gray-400">
              Secured by <strong>Razorpay</strong> · 256-bit TLS + HMAC-SHA256 verified · One-time pass (no auto-debit)
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
