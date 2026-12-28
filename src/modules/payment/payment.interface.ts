
import { Types } from "mongoose";

/** Payment gateway used for this checkout. */
export type PaymentProvider = "stripe" | "sslcommerz";

/**
 * Payment lifecycle:
 *  - pending        : created at checkout, gateway initialised, not paid
 *  - processing     : a verified gateway callback is being fulfilled
 *  - succeeded      : verified payment + Order created
 *  - failed         : gateway reported failure/expire/cancel
 *  - canceled       : abandoned/superseded before payment
 *  - refunded       : full refund confirmed by the gateway
 *  - requires_review: amount/currency mismatch or high-risk — held for
 *                     manual review, deliberately NOT fulfilled
 */
export type PaymentStatus =
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | "canceled"
  | "refunded"
  | "requires_review";

/**
 * Frozen product line captured at checkout time. Prices are the trusted
 * database values (BDT, integer poisha). NEVER contains productFile —
 * download URLs must not leak through payment/order APIs.
 */
export interface IPaymentItem {
  productId: Types.ObjectId;
  sellerId: Types.ObjectId;
  title: string;
  slug: string;
  thumbnail: string;
  /** Digital goods are always quantity 1 (the cart has no quantity field). */
  quantity: number;
  /** Unit price in base currency minor units (BDT poisha). */
  unitPriceCents: number;
  /** lineTotal = unitPrice * quantity in base currency minor units. */
  lineTotalCents: number;
}

export interface IPayment {
  _id: Types.ObjectId;
  buyerId: Types.ObjectId;
  provider: PaymentProvider;
  status: PaymentStatus;

  /** Amount actually charged at the gateway (provider currency, cents). */
  amountCents: number;
  /** Currency charged at the gateway: "BDT" (SSLCommerz) or "USD" (Stripe). */
  currency: string;
  /** Platform pricing snapshot from the database (always BDT). */
  baseAmountCents: number;
  baseCurrency: string;
  /** FX rate applied when charging (USD per BDT; Stripe only). */
  fxRate?: number;

  /**
   * Gateway-side transaction reference, set once known:
   * Stripe → payment_intent id (pi_…), SSLCommerz → bank_tran_id.
   * Unique sparse index — one gateway transaction per payment.
   */
  transactionId?: string;

  /* Stripe references */
  stripeCheckoutSessionId?: string;
  stripePaymentIntentId?: string;

  /* SSLCommerz references */
  /** Our tran_id sent to SSLCommerz (unique, `PM-<paymentId>`). */
  sslcommerzTranId?: string;
  /** val_id returned by the SSLCommerz validation API. */
  sslcommerzValId?: string;

  /** Set when fulfilment created the Order (unique sparse: 1 payment → 1 order). */
  orderId?: Types.ObjectId;

  /** Product/price snapshot frozen at checkout (source of the Order items). */
  items: IPaymentItem[];

  paidAt?: Date;
  refundedAt?: Date;
  /** Short, sanitized reason for failed/review states — never secrets. */
  failureReason?: string;

  createdAt: Date;
  updatedAt: Date;
}
