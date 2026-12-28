
import { NextFunction, Request, Response } from "express";
import type Stripe from "stripe";

import {
  getStripe,
  getStripeWebhookSecret,
  isStripeConfigured,
} from "../../config/stripe.js";
import { WebhookService } from "./webhook.service.js";
import { PaymentService } from "../payment/payment.service.js";
import { OrderService } from "../order/order.service.js";

/**
 * POST /api/v1/webhooks/stripe
 *
 * Mounted with express.raw() BEFORE the global JSON parser (see app.ts) —
 * signature verification needs the exact bytes Stripe signed.
 *
 * Security model:
 *  - signature verified with stripe.webhooks.constructEvent(); a bad or
 *    missing signature is rejected with 400 and nothing is written;
 *  - event.id deduplicated through the WebhookEvent ledger (replays → 200);
 *  - amount/currency reconciled against the stored Payment snapshot before
 *    fulfilment; mismatches are held for review, never fulfilled;
 *  - transient failures return 500 so Stripe retries.
 */

interface ProcessOutcome {
  note: string;
  /** Permanent decision (mismatch/unknown) — record as flagged, reply 200. */
  flagged?: boolean;
}

const processStripeEvent = async (
  event: Stripe.Event
): Promise<ProcessOutcome> => {
  switch (event.type) {
    /* ---------------- Successful payment → fulfil --------------- */
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;

      // Card payments arrive paid; async methods complete later via
      // async_payment_succeeded — never fulfil an unpaid session.
      if (session.payment_status !== "paid") {
        return { note: "session not paid yet — waiting for async payment" };
      }

      const payment = await PaymentService.getByStripeSessionId(session.id);
      if (!payment) {
        console.error(
          `[stripe-webhook] No payment linked to checkout session ${session.id}`
        );
        return { note: "unknown checkout session", flagged: true };
      }

      // Reconcile the charged amount/currency with the stored snapshot.
      const amount = session.amount_total;
      const currency = session.currency;
      if (
        amount === null ||
        !currency ||
        payment.amountCents !== amount ||
        payment.currency.toUpperCase() !== currency.toUpperCase()
      ) {
        await PaymentService.markRequiresReview(
          payment._id,
          "Gateway amount/currency does not match the stored payment"
        );
        console.error(
          `[stripe-webhook] Amount mismatch for payment ${payment._id}: ` +
            `stored ${payment.amountCents} ${payment.currency}, ` +
            `gateway reported ${String(amount)} ${String(currency)}`
        );
        return {
          note: "amount/currency mismatch — held for review",
          flagged: true,
        };
      }

      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : undefined;

      const result = await OrderService.fulfilPayment(payment._id, {
        gatewayReferenceId: session.id,
        transactionId: paymentIntentId,
        amountCents: amount,
        currency,
        paidAt: new Date(),
        stripePaymentIntentId: paymentIntentId,
      });

      return {
        note:
          result.outcome === "fulfilled"
            ? `order ${result.order.orderNumber} created`
            : result.outcome,
      };
    }

    /* ---------------- Terminal failures ---------------- */
    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      const payment = await PaymentService.getByStripeSessionId(session.id);
      if (!payment) return { note: "unknown checkout session", flagged: true };

      await PaymentService.markFailed(payment._id, "Checkout session expired");
      return { note: "checkout session expired" };
    }

    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const payment = await PaymentService.getByStripeSessionId(session.id);
      if (!payment) return { note: "unknown checkout session", flagged: true };

      await PaymentService.markFailed(
        payment._id,
        "Async payment failed at the gateway"
      );
      return { note: "async payment failed" };
    }

    /* ---------------- Refunds ---------------- */
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;

      // Partial refunds change the money but not the entitlement — those
      // are held for manual handling instead of auto-refunding the order.
      if (charge.amount_refunded < charge.amount) {
        return { note: "partial refund — held for review", flagged: true };
      }

      const paymentIntentId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : null;
      if (!paymentIntentId) {
        return { note: "refund without payment_intent", flagged: true };
      }

      const payment =
        await PaymentService.getByStripePaymentIntent(paymentIntentId);
      if (!payment) {
        // The completed webhook may still be in flight — transient.
        throw new Error(
          `No payment linked to payment intent ${paymentIntentId} yet`
        );
      }

      const result = await OrderService.refundPayment(
        payment._id,
        new Date(charge.created * 1000)
      );
      return { note: `refund applied (${result.outcome})` };
    }

    default:
      return { note: `ignored event type ${event.type}` };
  }
};

export const handleStripeWebhook = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!isStripeConfigured()) {
      res.status(503).json({
        success: false,
        message: "Stripe is not configured.",
      });
      return;
    }

    const signature = req.headers["stripe-signature"];
    if (!signature || typeof signature !== "string") {
      res.status(400).json({
        success: false,
        message: "Missing Stripe-Signature header.",
      });
      return;
    }

    const rawBody = req.body;
    if (!Buffer.isBuffer(rawBody)) {
      res.status(400).json({
        success: false,
        message: "Raw request body is required for signature verification.",
      });
      return;
    }

    let event: Stripe.Event;
    try {
      event = getStripe().webhooks.constructEvent(
        rawBody,
        signature,
        getStripeWebhookSecret()
      );
    } catch (error) {
      // Details (and the secret) stay in the server log only.
      console.error(
        "[stripe-webhook] Signature verification failed:",
        (error as Error)?.message
      );
      res.status(400).json({
        success: false,
        message: "Invalid webhook signature.",
      });
      return;
    }

    /* Idempotency ledger — replays are acknowledged without side effects. */
    const begin = await WebhookService.beginEvent({
      eventId: event.id,
      provider: "stripe",
      type: event.type,
    });

    if (begin === "duplicate") {
      res.status(200).json({
        success: true,
        message: "Webhook already processed.",
        data: { received: true, duplicate: true },
      });
      return;
    }

    try {
      const outcome = await processStripeEvent(event);

      if (outcome.flagged) {
        await WebhookService.markFlagged(event.id, outcome.note);
      } else {
        await WebhookService.markProcessed(event.id, outcome.note);
      }

      res.status(200).json({
        success: true,
        message: "Webhook received.",
        data: { received: true, note: outcome.note },
      });
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;

      // Permanent reconciliation decision (e.g. amount mismatch guard) —
      // already recorded on the payment; do not make Stripe retry forever.
      if (statusCode === 409) {
        await WebhookService.markFlagged(
          event.id,
          (error as Error)?.message || "fulfilment rejected"
        );
        res.status(200).json({
          success: true,
          message: "Webhook received (held for review).",
          data: { received: true, flagged: true },
        });
        return;
      }

      console.error(
        `[stripe-webhook] Processing failed for ${event.type} (${event.id}):`,
        error
      );
      await WebhookService.markFailed(
        event.id,
        (error as Error)?.message || "processing error"
      );
      res.status(500).json({
        success: false,
        message: "Webhook processing failed.",
      });
    }
  } catch (error) {
    next(error);
  }
};
