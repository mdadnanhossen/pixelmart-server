
import { Types } from "mongoose";
import Cart from "./cart.models.js";
import Product from "../product/product.models.js";
import { IProduct } from "../product/product.interface.js";
import { ICartItem, ICartSummary } from "./cart.interface.js";

// HTTP error understood by the centralized global error handler
const httpError = (
  statusCode: number,
  message: string
): Error & { statusCode: number } => {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
};

// MongoDB duplicate key error (unique compound index on userId + productId)
const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

// Product fields needed to render and price a cart row
const PRODUCT_SELECTION =
  "title slug thumbnail price discountPrice status sellerId";

interface CartRow {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  addedAt: Date;
}

type ProductForCart = Pick<
  IProduct,
  "title" | "slug" | "thumbnail" | "price" | "discountPrice" | "status" | "sellerId"
> & { _id: Types.ObjectId };

// Round money values to 2 decimals to avoid float artifacts in responses
const round2 = (value: number): number => Math.round(value * 100) / 100;

// The unit price always comes from the database. A discount price is only
// trusted when it is present, positive and actually lower than the price.
const getUnitPrice = (product: {
  price: number;
  discountPrice?: number | null;
}): number =>
  typeof product.discountPrice === "number" &&
  product.discountPrice > 0 &&
  product.discountPrice < product.price
    ? product.discountPrice
    : product.price;

const buildCartItem = (
  row: CartRow,
  product: ProductForCart,
  isAvailable: boolean
): ICartItem => ({
  _id: row._id,
  productId: row.productId,
  addedAt: row.addedAt,
  product: {
    _id: product._id,
    title: product.title,
    slug: product.slug,
    thumbnail: product.thumbnail,
    price: product.price,
    discountPrice: product.discountPrice ?? undefined,
    unitPrice: getUnitPrice(product),
    isAvailable,
  },
});

// Loads the user's cart rows, joins the current product documents and
// computes totals from trusted database prices.
// - Rows whose product was deleted are purged (missing products).
// - Rows whose product is no longer approved are kept but flagged
//   unavailable and excluded from subtotal/total.
const buildCartSummary = async (userId: string): Promise<ICartSummary> => {
  const rows = (await Cart.find({ userId: new Types.ObjectId(userId) })
    .sort({ addedAt: -1, _id: -1 })
    .lean()) as CartRow[];

  const productIds = rows.map((row) => row.productId);

  const products = productIds.length
    ? await Product.find({ _id: { $in: productIds } })
        .select(PRODUCT_SELECTION)
        .lean()
    : [];

  const productById = new Map<string, ProductForCart>(
    products.map((product) => [String(product._id), product])
  );

  const items: ICartItem[] = [];
  const orphanedRowIds: Types.ObjectId[] = [];
  let subtotal = 0;
  let unavailableCount = 0;

  for (const row of rows) {
    const product = productById.get(String(row.productId));

    // Product document no longer exists (deleted) — purge the stale row.
    if (!product) {
      orphanedRowIds.push(row._id);
      continue;
    }

    const isAvailable = product.status === "approved";

    if (isAvailable) {
      subtotal += getUnitPrice(product);
    } else {
      unavailableCount += 1;
    }

    items.push(buildCartItem(row, product, isAvailable));
  }

  if (orphanedRowIds.length) {
    await Cart.deleteMany({ _id: { $in: orphanedRowIds } });
  }

  return {
    items,
    itemCount: items.length,
    unavailableCount,
    subtotal: round2(subtotal),
    total: round2(subtotal),
  };
};

// Get the current user's cart (only their own rows — always scoped by userId)
const getCart = async (userId: string): Promise<ICartSummary> => {
  if (!Types.ObjectId.isValid(userId)) {
    throw httpError(400, "Invalid user ID.");
  }

  return buildCartSummary(userId);
};

// Add a product to the cart
const addToCart = async (
  userId: string,
  productId: string
): Promise<ICartItem> => {
  if (!Types.ObjectId.isValid(userId)) {
    throw httpError(400, "Invalid user ID.");
  }

  if (!Types.ObjectId.isValid(productId)) {
    throw httpError(400, "Invalid product ID.");
  }

  const userObjectId = new Types.ObjectId(userId);
  const productObjectId = new Types.ObjectId(productId);

  const product = await Product.findById(productObjectId)
    .select(PRODUCT_SELECTION)
    .lean();

  if (!product) {
    throw httpError(404, "Product not found.");
  }

  if (product.status !== "approved") {
    throw httpError(409, "This product is not available.");
  }

  // Sellers must not buy their own products
  if (String(product.sellerId) === userId) {
    throw httpError(403, "You cannot add your own product to your cart.");
  }

  const existingItem = await Cart.findOne({
    userId: userObjectId,
    productId: productObjectId,
  });

  if (existingItem) {
    throw httpError(409, "This product is already in your cart.");
  }

  let row: CartRow;

  try {
    row = await Cart.create({
      userId: userObjectId,
      productId: productObjectId,
      addedAt: new Date(),
    });
  } catch (error) {
    // Concurrent duplicate requests are caught by the unique compound index
    if (isDuplicateKeyError(error)) {
      throw httpError(409, "This product is already in your cart.");
    }
    throw error;
  }

  return buildCartItem(row, product, true);
};

// Update (re-validate and refresh) a cart item.
// The only mutable field is addedAt, so an update refreshes the timestamp
// after confirming the product is still approved and available. Stale rows
// (deleted or unavailable products) are removed and reported as errors.
const updateCartItem = async (
  userId: string,
  productId: string
): Promise<ICartItem> => {
  if (!Types.ObjectId.isValid(userId)) {
    throw httpError(400, "Invalid user ID.");
  }

  if (!Types.ObjectId.isValid(productId)) {
    throw httpError(400, "Invalid product ID.");
  }

  const userObjectId = new Types.ObjectId(userId);
  const productObjectId = new Types.ObjectId(productId);

  const row = await Cart.findOne({
    userId: userObjectId,
    productId: productObjectId,
  });

  if (!row) {
    throw httpError(404, "Product is not in your cart.");
  }

  const product = await Product.findById(productObjectId)
    .select(PRODUCT_SELECTION)
    .lean();

  // Product was deleted — remove the stale cart row
  if (!product) {
    await Cart.deleteOne({ _id: row._id });
    throw httpError(
      404,
      "Product no longer exists. It has been removed from your cart."
    );
  }

  // Product is no longer approved — remove it from the cart
  if (product.status !== "approved") {
    await Cart.deleteOne({ _id: row._id });
    throw httpError(
      409,
      "This product is no longer available. It has been removed from your cart."
    );
  }

  if (String(product.sellerId) === userId) {
    throw httpError(403, "You cannot keep your own product in your cart.");
  }

  row.addedAt = new Date();
  await row.save();

  return buildCartItem(row, product, true);
};

// Remove one item from the cart
const removeFromCart = async (
  userId: string,
  productId: string
): Promise<{ productId: string; removed: boolean }> => {
  if (!Types.ObjectId.isValid(userId)) {
    throw httpError(400, "Invalid user ID.");
  }

  if (!Types.ObjectId.isValid(productId)) {
    throw httpError(400, "Invalid product ID.");
  }

  const result = await Cart.deleteOne({
    userId: new Types.ObjectId(userId),
    productId: new Types.ObjectId(productId),
  });

  if (!result.deletedCount) {
    throw httpError(404, "Product is not in your cart.");
  }

  return { productId, removed: true };
};

// Clear the entire cart
const clearCart = async (
  userId: string
): Promise<{ deletedCount: number }> => {
  if (!Types.ObjectId.isValid(userId)) {
    throw httpError(400, "Invalid user ID.");
  }

  const result = await Cart.deleteMany({
    userId: new Types.ObjectId(userId),
  });

  return { deletedCount: result.deletedCount ?? 0 };
};

export const CartService = {
  getCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
};
