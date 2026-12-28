
import { NextFunction, Request, Response } from "express";

import env from "../../config/env.js";
import {
  isSslCommerzConfigured,
  sslCommerzApiBase,
  sslCommerzCredentials,
} from "../../config/sslcommerz.js";
import { WebhookService } from "./webhook.service.js";
import { PaymentService } from "../payment/payment.service.js";
import { OrderService } from "../order/order.service.js";
import { parseDecimalToCents } from "../../utils/money.js";

/**
 * SSLCommerz verification (Phase 4).
 *
 * IPN handler — POST /api/v1/webhooks/sslcommerz/ipn
 *   1. deduplicate by val_id through the WebhookEvent ledger;
 *   2. look up OUR payment by the tran_id we generated (PM-<paymentId>);
 *   3. verify the transaction against the OFFICIAL validation API
 *      (server-to-server — the browser redirect is never trusted);
 *   4. reconcile amount/currency against the stored Payment snapshot;
 *   5. fulfil exactly once (unique indexes make replays safe).
 *
 * Browser callbacks — GET/POST /success /fail /cancel
 *   These ONLY redirect the buyer to the frontend result page. They never
 *   mark anything paid: fulfilment happens exclusively in the IPN handler
 *   after validation-API verification.
 *
 * Docs: https://developer.sslcommerz.com/doc/v4/ipn.html
 *       https://developer.sslcommerz.com/doc/v4/order-validation.html
 */

const VALIDATION_TIMEOUT_MS = 20000;

/** Validation API statuses that mean the money arrived. */
const VALID_STATUSES = new Set(["VALID", "VALIDATED"]);
/** Validation API statuses that mean the transaction definitively failed. */
const FAILED_STATUSES = new Set([
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "UNATTEMPTED",
]);

/** Shape of the official validation API response (fields we consume). */
interface SslValidationResponse {
  status?: string;
  tran_id?: string;
  bank_tran_id?: string;
  val_id?: string;
  amount?: string | number;
  currency?: string;
  tran_date?: string;
  risk_level?: string | number;
  error?: string;
}

/** Extracts the first non-empty string from a query/body value. */
const firstString = (value: unknown): string | undefined => {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (Array.isArray(value)) {
    const first = value.find((entry) => typeof entry === "string");
    if (typeof first === "string" && first.trim() !== "") return first.trim();
  }
  return undefined;
};

/** Merges body + query so form-encoded and query-string IPNs both work. */
const collectParams = (req: Request): Record<string, unknown> => ({
  ...(typeof req.body === "object" && req.body !== null ? req.body : {}),
  ...req.query,
});

/**
 * Official Order Validation call.
 * The URL embeds store_passwd — it must NEVER be logged.
 */
const callValidationApi = async (
  valId: string
): Promise<SslValidationResponse> => {
  const { storeId, storePassword } = sslCommerzCredentials();

  const params = new URLSearchParams({
    val_id: valId,
    store_id: storeId,
    store_passwd: storePassword,
    format: "json",
  });

  const response = await fetch(
    `${sslCommerzApiBase()}/validator/api/validationserverAPI.php?${params}`,
    { signal: AbortSignal.timeout(VALIDATION_TIMEOUT_MS) }
  );

  if (!response.ok) {
    // Status code only — never the URL (it contains credentials).
    throw new Error(
      `SSLCommerz validation API responded with HTTP ${response.status}.`
    );
  }

  try {
    return (await response.json()) as SslValidationResponse;
  } catch {
    throw new Error("SSLCommerz validation API returned a non-JSON response.");
  }
};

/** Parses the gateway's decimal string into integer cents. */
const gatewayAmountCents = (value: string | number | undefined): number => {
  if (value === undefined || value === null || value === "") {
    throw new Error("Validation response is missing the amount.");
  }
  return parseDecimalToCents(value);
};

/** Best-effort parse of "YYYY-MM-DD HH:MM:SS" — falls back to now. */
const parseTranDate = (value?: string): Date => {
  if (!value) return new Date();
  const parsed = new Date(value.replace(" ", "T"));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

export const handleSslCommerzIpn = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!isSslCommerzConfigured()) {
      res.status(503).json({
        success: false,
        message: "SSLCommerz is not configured.",
      });
      return;
    }

    const params = collectParams(req);
    const valId = firstString(params.val_id);
    const tranId = firstString(params.tran_id);
    const ipnStatus = firstString(params.status);

    if (!valId && !tranId) {
      res.status(400).json({
        success: false,
        message: "Missing transaction reference (val_id / tran_id).",
      });
      return;
    }

    /* Idempotency ledger — duplicate IPNs are acknowledged and skipped. */
    const eventId = valId
      ? `sslcommerz:${valId}`
      : `sslcommerz:tran:${tranId}:no-val_id`;

    const begin = await WebhookService.beginEvent({
      eventId,
      provider: "sslcommerz",
      type: ipnStatus ? `ipn.${ipnStatus.toLowerCase()}` : "ipn",
    });

    if (begin === "duplicate") {
      res.status(200).json({
        success: true,
        message: "IPN already processed.",
        data: { received: true, duplicate: true },
      });
      return;
    }

    // Without a val_id nothing can be verified server-side → permanent.
    if (!valId) {
      await WebhookService.markFlagged(
        eventId,
        "IPN without val_id — cannot verify"
      );
      res.status(400).json({
        success: false,
        message: "val_id is required for verification.",
      });
      return;
    }

    /* Our payment for this transaction (tran_id is ours: PM-<paymentId>). */
    const payment = tranId
      ? await PaymentService.getBySslCommerzTranId(tranId)
      : null;

    if (!payment) {
      await WebhookService.markFlagged(
        eventId,
        `No payment found for tran_id ${tranId ?? "(missing)"}`
      );
      res.status(400).json({
        success: false,
        message: "Unknown transaction.",
      });
      return;
    }

    try {
      /* --- Official server-side verification (never the browser data) --- */
      const validation = await callValidationApi(valId);
      const validationStatus = (validation.status ?? "").toUpperCase();

      if (VALID_STATUSES.has(validationStatus)) {
        /* --- Reconcile against the stored Payment snapshot --- */
        const amountCents = gatewayAmountCents(validation.amount);
        const currency = String(validation.currency ?? "").toUpperCase();

        const amountMatches = payment.amountCents === amountCents;
        const currencyMatches = payment.currency.toUpperCase() === currency;
        const tranMatches =
          !validation.tran_id || validation.tran_id === payment.sslcommerzTranId;
        const highRisk = String(validation.risk_level ?? "0") === "1";

        if (!amountMatches || !currencyMatches || !tranMatches) {
          await PaymentService.markRequiresReview(
            payment._id,
            "Gateway amount/currency/tran_id does not match the stored payment"
          );
          console.error(
            `[sslcommerz-ipn] Reconciliation mismatch for payment ${payment._id}: ` +
              `stored ${payment.amountCents} ${payment.currency} ` +
              `(${payment.sslcommerzTranId}), gateway reported ` +
              `${amountCents} ${currency} (${validation.tran_id ?? "n/a"})`
          );
          await WebhookService.markFlagged(
            eventId,
            "amount/currency/tran mismatch — held for review"
          );
          res.status(200).json({
            success: true,
            message: "IPN received (held for review).",
            data: { received: true, flagged: true },
          });
          return;
        }

        if (highRisk) {
          // risk_level=1 → never auto-fulfil; a human decides.
          await PaymentService.markRequiresReview(
            payment._id,
            "High-risk transaction (risk_level=1) — manual review required"
          );
          await WebhookService.markFlagged(
            eventId,
            "risk_level=1 — held for review"
          );
          res.status(200).json({
            success: true,
            message: "IPN received (held for review).",
            data: { received: true, flagged: true },
          });
          return;
        }

        /* --- Verified + reconciled → fulfil exactly once --- */
        const result = await OrderService.fulfilPayment(payment._id, {
          gatewayReferenceId: payment.sslcommerzTranId ?? String(tranId),
          transactionId: validation.bank_tran_id ?? tranId,
          amountCents,
          currency,
          paidAt: parseTranDate(validation.tran_date),
          sslcommerzValId: valId,
        });

        await WebhookService.markProcessed(
          eventId,
          result.outcome === "fulfilled"
            ? `order ${result.order.orderNumber} created`
            : result.outcome
        );

        res.status(200).json({
          success: true,
          message: "IPN processed.",
          data: { received: true, outcome: result.outcome },
        });
        return;
      }

      if (FAILED_STATUSES.has(validationStatus)) {
        await PaymentService.markFailed(
          payment._id,
          `Transaction ${validationStatus.toLowerCase()} at SSLCommerz`
        );
        await WebhookService.markProcessed(
          eventId,
          `transaction ${validationStatus.toLowerCase()}`
        );
        res.status(200).json({
          success: true,
          message: "IPN processed.",
          data: { received: true, outcome: "failed" },
        });
        return;
      }

      /* INVALID_TRANSACTION / anything else → permanent, nothing fulfils. */
      await WebhookService.markFlagged(
        eventId,
        `validation status ${validationStatus || "unknown"}${
          validation.error ? `: ${validation.error.slice(0, 120)}` : ""
        }`
      );
      res.status(400).json({
        success: false,
        message: "Transaction validation failed.",
      });
    } catch (error) {
      // Permanent reconciliation decision from fulfilment (amount guard) —
      // already recorded on the payment; do not ask SSLCommerz to retry.
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 409) {
        await WebhookService.markFlagged(
          eventId,
          (error as Error)?.message || "fulfilment rejected"
        );
        res.status(200).json({
          success: true,
          message: "IPN received (held for review).",
          data: { received: true, flagged: true },
        });
        return;
      }

      // Transient (validation API unreachable, DB down) → mark failed so
      // the next delivery is processed as a retry, then answer 500.
      console.error(
        `[sslcommerz-ipn] Processing failed for ${tranId ?? "unknown"} (${valId}):`,
        error
      );
      await WebhookService.markFailed(
        eventId,
        (error as Error)?.message || "processing error"
      );
      res.status(500).json({
        success: false,
        message: "IPN processing failed.",
      });
    }
  } catch (error) {
    next(error);
  }
};

/**
 * Browser success/fail/cancel callback factory.
 *
 * The buyer lands here after the gateway redirect. NOTHING here is
 * trusted for fulfilment — this handler only redirects to the frontend
 * result page with the references needed to display status. The payment
 * becomes successful only when the IPN handler verifies the transaction
 * through the official validation API.
 */
export const createSslCommerzCallbackHandler = (
  outcome: "success" | "failed" | "cancelled"
) => {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const params = collectParams(req);
      const tranId = firstString(params.tran_id);

      let paymentId: string | undefined;
      if (tranId) {
        const payment = await PaymentService.getBySslCommerzTranId(
          tranId
        ).catch(() => null);
        if (payment) paymentId = String(payment._id);
      }

      const query = new URLSearchParams({
        provider: "sslcommerz",
        status: outcome,
      });
      if (tranId) query.set("tran_id", tranId);
      if (paymentId) query.set("paymentId", paymentId);

      res.redirect(302, `${env.CLIENT_URL}/order-success?${query}`);
    } catch (error) {
      next(error);
    }
  };
};
