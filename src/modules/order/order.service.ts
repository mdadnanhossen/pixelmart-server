
import mongoose, { Types, ClientSession } from "mongoose";
import { randomBytes } from "node:crypto";

import Order from "./order.models.js";
import Payment from "../payment/payment.models.js";
import Cart from "../cart/cart.models.js";
import { IOrder } from "./order.interface.js";
import { PaymentService } from "../payment/payment.service.js";

// HTTP error understood by the centralized global error handler
const httpError = (
  statusCode: number,
  message: string
): Error & { statusCode: number } => {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
};

// MongoDB duplicate key error (unique indexes on paymentId /
// gatewayReferenceId / transactionId / orderNumber)
const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

/**
 * True when the deployment cannot run multi-document transactions
 * (standalone mongod). Fulfilment then falls back to sequential, mutually
 * idempotent steps — the unique indexes still make duplicate orders
 * impossible.
 */
const isTransactionUnsupported = (error: unknown): boolean => {
  const code = (error as { code?: unknown })?.code;
  const message = String((error as Error)?.message ?? "");

  return (
    code === 20 ||
    code === 631 ||
    /Transaction numbers are only allowed|Transaction API is not allowed|does not support transactions|replica set/i.test(
      message
    )
  );
};

/** Unique human-readable order number, e.g. PM-MCZ9K3-4F2A9C. */
const generateOrderNumber = (): string => {
  const time = Date.now().toString(36).toUpperCase().slice(-6);
  const random = randomBytes(3).toString("hex").toUpperCase();
  return `PM-${time}-${random}`;
};

/* ---------------- Fulfilment (gateway-verified payments only) ---------------- */

/** Verified facts reported by the gateway after server-side verification. */
export interface FulfilGatewayInfo {
  /** Stripe → session id (cs_…); SSLCommerz → our tran_id. */
  gatewayReferenceId: string;
  /** Stripe → payment_intent id (pi_…); SSLCommerz → bank_tran_id. */
  transactionId?: string;
  /** Amount the gateway actually charged (integer cents). */
  amountCents: number;
  /** Currency the gateway actually charged (BDT / USD). */
  currency: string;
  paidAt: Date;
  stripePaymentIntentId?: string;
  sslcommerzValId?: string;
}

export type FulfilResult =
  | { outcome: "fulfilled"; order: IOrder }
  | { outcome: "already-fulfilled"; order: IOrder }
  | { outcome: "rejected"; reason: "payment-refunded" };

/**
 * Creates the Order for a verified payment and completes the payment.
 *
 * Guarantees:
 *  - An Order is only created after the caller verified signature/status,
 *    amount and currency against the stored Payment snapshot.
 *  - Exactly one Order per payment: unique index on paymentId +
 *    gatewayReferenceId (duplicate key → existing order is reused).
 *  - Amount/currency are re-checked here (defence in depth) — a mismatch
 *    marks the payment requires_review and throws; nothing is fulfilled.
 *  - Only the purchased rows are removed from the buyer's cart.
 *  - Runs inside a MongoDB transaction when the deployment supports it,
 *    otherwise as sequential idempotent steps.
 */
const fulfilPayment = async (
  paymentId: Types.ObjectId | string,
  info: FulfilGatewayInfo
): Promise<FulfilResult> => {
  const session = await mongoose.startSession();

  try {
    let result: FulfilResult | undefined;

    try {
      await session.withTransaction(async () => {
        result = await performFulfil(paymentId, info, session);
      });
    } catch (error) {
      if (isTransactionUnsupported(error)) {
        // No replica set / transactions unavailable — sequential fallback.
        console.warn(
          "[fulfilment] MongoDB transactions unavailable — running sequential fulfilment:",
          (error as Error)?.message
        );
        result = await performFulfil(paymentId, info, null);
      } else {
        throw error;
      }
    }

    if (!result) {
      throw new Error("Fulfilment produced no result.");
    }
    return result;
  } finally {
    session.endSession();
  }
};

const performFulfil = async (
  paymentId: Types.ObjectId | string,
  info: FulfilGatewayInfo,
  session: ClientSession | null
): Promise<FulfilResult> => {
  const query = () => (session ? { session } : undefined);

  const payment = await Payment.findById(paymentId).session(session);

  if (!payment) {
    throw httpError(404, "Payment not found.");
  }

  // Idempotency: a payment can only be fulfilled once.
  if (payment.status === "succeeded") {
    const existing = await Order.findOne({ paymentId: payment._id }).session(
      session
    );
    if (existing) {
      return { outcome: "already-fulfilled", order: existing };
    }
    // succeeded without an order (partial legacy state) → repair below.
  }

  // A refunded payment must never be (re-)fulfilled.
  if (payment.status === "refunded") {
    return { outcome: "rejected", reason: "payment-refunded" };
  }

  // Defence in depth: the caller already reconciled, but never fulfil if
  // the stored snapshot and the gateway amount/currency disagree.
  if (
    payment.amountCents !== info.amountCents ||
    String(payment.currency).toUpperCase() !==
      String(info.currency).toUpperCase()
  ) {
    await PaymentService.markRequiresReview(
      payment._id,
      "Amount or currency mismatch at fulfilment",
      session
    );
    throw httpError(
      409,
      "Payment amount or currency does not match the stored snapshot."
    );
  }

  // --- Create the Order (unique indexes are the duplicate guard) ---
  let order: IOrder | null = null;
  let alreadyFulfilled = false;

  try {
    const created = await Order.create(
      [
        {
          orderNumber: generateOrderNumber(),
          buyerId: payment.buyerId,
          provider: payment.provider,
          status: "paid",
          items: payment.items,
          subtotalCents: payment.baseAmountCents,
          baseCurrency: payment.baseCurrency,
          amountCents: payment.amountCents,
          currency: payment.currency,
          paymentId: payment._id,
          gatewayReferenceId: info.gatewayReferenceId,
          transactionId: info.transactionId,
          paidAt: info.paidAt,
        },
      ],
      query()
    );
    order = created[0];
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;

    // Another webhook fulfilled this payment first (or a previous attempt
    // crashed after creating the order) — reuse the existing order.
    order =
      (await Order.findOne({ paymentId: payment._id }).session(session)) ??
      (await Order.findOne({
        gatewayReferenceId: info.gatewayReferenceId,
      }).session(session));

    if (!order) throw error;
    alreadyFulfilled = true;
  }

  // --- Mark the payment succeeded (idempotent) ---
  await PaymentService.markSucceeded(
    payment._id,
    {
      orderId: (order as IOrder)._id as Types.ObjectId,
      paidAt: info.paidAt,
      transactionId: info.transactionId,
      stripePaymentIntentId: info.stripePaymentIntentId,
      sslcommerzValId: info.sslcommerzValId,
    },
    session
  );

  // --- Clear ONLY the purchased items from the buyer's cart ---
  await Cart.deleteMany(
    {
      userId: payment.buyerId,
      productId: { $in: payment.items.map((item) => item.productId) },
    },
    query()
  );

  return {
    outcome: alreadyFulfilled ? "already-fulfilled" : "fulfilled",
    order: order as IOrder,
  };
};

/* ---------------- Refunds ---------------- */

export type RefundResult =
  | { outcome: "refunded" }
  | { outcome: "already-refunded" }
  | { outcome: "ignored"; reason: string };

/**
 * Applies a verified full refund: Payment succeeded → refunded and the
 * Order (if any) paid → refunded. Never downgrades other states silently —
 * refunds for payments we never fulfilled are reported for review.
 */
const refundPayment = async (
  paymentId: Types.ObjectId | string,
  refundedAt: Date = new Date()
): Promise<RefundResult> => {
  if (!Types.ObjectId.isValid(String(paymentId))) {
    throw httpError(400, "Invalid payment ID.");
  }

  const record = await Payment.findById(paymentId);

  if (!record) {
    throw httpError(404, "Payment not found.");
  }

  if (record.status === "refunded") {
    return { outcome: "already-refunded" };
  }

  if (record.status !== "succeeded") {
    await PaymentService.markRequiresReview(
      record._id,
      "Refund received for a payment that was never fulfilled",
      null
    );
    return {
      outcome: "ignored",
      reason: "payment was not in succeeded state",
    };
  }

  await PaymentService.markRefunded(record._id);

  if (record.orderId) {
    await Order.updateOne(
      { _id: record.orderId, status: "paid" },
      { $set: { status: "refunded", refundedAt } }
    );
  }

  return { outcome: "refunded" };
};

/* ---------------- Read APIs (ownership enforced) ---------------- */

/**
 * An order is visible to its buyer and to Admins. Returns null for
 * everyone else (404 — existence is never leaked).
 */
const getOrderForUser = async (
  orderId: string,
  userId: string,
  role?: string
): Promise<IOrder | null> => {
  if (!Types.ObjectId.isValid(orderId)) {
    throw httpError(400, "Invalid order ID.");
  }

  const order = await Order.findById(orderId).lean();
  if (!order) return null;

  const isOwner = String(order.buyerId) === userId;
  if (!isOwner && role !== "Admin") return null;

  return order as unknown as IOrder;
};

/** Paginated history of the buyer's own orders (latest first). */
const listMyOrders = async (
  buyerId: string,
  page = 1,
  limit = 20
): Promise<{ items: unknown[]; page: number; limit: number; total: number }> => {
  if (!Types.ObjectId.isValid(buyerId)) {
    throw httpError(400, "Invalid user ID.");
  }

  const filter = { buyerId: new Types.ObjectId(buyerId) };
  const [items, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);

  return { items, page, limit, total };
};

export const OrderService = {
  fulfilPayment,
  refundPayment,
  getOrderForUser,
  listMyOrders,
};
