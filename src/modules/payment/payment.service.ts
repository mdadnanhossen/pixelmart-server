
import { Types, ClientSession } from "mongoose";
import Payment from "./payment.models.js";
import {
  IPayment,
  PaymentProvider,
  PaymentStatus,
} from "./payment.interface.js";

// HTTP error understood by the centralized global error handler
const httpError = (
  statusCode: number,
  message: string
): Error & { statusCode: number } => {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
};

// MongoDB duplicate key error (unique sparse indexes on gateway refs)
const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

/** Fields excluded from list responses (payload size + no line detail). */
const LIST_PROJECTION = "-items";

interface CreatePendingPaymentInput {
  _id: Types.ObjectId;
  buyerId: string;
  provider: PaymentProvider;
  amountCents: number;
  currency: string;
  baseAmountCents: number;
  baseCurrency: string;
  fxRate?: number;
  sslcommerzTranId?: string;
  items: IPayment["items"];
}

/** Creates the pending Payment record with the frozen checkout snapshot. */
const createPendingPayment = async (
  input: CreatePendingPaymentInput
): Promise<IPayment> => {
  try {
    return await Payment.create({
      _id: input._id,
      buyerId: new Types.ObjectId(input.buyerId),
      provider: input.provider,
      status: "pending",
      amountCents: input.amountCents,
      currency: input.currency,
      baseAmountCents: input.baseAmountCents,
      baseCurrency: input.baseCurrency,
      fxRate: input.fxRate,
      sslcommerzTranId: input.sslcommerzTranId,
      items: input.items,
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw httpError(409, "A payment session is already in progress.");
    }
    throw error;
  }
};

/** Stores the Stripe checkout session id on the pending payment. */
const attachStripeSessionId = async (
  paymentId: Types.ObjectId,
  stripeCheckoutSessionId: string
): Promise<void> => {
  await Payment.updateOne(
    { _id: paymentId },
    { $set: { stripeCheckoutSessionId } }
  );
};

/* ---------------- Gateway reference lookups (webhooks) ---------------- */

const getByStripeSessionId = async (
  sessionId: string
): Promise<IPayment | null> =>
  Payment.findOne({ stripeCheckoutSessionId: sessionId });

const getByStripePaymentIntent = async (
  paymentIntentId: string
): Promise<IPayment | null> =>
  Payment.findOne({ stripePaymentIntentId: paymentIntentId });

const getBySslCommerzTranId = async (
  tranId: string
): Promise<IPayment | null> => Payment.findOne({ sslcommerzTranId: tranId });

/* ---------------- Read APIs (ownership enforced) ---------------- */

/**
 * A payment is visible to its buyer and to Admins. Returns null for
 * everyone else (404 — existence is never leaked to other accounts).
 */
const getPaymentForUser = async (
  paymentId: string,
  userId: string,
  role?: string
): Promise<IPayment | null> => {
  if (!Types.ObjectId.isValid(paymentId)) {
    throw httpError(400, "Invalid payment ID.");
  }

  const payment = await Payment.findById(paymentId).lean();
  if (!payment) return null;

  const isOwner = String(payment.buyerId) === userId;
  if (!isOwner && role !== "Admin") return null;

  return payment as IPayment;
};

/** Paginated history of the buyer's own payments (latest first). */
const listMyPayments = async (
  buyerId: string,
  page = 1,
  limit = 20
): Promise<{ items: unknown[]; page: number; limit: number; total: number }> => {
  if (!Types.ObjectId.isValid(buyerId)) {
    throw httpError(400, "Invalid user ID.");
  }

  const filter = { buyerId: new Types.ObjectId(buyerId) };
  const [items, total] = await Promise.all([
    Payment.find(filter)
      .select(LIST_PROJECTION)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
  ]);

  return { items, page, limit, total };
};

/* ---------------- State transitions (gateway callbacks only) ---------------- */

/**
 * pending/processing → failed. Guarded so a late failure event can never
 * downgrade a payment that was already verified and fulfilled.
 */
const markFailed = async (
  paymentId: Types.ObjectId | string,
  reason: string,
  session?: ClientSession | null
): Promise<void> => {
  await Payment.updateOne(
    { _id: paymentId, status: { $in: ["pending", "processing"] } },
    {
      $set: {
        status: "failed" satisfies PaymentStatus,
        failureReason: reason.slice(0, 300),
      },
    },
    session ? { session } : undefined
  );
};

/**
 * pending/processing → requires_review (amount/currency mismatch or
 * high-risk transaction). The payment is deliberately NOT fulfilled.
 */
const markRequiresReview = async (
  paymentId: Types.ObjectId | string,
  reason: string,
  session?: ClientSession | null
): Promise<void> => {
  await Payment.updateOne(
    { _id: paymentId, status: { $in: ["pending", "processing"] } },
    {
      $set: {
        status: "requires_review" satisfies PaymentStatus,
        failureReason: reason.slice(0, 300),
      },
    },
    session ? { session } : undefined
  );
};

/** Marks a verified payment as succeeded and links it to its Order. */
const markSucceeded = async (
  paymentId: Types.ObjectId | string,
  update: {
    orderId: Types.ObjectId;
    paidAt: Date;
    transactionId?: string;
    stripePaymentIntentId?: string;
    sslcommerzValId?: string;
  },
  session?: ClientSession | null
): Promise<void> => {
  const $set: Record<string, unknown> = {
    status: "succeeded" satisfies PaymentStatus,
    orderId: update.orderId,
    paidAt: update.paidAt,
  };

  if (update.transactionId) $set.transactionId = update.transactionId;
  if (update.stripePaymentIntentId)
    $set.stripePaymentIntentId = update.stripePaymentIntentId;
  if (update.sslcommerzValId) $set.sslcommerzValId = update.sslcommerzValId;

  await Payment.updateOne(
    { _id: paymentId, status: { $ne: "refunded" } },
    { $set, $unset: { failureReason: 1 } },
    session ? { session } : undefined
  );
};

/** succeeded → refunded. Only a fulfilled payment can be refunded. */
const markRefunded = async (
  paymentId: Types.ObjectId | string
): Promise<boolean> => {
  const result = await Payment.updateOne(
    { _id: paymentId, status: "succeeded" },
    {
      $set: {
        status: "refunded" satisfies PaymentStatus,
        refundedAt: new Date(),
      },
    }
  );
  return result.modifiedCount > 0;
};

export const PaymentService = {
  createPendingPayment,
  attachStripeSessionId,
  getByStripeSessionId,
  getByStripePaymentIntent,
  getBySslCommerzTranId,
  getPaymentForUser,
  listMyPayments,
  markFailed,
  markRequiresReview,
  markSucceeded,
  markRefunded,
};
