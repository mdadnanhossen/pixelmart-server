
import { Schema, model } from "mongoose";
import { ICart } from "./cart.interface.js";

const cartSchema = new Schema<ICart>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },

    addedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    // No timestamps: the cart contract is exactly userId, productId, addedAt
    // (addedAt already records when the item was created/refreshed).
    _id: true,
    id: false,
  }
);

// Database-level guarantee against duplicate cart items, even under
// concurrent requests from the same user.
cartSchema.index({ userId: 1, productId: 1 }, { unique: true });

const Cart = model<ICart>("Cart", cartSchema);

export default Cart;
