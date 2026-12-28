
import { ObjectId } from "mongodb";
import { Types } from "mongoose";
import { ISeller } from "./seller.interface.js";
import Seller from "./seller.models.js";
import Product from "../product/product.models.js";
import { db } from "../../config/mongodb.js";

const getSellerController = async () => {
  return await Seller.find().sort({ createdAt: -1 });
};

const createSeller = async (payload: ISeller) => {
  const existingSeller = await Seller.findOne({
    userId: payload.userId,
  });

  if (existingSeller) {
    const error = new Error(
      "You have already submitted a seller application."
    ) as Error & { statusCode: number };

    error.statusCode = 409;
    throw error;
  }

  return await Seller.create({
    ...payload,
    status: "pending",
  });
};

export interface SellerProductStats {
  totalProducts: number;
  approvedProducts: number;
  pendingProducts: number;
  rejectedProducts: number;
  archivedProducts: number;
  averageRating: number;
  totalReviews: number;
}

const emptyStats = (): SellerProductStats => ({
  totalProducts: 0,
  approvedProducts: 0,
  pendingProducts: 0,
  rejectedProducts: 0,
  archivedProducts: 0,
  averageRating: 0,
  totalReviews: 0,
});

// Aggregate real product statistics for a seller from MongoDB
const getProductStats = async (
  userId: string
): Promise<SellerProductStats> => {
  const [result] = await Product.aggregate([
    {
      $match: { sellerId: new Types.ObjectId(userId) },
    },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        approved: {
          $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] },
        },
        pending: {
          $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
        },
        rejected: {
          $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
        },
        archived: {
          $sum: { $cond: [{ $eq: ["$status", "archived"] }, 1, 0] },
        },
        totalReviews: { $sum: { $ifNull: ["$totalReviews", 0] } },
        ratingTotal: {
          $sum: { $ifNull: ["$averageRating", 0] },
        },
        ratedCount: {
          $sum: {
            $cond: [
              { $gt: [{ $ifNull: ["$averageRating", 0] }, 0] },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  if (!result) {
    return emptyStats();
  }

  return {
    totalProducts: result.total,
    approvedProducts: result.approved,
    pendingProducts: result.pending,
    rejectedProducts: result.rejected,
    archivedProducts: result.archived,
    averageRating:
      result.ratedCount > 0
        ? Math.round((result.ratingTotal / result.ratedCount) * 10) / 10
        : 0,
    totalReviews: result.totalReviews,
  };
};

const getMySellerProfile = async (userId: string) => {
  const seller = await Seller.findOne({
    userId,
    status: "approved",
  }).select("-__v");

  if (!seller) {
    const error = new Error("Seller profile not found.") as Error & {
      statusCode: number;
    };

    error.statusCode = 404;
    throw error;
  }

  const stats = await getProductStats(userId);

  return { seller, stats };
};

type UpdateSellerProfilePayload = Partial<
  Pick<
    ISeller,
    | "storeName"
    | "storeDescription"
    | "profileImage"
    | "phone"
    | "website"
    | "address"
    | "socialLinks"
  >
>;

const updateMySellerProfile = async (
  userId: string,
  payload: UpdateSellerProfilePayload
) => {
  const seller = await Seller.findOne({
    userId,
    status: "approved",
  });

  if (!seller) {
    const error = new Error("Seller profile not found.") as Error & {
      statusCode: number;
    };

    error.statusCode = 404;
    throw error;
  }

  const updatedSeller = await Seller.findOneAndUpdate(
    { userId },
    { $set: payload },
    {
      new: true,
      runValidators: true,
    }
  ).select("-__v");

  return updatedSeller;
};

const updateSellerStatus = async (
  sellerId: string,
  status: "approved" | "rejected",
  rejectionReason?: string
) => {
  if (!ObjectId.isValid(sellerId)) {
    const error = new Error("Invalid seller ID.") as Error & {
      statusCode: number;
    };
    error.statusCode = 400;
    throw error;
  }

  const seller = await Seller.findById(sellerId);

  if (!seller) {
    const error = new Error("Seller application not found.") as Error & {
      statusCode: number;
    };
    error.statusCode = 404;
    throw error;
  }

  if (seller.status !== "pending") {
    const error = new Error(
      "Only pending applications can be updated."
    ) as Error & { statusCode: number };

    error.statusCode = 409;
    throw error;
  }

  if (status === "rejected" && !rejectionReason?.trim()) {
    const error = new Error(
      "Rejection reason is required."
    ) as Error & { statusCode: number };

    error.statusCode = 400;
    throw error;
  }

  const userId = seller.userId.toString();

  const userUpdate = await db.collection("user").updateOne(
    { _id: new ObjectId(userId) },
    {
      $set: {
        role: status === "approved" ? "Seller" : "Buyer",
        updatedAt: new Date(),
      },
    }
  );

  if (userUpdate.matchedCount === 0) {
    const error = new Error(
      "Associated user account not found."
    ) as Error & { statusCode: number };

    error.statusCode = 404;
    throw error;
  }

  const updatedSeller = await Seller.findByIdAndUpdate(
    sellerId,
    {
      $set: {
        status,
        rejectionReason:
          status === "rejected" ? rejectionReason?.trim() : "",
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  return updatedSeller;
};

export const SellerService = {
  getSellerController,
  createSeller,
  updateSellerStatus,
  getMySellerProfile,
  updateMySellerProfile,
};
