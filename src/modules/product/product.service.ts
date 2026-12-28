
import { Types } from "mongoose";
import Product from "./product.models.js";
import { IProduct, ProductStatus } from "./product.interface.js";
import Category from "../category/category.models.js";
import Seller from "../seller/seller.models.js";

interface ProductQuery {
  search?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: string;
  page?: number;
  limit?: number;
}

interface AdminProductQuery {
  status?: ProductStatus;
  search?: string;
  page?: number;
  limit?: number;
}

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The user collection is managed by Better Auth and has no mongoose model,
// so sellerId cannot be populated — look up Seller profiles instead
// (also avoids exposing private user data publicly).
const attachSellerProfiles = async <T extends { sellerId: unknown }>(
  products: T[]
) => {
  const sellerIds = [
    ...new Set(products.map((product) => String(product.sellerId))),
  ];

  const sellerProfiles = sellerIds.length
    ? await Seller.find({ userId: { $in: sellerIds } })
        .select("userId name storeName")
        .lean()
    : [];

  const sellerByUserId = new Map(
    sellerProfiles.map((profile) => [String(profile.userId), profile])
  );

  return products.map((product) => {
    const profile = sellerByUserId.get(String(product.sellerId));

    return {
      ...product,
      sellerId: {
        _id: product.sellerId,
        name: profile?.name,
        storeName: profile?.storeName,
      },
    };
  });
};

// Create Product
const createProduct = async (payload: IProduct) => {
  // Verify Category
  const category = await Category.findOne({
    _id: payload.categoryId,
    isActive: true,
  });

  if (!category) {
    const error = new Error(
      "Category not found or inactive."
    ) as Error & { statusCode: number };

    error.statusCode = 404;
    throw error;
  }

  // Generate slug
  const baseSlug = payload.title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  if (!baseSlug) {
    const error = new Error(
      "Product title must contain English letters or numbers."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const slug = `${baseSlug}-${Date.now()}`;

  const product = await Product.create({
    ...payload,
    slug,
    status: "pending",
  });

  // Remove private product file information from response
  const productData = product.toObject();
  const { productFile, ...safeProduct } = productData;

  return safeProduct;
};

// Get Approved Products
const getApprovedProducts = async (query: ProductQuery) => {
  const {
    search,
    categoryId,
    minPrice,
    maxPrice,
    sort,
    page = 1,
    limit = 10,
  } = query;

  const filter: Record<string, unknown> = {
    status: "approved",
  };

  // Search
  if (search?.trim()) {
    filter.$text = { $search: search.trim() };
  }

  // Category Filter
  if (categoryId) {
    if (!Types.ObjectId.isValid(categoryId)) {
      const error = new Error(
        "Invalid category ID."
      ) as Error & { statusCode: number };

      error.statusCode = 400;
      throw error;
    }

    filter.categoryId = new Types.ObjectId(categoryId);
  }

  // Price Filter
  if (minPrice !== undefined || maxPrice !== undefined) {
    const priceFilter: Record<string, number> = {};

    if (minPrice !== undefined) {
      priceFilter.$gte = minPrice;
    }

    if (maxPrice !== undefined) {
      priceFilter.$lte = maxPrice;
    }

    filter.price = priceFilter;
  }

  // Sorting
  const sortOptions: Record<string, 1 | -1> =
  sort === "price-low"
    ? { price: 1, createdAt: -1 }
    : sort === "price-high"
      ? { price: -1, createdAt: -1 }
      : { createdAt: -1 };

  // Pagination
  const currentPage = Math.max(1, Number(page) || 1);
  const perPage = Math.min(50, Math.max(1, Number(limit) || 10));
  const skip = (currentPage - 1) * perPage;

  const [products, total] = await Promise.all([
    Product.find(filter)
  .select("-productFile")
  .populate("categoryId", "name slug")
  .sort(sortOptions)
  .skip(skip)
  .limit(perPage)
  .lean(),

    Product.countDocuments(filter),
  ]);

  // Attach the sellers' public store information.
  const productsWithStore = await attachSellerProfiles(products);

  return {
    products: productsWithStore,
    pagination: {
      total,
      page: currentPage,
      limit: perPage,
      totalPages: Math.ceil(total / perPage),
    },
  };
};

// Get a Single Approved Product (public)
const getProductById = async (productId: string) => {
  if (!Types.ObjectId.isValid(productId)) {
    const error = new Error(
      "Invalid product ID."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const product = await Product.findOne({
    _id: productId,
    status: "approved",
  })
    .select("-productFile")
    .populate("categoryId", "name slug")
    .lean();

  if (!product) {
    const error = new Error(
      "Product not found."
    ) as Error & { statusCode: number };

    error.statusCode = 404;
    throw error;
  }

  // Attach the seller's public store information
  const sellerProfile = await Seller.findOne({
    userId: product.sellerId,
  })
    .select("storeName name")
    .lean();

  return {
    ...product,
    store: sellerProfile
      ? {
          name: sellerProfile.name,
          storeName: sellerProfile.storeName,
        }
      : null,
  };
};


// Get All Products for Admin (with status filter, search and pagination)
const getAllProductsForAdmin = async (query: AdminProductQuery) => {
  const { status, search, page = 1, limit = 12 } = query;

  const filter: Record<string, unknown> = {};

  if (status) {
    filter.status = status;
  }

  if (search?.trim()) {
    filter.title = { $regex: escapeRegex(search.trim()), $options: "i" };
  }

  const currentPage = Math.max(1, Number(page) || 1);
  const perPage = Math.min(50, Math.max(1, Number(limit) || 12));
  const skip = (currentPage - 1) * perPage;

  const [products, total, statusGroups] = await Promise.all([
    Product.find(filter)
      .select("-productFile")
      .populate("categoryId", "name slug")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(perPage)
      .lean(),

    Product.countDocuments(filter),

    Product.aggregate<{ _id: ProductStatus; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  const productsWithSeller = await attachSellerProfiles(products);

  const statusCounts: Record<ProductStatus, number> = {
    pending: 0,
    approved: 0,
    rejected: 0,
    archived: 0,
  };
  let totalProducts = 0;

  statusGroups.forEach(({ _id, count }) => {
    if (_id in statusCounts) {
      statusCounts[_id] = count;
    }
    totalProducts += count;
  });

  return {
    products: productsWithSeller,
    pagination: {
      total,
      page: currentPage,
      limit: perPage,
      totalPages: Math.ceil(total / perPage),
    },
    statusCounts: { ...statusCounts, total: totalProducts },
  };
};

// Get a Single Product for Admin (any status, full moderation details)
const getProductForAdmin = async (productId: string) => {
  if (!Types.ObjectId.isValid(productId)) {
    const error = new Error(
      "Invalid product ID."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const product = await Product.findById(productId)
    .select("-productFile")
    .populate("categoryId", "name slug")
    .lean();

  if (!product) {
    const error = new Error(
      "Product not found."
    ) as Error & { statusCode: number };

    error.statusCode = 404;
    throw error;
  }

  const [productWithSeller] = await attachSellerProfiles([product]);

  return productWithSeller;
};

// Get Seller's Own Products
const getMyProducts = async (sellerId: string) => {
  if (!Types.ObjectId.isValid(sellerId)) {
    const error = new Error(
      "Invalid seller ID."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const products = await Product.find({
    sellerId: new Types.ObjectId(sellerId),
  })
    .select("-productFile")
    .populate("categoryId", "name slug")
    .sort({ createdAt: -1 })
    .lean();

  return products;
};



// Update Seller's Own Product
const updateMyProduct = async (
  sellerId: string,
  productId: string,
  payload: Partial<
    Pick<
      IProduct,
      | "categoryId"
      | "title"
      | "description"
      | "price"
      | "discountPrice"
      | "thumbnail"
      | "previewImages"
      | "productFile"
      | "tags"
      | "features"
    >
  >
) => {
  if (
    !Types.ObjectId.isValid(sellerId) ||
    !Types.ObjectId.isValid(productId)
  ) {
    const error = new Error(
      "Invalid seller or product ID."
    ) as Error & { statusCode: number };
    error.statusCode = 400;
    throw error;
  }

  const product = await Product.findOne({
    _id: productId,
    sellerId: new Types.ObjectId(sellerId),
  });

  if (!product) {
    const error = new Error(
      "Product not found."
    ) as Error & { statusCode: number };
    error.statusCode = 404;
    throw error;
  }

  if (!["pending", "rejected"].includes(product.status)) {
    const error = new Error(
      "Only pending or rejected products can be updated."
    ) as Error & { statusCode: number };
    error.statusCode = 409;
    throw error;
  }

  if (payload.categoryId) {
    const category = await Category.findOne({
      _id: payload.categoryId,
      isActive: true,
    });

    if (!category) {
      const error = new Error(
        "Category not found or inactive."
      ) as Error & { statusCode: number };
      error.statusCode = 404;
      throw error;
    }
  }

  const updateData: Record<string, unknown> = {
    ...payload,
    status: "pending",
  };

  if (payload.title) {
    const baseSlug = payload.title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    if (!baseSlug) {
      const error = new Error(
        "Product title must contain English letters or numbers."
      ) as Error & { statusCode: number };
      error.statusCode = 400;
      throw error;
    }

    updateData.slug = `${baseSlug}-${Date.now()}`;
  }

  return await Product.findByIdAndUpdate(
    productId,
    { $set: updateData },
    { new: true, runValidators: true }
  ).select("-productFile");
};

// Archive Seller's Own Product
const archiveMyProduct = async (
  sellerId: string,
  productId: string
) => {
  if (
    !Types.ObjectId.isValid(sellerId) ||
    !Types.ObjectId.isValid(productId)
  ) {
    const error = new Error(
      "Invalid seller or product ID."
    ) as Error & { statusCode: number };
    error.statusCode = 400;
    throw error;
  }

  const product = await Product.findOne({
    _id: productId,
    sellerId: new Types.ObjectId(sellerId),
  });

  if (!product) {
    const error = new Error(
      "Product not found."
    ) as Error & { statusCode: number };
    error.statusCode = 404;
    throw error;
  }

  if (product.status === "archived") {
    const error = new Error(
      "Product is already archived."
    ) as Error & { statusCode: number };
    error.statusCode = 409;
    throw error;
  }

  return await Product.findByIdAndUpdate(
    productId,
    { $set: { status: "archived" } },
    { new: true, runValidators: true }
  ).select("-productFile");
};


// Allowed admin status transitions. This prevents invalid state changes
// (e.g. re-approving an archived product directly from "pending" queues).
const ALLOWED_STATUS_TRANSITIONS: Record<ProductStatus, ProductStatus[]> = {
  pending: ["approved", "rejected", "archived"],
  approved: ["archived", "rejected"],
  rejected: ["approved", "pending"],
  archived: ["pending", "approved"],
};

// Update Product Status by Admin
const updateProductStatus = async (
  productId: string,
  status: ProductStatus,
  rejectionReason?: string
) => {
  if (!Types.ObjectId.isValid(productId)) {
    const error = new Error(
      "Invalid product ID."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const product = await Product.findById(productId);

  if (!product) {
    const error = new Error(
      "Product not found."
    ) as Error & { statusCode: number };

    error.statusCode = 404;
    throw error;
  }

  if (product.status === status) {
    const error = new Error(
      `Product is already ${status}.`
    ) as Error & { statusCode: number };

    error.statusCode = 409;
    throw error;
  }

  if (!ALLOWED_STATUS_TRANSITIONS[product.status]?.includes(status)) {
    const error = new Error(
      `A product cannot be changed from "${product.status}" to "${status}".`
    ) as Error & { statusCode: number };

    error.statusCode = 409;
    throw error;
  }

  const reason = rejectionReason?.trim() ?? "";

  if (status === "rejected" && !reason) {
    const error = new Error(
      "A rejection reason is required when rejecting a product."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const updatedProduct = await Product.findByIdAndUpdate(
    productId,
    {
      $set: {
        status,
        // Keep the reason only while the product stays rejected.
        rejectionReason: status === "rejected" ? reason : "",
      },
    },
    { new: true, runValidators: true }
  )
    .select("-productFile")
    .populate("categoryId", "name slug");

  return updatedProduct;
};

export const ProductService = {
  createProduct,
  getApprovedProducts,
  getProductById,
  getAllProductsForAdmin,
  getProductForAdmin,
  updateProductStatus,
  getMyProducts,
  updateMyProduct,
  archiveMyProduct,
};
