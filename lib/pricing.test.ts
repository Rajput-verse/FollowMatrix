import { createHmac } from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  detectCountryAndCurrency,
  formatMinorAmount,
  getAllPlansForCurrency,
  getPlanQuote,
} from "./pricing";
import {
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from "./razorpay";
import { grantProAfterPayment } from "./paymentsServer";
import { readLocalAuditDb } from "./localAuditStore";

describe("country-wise INR/USD pricing and Razorpay verification", () => {
  it("enforces exact INR pricing for India", () => {
    const inrPlans = getAllPlansForCurrency("INR");
    expect(inrPlans.map((p) => [p.id, p.display, p.amountMinor, p.durationDays])).toEqual([
      ["1w", "₹9", 900, 7],
      ["1m", "₹29", 2900, 30],
      ["3m", "₹79", 7900, 90],
      ["6m", "₹149", 14900, 180],
    ]);
  });

  it("enforces exact USD pricing for international users", () => {
    const usdPlans = getAllPlansForCurrency("USD");
    expect(usdPlans.map((p) => [p.id, p.display, p.amountMinor, p.durationDays])).toEqual([
      ["1w", "$0.50", 50, 7],
      ["1m", "$2", 200, 30],
      ["3m", "$5", 500, 90],
      ["6m", "$10", 1000, 180],
    ]);
    expect(formatMinorAmount(50, "USD")).toBe("$0.50");
    expect(formatMinorAmount(200, "USD")).toBe("$2");
    expect(formatMinorAmount(2900, "INR")).toBe("₹29");
  });

  it("auto-detects INR for India and USD for international countries", () => {
    expect(detectCountryAndCurrency({ countryHeader: "IN" })).toEqual({
      country: "IN",
      currency: "INR",
    });
    expect(detectCountryAndCurrency({ countryHeader: "US" })).toEqual({
      country: "US",
      currency: "USD",
    });
    expect(detectCountryAndCurrency({ countryHeader: "GB" })).toEqual({
      country: "GB",
      currency: "USD",
    });
    expect(detectCountryAndCurrency({ countryHeader: "AE" })).toEqual({
      country: "AE",
      currency: "USD",
    });
    expect(
      detectCountryAndCurrency({ countryHeader: "US", overrideCurrency: "INR" })
    ).toEqual({
      country: "US",
      currency: "INR",
    });
  });

  it("verifies Razorpay Checkout & Webhook HMAC-SHA256 signatures strictly", () => {
    const secret = "test_rzp_secret_123";
    const orderId = "order_FMTest001";
    const paymentId = "pay_FMTest999";
    const validSig = createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: validSig,
        secretOverride: secret,
      })
    ).toBe(true);

    expect(
      verifyRazorpayPaymentSignature({
        orderId: "order_TAMPERED",
        paymentId,
        signature: validSig,
        secretOverride: secret,
      })
    ).toBe(false);

    const webhookSecret = "whsec_followmatrix_test";
    const rawPayload = JSON.stringify({ event: "payment.captured", id: paymentId });
    const whSig = createHmac("sha256", webhookSecret)
      .update(rawPayload)
      .digest("hex");

    expect(verifyRazorpayWebhookSignature(rawPayload, whSig, webhookSecret)).toBe(true);
    expect(
      verifyRazorpayWebhookSignature(`${rawPayload} `, whSig, webhookSecret)
    ).toBe(false);
  });

  it("unlocks Pro idempotently after verified INR or USD payment", async () => {
    const tmpFile = path.join(os.tmpdir(), `fm-pay-test-${Date.now()}.json`);
    try {
      const first = await grantProAfterPayment({
        orderId: "order_USD_001",
        paymentId: "pay_USD_001",
        planId: "1w",
        currency: "USD",
        igUsername: "@alex_global",
        source: "extension",
        via: "checkout_verify",
        dbPath: tmpFile,
      });

      expect(first.ok).toBe(true);
      expect(first.alreadyProcessed).toBe(false);
      expect(first.igUsername).toBe("alex_global");
      expect(first.displayPrice).toBe("$0.50");
      expect(first.amountMinor).toBe(getPlanQuote("1w", "USD").amountMinor);

      // Duplicate webhook retry with same paymentId must be idempotent
      const dup = await grantProAfterPayment({
        orderId: "order_USD_001",
        paymentId: "pay_USD_001",
        planId: "1w",
        currency: "USD",
        igUsername: "alex_global",
        source: "extension",
        via: "webhook",
        dbPath: tmpFile,
      });
      expect(dup.alreadyProcessed).toBe(true);

      const db = readLocalAuditDb(tmpFile);
      expect(db.users[first.userId].plan).toBe("pro");
      expect(db.users[first.userId].pro_key_used).toContain("RZP:1W:");
      expect(db.logs.filter((l) => l.event_type === "payment_completed")).toHaveLength(1);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
