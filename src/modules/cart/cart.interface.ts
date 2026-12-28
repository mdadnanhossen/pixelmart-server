
import { Types } from "mongoose";

// A cart row: one product per user (enforced by a unique compound index).
export interface ICart {
  userId: Types.ObjectId;
  productId: Types.ObjectId;
  addedAt: Date;
}

// Product details exposed in cart responses. Prices are always read from the
// product document in the database — never from the client.
export interface ICartProduct {
  _id: Types.ObjectId;
  title: string;
  slug: string;
  thumbnail: string;
  price: number;
  discountPrice?: number;
  // Effective price used for totals (discount price when it actually applies).
  unitPrice: number;
  // False when the product still exists but is no longer approved
  // (pending / rejected / archived) — such rows are excluded from totals.
  isAvailable: boolean;
}

export interface ICartItem {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  addedAt: Date;
  product: ICartProduct;
}

export interface ICartSummary {
  items: ICartItem[];
  // Total number of rows currently stored in the cart.
  itemCount: number;
  // Rows whose product exists but is not approved (excluded from totals).
  unavailableCount: number;
  // Sum of unitPrice over available items, from trusted database prices.
  subtotal: number;
  // Digital goods have no shipping/tax model — total equals subtotal.
  total: number;
}
