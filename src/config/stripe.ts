
import Stripe from "stripe";
import env from "./env.js";

/**
 * Stripe configuration (TEST mode only).
 *
 * The secret key and webhook signing secret live exclusively in the
 * backend .env — they are never sent to the client and never logged.
 * env.ts refuses to start the server if a live key (sk_live_…) is used.
 */

/** True when Stripe can be used (key + webhook secret + FX rate present). */
export const isStripeConfigured = (): boolean =>
  Boolean(
    env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.USD_PER_BDT
  );

let stripeClient: Stripe | null = null;

/** Lazily constructed Stripe SDK client (no network I/O at construction). */
export const getStripe = (): Stripe => {
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error("Stripe is not configured.");
  }
  if (!stripeClient) {
    stripeClient = new Stripe(env.STRIPE_SECRET_KEY);
  }
  return stripeClient;
};

/** Webhook signing secret used by stripe.webhooks.constructEvent(). */
export const getStripeWebhookSecret = (): string => {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    throw new Error("Stripe webhook secret is not configured.");
  }
  return env.STRIPE_WEBHOOK_SECRET;
};

/**
 * USD per 1 BDT used to price Stripe checkout sessions. DB prices are BDT;
 * Stripe charges USD (see env.USD_PER_BDT).
 */
export const getUsdPerBdt = (): number => {
  const rate = env.USD_PER_BDT;
  if (!rate || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("USD_PER_BDT is not configured.");
  }
  return rate;
};
