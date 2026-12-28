
import { db } from "../../config/mongodb.js";
import Product from "../product/product.models.js";
import Seller from "../seller/seller.models.js";
import Category from "../category/category.models.js";
import {
  AdminActivity,
  AdminDashboardStats,
} from "./admin.interface.js";

/** How many recent records are surfaced in the activity feed. */
const ACTIVITY_LIMIT = 20;

/** Revenue stays unavailable until a real payments module exists. */
const REVENUE_UNAVAILABLE_REASON =
  "No payment records exist yet — revenue reporting will appear once payments are implemented.";

const startOfCurrentMonth = (): Date => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
};

const toIso = (value?: Date | string | null): string =>
  value ? new Date(value).toISOString() : new Date(0).toISOString();

interface StatusCountRow {
  _id: string;
  count: number;
}

const countOfStatus = (rows: StatusCountRow[], status: string): number =>
  rows.find((row) => row._id === status)?.count ?? 0;

/**
 * Builds a chronological feed from real records. Every entry describes a
 * document that actually exists — nothing here is templated sample data.
 */
const buildActivities = (
  products: Array<{
    _id?: unknown;
    title?: string;
    status?: string;
    createdAt?: Date;
  }>,
  sellers: Array<{
    _id?: unknown;
    storeName?: string;
    status?: string;
    createdAt?: Date;
  }>,
  users: Array<{ _id?: unknown; name?: string; createdAt?: Date }>,
  categories: Array<{ _id?: unknown; name?: string; createdAt?: Date }>
): AdminActivity[] => {
  const items: AdminActivity[] = [];

  for (const product of products) {
    const title = product.title || "Untitled product";

    const description =
      product.status === "pending"
        ? `“${title}” is awaiting review.`
        : product.status === "approved"
          ? `“${title}” is live on the marketplace.`
          : product.status === "rejected"
            ? `“${title}” was rejected.`
            : `“${title}” was archived.`;

    items.push({
      id: `product_${String(product._id)}`,
      type: "product",
      title: "New product submitted",
      description,
      timestamp: toIso(product.createdAt),
    });
  }

  for (const seller of sellers) {
    const storeName = seller.storeName || "A new store";

    const description =
      seller.status === "pending"
        ? `“${storeName}” applied to sell and is awaiting approval.`
        : seller.status === "approved"
          ? `“${storeName}” is an approved seller.`
          : `“${storeName}” seller application was rejected.`;

    items.push({
      id: `seller_${String(seller._id)}`,
      type: "seller",
      title: "New seller application",
      description,
      timestamp: toIso(seller.createdAt),
    });
  }

  for (const user of users) {
    items.push({
      id: `user_${String(user._id)}`,
      type: "user",
      title: "New user registered",
      description: `${user.name || "A new user"} created an account.`,
      timestamp: toIso(user.createdAt),
    });
  }

  for (const category of categories) {
    items.push({
      id: `category_${String(category._id)}`,
      type: "category",
      title: "Category created",
      description: `“${category.name || "Unnamed category"}” category was added.`,
      timestamp: toIso(category.createdAt),
    });
  }

  return items
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, ACTIVITY_LIMIT);
};

const getDashboardStats = async (): Promise<AdminDashboardStats> => {
  const monthStart = startOfCurrentMonth();

  const [
    totalUsers,
    usersThisMonth,
    sellerStatusRows,
    sellersThisMonth,
    productStatusRows,
    productsThisMonth,
    totalCategories,
    recentProducts,
    recentSellers,
    recentUsers,
    recentCategories,
  ] = await Promise.all([
    db.collection("user").countDocuments(),
    db.collection("user").countDocuments({ createdAt: { $gte: monthStart } }),
    Seller.aggregate<StatusCountRow>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Seller.countDocuments({ createdAt: { $gte: monthStart } }),
    Product.aggregate<StatusCountRow>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Product.countDocuments({ createdAt: { $gte: monthStart } }),
    Category.countDocuments(),
    Product.find({})
      .sort({ createdAt: -1 })
      .limit(8)
      .select("title status createdAt")
      .lean(),
    Seller.find({})
      .sort({ createdAt: -1 })
      .limit(6)
      .select("storeName status createdAt")
      .lean(),
    db
      .collection("user")
      .find({})
      .sort({ createdAt: -1 })
      .limit(6)
      .project({ name: 1, createdAt: 1 })
      .toArray(),
    Category.find({})
      .sort({ createdAt: -1 })
      .limit(4)
      .select("name createdAt")
      .lean(),
  ]);

  const pendingProducts = countOfStatus(productStatusRows, "pending");
  const approvedProducts = countOfStatus(productStatusRows, "approved");
  const pendingSellers = countOfStatus(sellerStatusRows, "pending");

  const activities = buildActivities(
    recentProducts,
    recentSellers,
    recentUsers,
    recentCategories
  );

  return {
    totals: {
      users: totalUsers,
      sellers: sellerStatusRows.reduce((sum, row) => sum + row.count, 0),
      products: productStatusRows.reduce((sum, row) => sum + row.count, 0),
      categories: totalCategories,
      pendingProducts,
      approvedProducts,
      pendingSellers,
    },
    thisMonth: {
      users: usersThisMonth,
      sellers: sellersThisMonth,
      products: productsThisMonth,
    },
    revenue: {
      available: false,
      total: null,
      reason: REVENUE_UNAVAILABLE_REASON,
    },
    pendingActions: [
      {
        key: "products",
        title: "Product Approvals",
        description: "Products waiting for review",
        count: pendingProducts,
      },
      {
        key: "sellers",
        title: "Seller Applications",
        description: "Seller accounts awaiting approval",
        count: pendingSellers,
      },
    ],
    activities,
  };
};

export const AdminService = {
  getDashboardStats,
};
