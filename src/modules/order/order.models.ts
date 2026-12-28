
import { Schema, model } from "mongoose";
import { IOrder, IOrderItem } from "./order.interface.js";

// Frozen product line — deliberately NO productFile field, so download
// URLs can never leak through the orders API.
const orderItemSchema = new Schema<IOrderItem>(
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

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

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
    },

    status: {
      type: String,
      enum: ["paid", "refunded", "canceled"],
      default: "paid",
      required: true,
      index: true,
    },

    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (items: IOrderItem[]) => items.length > 0,
        message: "Order must contain at least one item.",
      },
    },

    // Base currency snapshot (BDT poisha)
    subtotalCents: { type: Number, required: true, min: 0 },
    baseCurrency: { type: String, required: true, default: "BDT" },
    // Charged amount (provider currency, integer cents)
    amountCents: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, uppercase: true, trim: true },

    paymentId: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
      required: true,
      unique: true,
    },

    // Hard idempotency guards against duplicate fulfilment (sparse: only
    // set when known, so null values never collide).
    gatewayReferenceId: { type: String, unique: true, sparse: true },
    transactionId: { type: String, unique: true, sparse: true },

    paidAt: { type: Date, required: true },
    refundedAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

// Buyer order history (newest first) + per-seller lookups for later phases
orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index({ "items.sellerId": 1, createdAt: -1 });

const Order = model<IOrder>("Order", orderSchema);

export default Order;
