
import express from "express";
import { handleStripeWebhook } from "./stripe.webhook.js";
import {
  createSslCommerzCallbackHandler,
  handleSslCommerzIpn,
} from "./sslcommerz.webhook.js";

/**
 * Gateway callback routes. NONE of these require authentication — they
 * are called by the payment providers themselves (or by the buyer's
 * browser after a gateway redirect). Security comes from signature
 * verification (Stripe), the official validation API (SSLCommerz), the
 * WebhookEvent idempotency ledger and ownership checks on the read APIs.
 */

/* Stripe — mounted in app.ts with express.raw() BEFORE express.json(),
   because signature verification needs the exact bytes Stripe signed. */
export const StripeWebhookRoutes = express.Router();

StripeWebhookRoutes.post("/", handleStripeWebhook);

/* SSLCommerz — IPN (server-to-server, verified) + browser callbacks
   (redirect only, never fulfil anything). */
export const SslcommerzWebhookRoutes = express.Router();

// Official IPN endpoint — the ONLY place an SSLCommerz payment fulfils.
SslcommerzWebhookRoutes.post("/ipn", handleSslCommerzIpn);

// Browser redirects → frontend result page (no side effects).
SslcommerzWebhookRoutes.all(
  "/success",
  createSslCommerzCallbackHandler("success")
);
SslcommerzWebhookRoutes.all(
  "/fail",
  createSslCommerzCallbackHandler("failed")
);
SslcommerzWebhookRoutes.all(
  "/cancel",
  createSslCommerzCallbackHandler("cancelled")
);
