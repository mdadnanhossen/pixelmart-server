
import env from "../../../config/env.js";
import { getStripe, isStripeConfigured } from "../../../config/stripe.js";
import {
  GatewayCheckoutInput,
  GatewayCheckoutResult,
  PaymentGateway,
} from "./payment-gateway.js";

/**
 * Stripe gateway (TEST mode).
 *
 * Creates a Checkout Session in "payment" mode with amounts computed
 * server-side from the database snapshot — the client never sends prices.
 * The session id (cs_…) becomes the reconciliation key stored on the
 * Payment; fulfilment happens only when a signed
 * checkout.session.completed webhook verifies payment_status === "paid".
 */

/** Stripe line items must be ≥ 50 cents; smaller totals use one line. */
const MIN_LINE_AMOUNT_CENTS = 50;

const buildLineItems = (
  input: GatewayCheckoutInput
): Array<{
  price_data: {
    currency: string;
    unit_amount: number;
    product_data: { name: string; metadata: Record<string, string> };
  };
  quantity: number;
}> => {
  const currency = input.currency.toLowerCase();

  const perLine = input.items.every(
    (item) => item.chargedLineCents >= MIN_LINE_AMOUNT_CENTS
  );

  if (perLine) {
    return input.items.map((item) => ({
      price_data: {
        currency,
        unit_amount: item.chargedLineCents,
        product_data: {
          name: item.title.slice(0, 255),
          metadata: { productId: item.productId },
        },
      },
      quantity: 1,
    }));
  }

  // Fall back to a single order-level line so no line violates the
  // per-line minimum (the total minimum is enforced at checkout).
  return [
    {
      price_data: {
        currency,
        unit_amount: input.amountCents,
        product_data: {
          name:
            input.items.length === 1
              ? input.items[0].title.slice(0, 255)
              : `PixelMart order (${input.items.length} items)`,
          metadata: { paymentId: input.paymentId },
        },
      },
      quantity: 1,
    },
  ];
};

export const stripeGateway: PaymentGateway = {
  provider: "stripe",

  isConfigured: isStripeConfigured,

  async initCheckout(
    input: GatewayCheckoutInput
  ): Promise<GatewayCheckoutResult> {
    const stripe = getStripe();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: input.buyer.id,
      customer_email: input.buyer.email,
      line_items: buildLineItems(input),
      // Lets a completed webhook (or support) tie the session back to our
      // records without trusting anything the client says.
      metadata: {
        paymentId: input.paymentId,
        buyerId: input.buyer.id,
      },
      success_url: `${env.CLIENT_URL}/order-success?status=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.CLIENT_URL}/order-success?status=cancelled&provider=stripe`,
    });

    if (!session.url) {
      throw new Error("Stripe did not return a checkout URL.");
    }

    return {
      redirectUrl: session.url,
      gatewayReferenceId: session.id,
    };
  },
};
