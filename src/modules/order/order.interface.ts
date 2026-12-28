
import { Types } from "mongoose";
import type { PaymentProvider } from "../payment/payment.interface.js";

/** Order lifecycle. An Order only ever exists AFTER verified payment. */
export type OrderStatus = "paid" | "refunded" | "canceled";

/**
 * Frozen order line. Prices are the database snapshot (BDT, integer
 * poisha). No productFile / download URL is stored or exposed.
 */
export interface IOrderItem {
  productId: Types.ObjectId;
  sellerId: Types.ObjectId;
  title: string;
  slug: string;
  thumbnail: string;
  quantity: number;
  /** Unit price in base currency minor units (BDT poisha). */
  unitPriceCents: number;
  /** lineTotal = unitPrice * quantity in base currency minor units. */
  lineTotalCents: number;
}

export interface IOrder {
  _id: Types.ObjectId;
  /** Human-readable unique order number, e.g. PM-LXK4Q2-9F3A2B. */
  orderNumber: string;
  buyerId: Types.ObjectId;
  provider: PaymentProvider;
  status: OrderStatus;

  items: IOrderItem[];

  /** Sum of item line totals in base currency (BDT poisha). */
  subtotalCents: number;
  baseCurrency: string;
  /** Total charged at the gateway (provider currency, integer cents). */
  amountCents: number;
  currency: string;

  /** The Payment this order was fulfilled from (unique: 1 order ↔ 1 payment). */
  paymentId: Types.ObjectId;
  /**
   * Gateway reference the fulfilment was based on:
   * Stripe → checkout session id (cs_…), SSLCommerz → our tran_id.
   * Unique sparse index — the hard guard against duplicate order creation.
   */
  gatewayReferenceId?: string;
  /** Gateway transaction reference: Stripe → pi_…, SSLCommerz → bank_tran_id. */
  transactionId?: string;

  paidAt: Date;
  refundedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}
