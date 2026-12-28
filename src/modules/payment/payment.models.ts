
import { Schema, model } from "mongoose";
import { IPayment, IPaymentItem } from "./payment.interface.js";

// Frozen product line — no productFile/download URL is ever snapshotted.
const paymentItemSchema = new Schema<IPaymentItem>(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    sellerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true },
    thumbnail: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    // Integer minor units (BDT poisha) — never floats.
    unitPriceCents: { type: Number, required: true, min: 0 },
    lineTotalCents: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const paymentSchema = new Schema<IPayment>(
  {
    buyerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    provider: {
      type: String,
      enum: ["stripe", "sslcommerz"],
      required: true,
      index: true,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "processing",
        "succeeded",
        "failed",
        "canceled",
        "refunded",
        "requires_review",
      ],
      default: "pending",
      required: true,
      index: true,
    },

    // Charged amount (provider currency, integer cents)
    amountCents: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, uppercase: true, trim: true },

    // Platform pricing snapshot from the database (always BDT)
    baseAmountCents: { type: Number, required: true, min: 0 },
    baseCurrency: { type: String, required: true, default: "BDT" },
    fxRate: { type: Number, min: 0 },

    // Gateway transaction reference — unique when present (sparse).
    transactionId: { type: String, unique: true, sparse: true },

    /* Stripe */
    stripeCheckoutSessionId: { type: String, unique: true, sparse: true },
    stripePaymentIntentId: { type: String, index: true },

    /* SSLCommerz */
    sslcommerzTranId: { type: String, unique: true, sparse: true },
    sslcommerzValId: { type: String },

    // One payment maps to at most one order (sparse unique enforces it).
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      unique: true,
      sparse: true,
    },

    items: {
      type: [paymentItemSchema],
      required: true,
      validate: {
        validator: (items: IPaymentItem[]) => items.length > 0,
        message: "Payment must contain at least one item.",
      },
    },

    paidAt: { type: Date },
    refundedAt: { type: Date },
    failureReason: { type: String, trim: true, maxlength: 300 },
  },
  {
    timestamps: true,
  }
);

// Buyer history + webhook lookups
paymentSchema.index({ buyerId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });

const Payment = model<IPayment>("Payment", paymentSchema);

export default Payment;
