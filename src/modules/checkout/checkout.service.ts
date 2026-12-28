
import { Types } from "mongoose";

import { CartService } from "../cart/cart.service.js";
import Product from "../product/product.models.js";
import { IProduct } from "../product/product.interface.js";
import { IPaymentItem, PaymentProvider } from "../payment/payment.interface.js";
import { PaymentService } from "../payment/payment.service.js";
import { getGateway } from "./gateways/index.js";
import {
  allocateChargedAmounts,
  convertCents,
  toCents,
} from "../../utils/money.js";
import { getUsdPerBdt, isStripeConfigured } from "../../config/stripe.js";
import { isSslCommerzConfigured } from "../../config/sslcommerz.js";

// HTTP error understood by the centralized global error handler
const httpError = (
  statusCode: number,
  message: string
): Error & { statusCode: number } => {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
};

// Product fields needed to price and snapshot a checkout line
const PRODUCT_SELECTION =
  "title slug thumbnail price discountPrice status sellerId";

type ProductForCheckout = Pick<
  IProduct,
  "title" | "slug" | "thumbnail" | "price" | "discountPrice" | "status" | "sellerId"
> & { _id: Types.ObjectId };

/**
 * Effective unit price — IDENTICAL to CartService's private getUnitPrice:
 * a discount is only trusted when present, positive and actually lower
 * than the price. The cross-check against the cart total below fails the
 * checkout (409) if these ever disagreed, so a wrong price can never be
 * charged.
 */
const getUnitPrice = (product: {
  price: number;
  discountPrice?: number | null;
}): number =>
  typeof product.discountPrice === "number" &&
  product.discountPrice > 0 &&
  product.discountPrice < product.price
    ? product.discountPrice
    : product.price;

/** Official SSLCommerz transaction limits (decimal10,2). */
const SSLCOMMERZ_MIN_CENTS = 1000; // 10.00 BDT
const SSLCOMMERZ_MAX_CENTS = 50000000; // 500,000.00 BDT

/** Stripe's minimum charge for card payments (0.50 USD). */
const STRIPE_MIN_CHARGE_CENTS = 50;

export interface CheckoutBuyer {
  id: string;
  name: string;
  email: string;
}

export interface CheckoutSessionResult {
  paymentId: string;
  provider: PaymentProvider;
  redirectUrl: string;
  amountCents: number;
  currency: string;
  baseAmountCents: number;
  baseCurrency: string;
}

/**
 * Creates a pending Payment for the buyer's current cart and initialises
 * the selected gateway. NO Order is created here — orders only exist
 * after a verified, signed gateway callback confirms the money.
 *
 * Rules enforced (all server-side, nothing trusted from the client):
 *  - cart must be non-empty with every product still approved
 *  - no self-purchases (seller buying their own product)
 *  - every amount recomputed from database prices (BDT integer poisha)
 *  - cross-checked against the cart summary (price-tamper guard)
 *  - provider must be configured (else 503) and respect gateway limits
 */
const createCheckoutSession = async (
  buyer: CheckoutBuyer,
  provider: PaymentProvider
): Promise<CheckoutSessionResult> => {
  if (!Types.ObjectId.isValid(buyer.id)) {
    throw httpError(400, "Invalid user ID.");
  }

  /* 1. Trusted cart — server-side prices, availability, orphan purge. */
  const summary = await CartService.getCart(buyer.id);

  if (summary.itemCount === 0) {
    throw httpError(400, "Your cart is empty.");
  }

  if (summary.unavailableCount > 0) {
    throw httpError(
      409,
      "Some products in your cart are no longer available. Please review your cart and try again."
    );
  }

  /* 2. Re-read the products: still approved? not the buyer's own? */
  const productIds = summary.items.map((item) => item.productId);
  const products = (await Product.find({ _id: { $in: productIds } })
    .select(PRODUCT_SELECTION)
    .lean()) as ProductForCheckout[];

  const productById = new Map<string, ProductForCheckout>(
    products.map((product) => [String(product._id), product])
  );

  const items: IPaymentItem[] = [];

  for (const item of summary.items) {
    const product = productById.get(String(item.productId));

    if (!product) {
      throw httpError(
        409,
        "A product in your cart no longer exists. Please review your cart and try again."
      );
    }

    if (product.status !== "approved") {
      throw httpError(
        409,
        `"${product.title}" is no longer available. Please review your cart and try again.`
      );
    }

    if (String(product.sellerId) === buyer.id) {
      throw httpError(403, "You cannot purchase your own product.");
    }

    const unitPriceCents = toCents(getUnitPrice(product));

    items.push({
      productId: product._id,
      sellerId: product.sellerId,
      title: product.title,
      slug: product.slug,
      thumbnail: product.thumbnail,
      quantity: 1, // digital goods, cart has no quantity field
      unitPriceCents,
      lineTotalCents: unitPriceCents,
    });
  }

  const baseAmountCents = items.reduce(
    (sum, line) => sum + line.lineTotalCents,
    0
  );

  // Cross-check against the cart summary (both derived from the DB).
  // A difference beyond rounding means prices changed mid-checkout.
  if (Math.abs(baseAmountCents - toCents(summary.total)) > 1) {
    throw httpError(
      409,
      "Prices changed while checking out. Please review your cart and try again."
    );
  }

  if (baseAmountCents <= 0) {
    throw httpError(400, "Your cart total must be greater than zero.");
  }

  /* 3. Provider availability + per-gateway amount rules. */
  let currency: string;
  let amountCents: number;
  let fxRate: number | undefined;

  if (provider === "sslcommerz") {
    if (!isSslCommerzConfigured()) {
      throw httpError(503, "SSLCommerz payments are not available right now.");
    }
    if (baseAmountCents < SSLCOMMERZ_MIN_CENTS) {
      throw httpError(400, "Minimum order amount for SSLCommerz is 10 BDT.");
    }
    if (baseAmountCents > SSLCOMMERZ_MAX_CENTS) {
      throw httpError(
        400,
        "Maximum order amount for SSLCommerz is 500,000 BDT."
      );
    }
    currency = "BDT";
    amountCents = baseAmountCents;
  } else {
    if (!isStripeConfigured()) {
      throw httpError(503, "Stripe payments are not available right now.");
    }
    fxRate = getUsdPerBdt();
    amountCents = convertCents(baseAmountCents, fxRate);
    currency = "USD";
    if (amountCents < STRIPE_MIN_CHARGE_CENTS) {
      throw httpError(400, "Order total is too small to be charged via Stripe.");
    }
  }

  /* 4. Pending Payment with the frozen snapshot (pre-generated id so the
        SSLCommerz tran_id can reference it in one write). */
  const paymentId = new Types.ObjectId();
  const sslcommerzTranId =
    provider === "sslcommerz" ? `PM-${paymentId}` : undefined; // ≤30 chars

  const payment = await PaymentService.createPendingPayment({
    _id: paymentId,
    buyerId: buyer.id,
    provider,
    amountCents,
    currency,
    baseAmountCents,
    baseCurrency: "BDT",
    fxRate,
    sslcommerzTranId,
    items,
  });

  /* 5. Initialise the gateway — per-line charged amounts are allocated so
        they sum EXACTLY to amountCents (no reconciliation drift). */
  const chargedLines = allocateChargedAmounts(
    items.map((line) => line.lineTotalCents),
    amountCents
  );

  const gateway = getGateway(provider);

  let init: { redirectUrl: string; gatewayReferenceId: string };
  try {
    init = await gateway.initCheckout({
      paymentId: String(paymentId),
      buyer,
      items: items.map((line, index) => ({
        title: line.title,
        productId: String(line.productId),
        chargedLineCents: chargedLines[index],
      })),
      amountCents,
      currency,
      baseAmountCents,
      gatewayTranId: sslcommerzTranId,
    });
  } catch (error) {
    // Full detail stays on the server; the payment records a sanitized note.
    console.error(
      `[checkout] ${provider} session initialisation failed for payment ${paymentId}:`,
      error
    );
    await PaymentService.markFailed(
      paymentId,
      "Gateway session initialisation failed"
    ).catch(() => undefined);
    throw httpError(
      502,
      "Could not start the payment session. Please try again."
    );
  }

  /* 6. Persist the gateway reference used by webhook/IPN reconciliation. */
  if (provider === "stripe") {
    await PaymentService.attachStripeSessionId(
      paymentId,
      init.gatewayReferenceId
    );
  }

  return {
    paymentId: String(payment._id),
    provider,
    redirectUrl: init.redirectUrl,
    amountCents,
    currency,
    baseAmountCents,
    baseCurrency: "BDT",
  };
};

export const CheckoutService = {
  createCheckoutSession,
};
