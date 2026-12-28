
import { Types } from "mongoose";

export type ProductStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "archived";

export interface IProduct {
  sellerId: Types.ObjectId;
  categoryId: Types.ObjectId;

  title: string;
  slug: string;
  description: string;

  price: number;
  discountPrice?: number;

  thumbnail: string;
  previewImages?: string[];

  productFile: {
    url: string;
    publicId: string;
  };

  tags: string[];
  features: string[];

  status: ProductStatus;
  rejectionReason?: string;

  averageRating?: number;
  totalReviews?: number;

  createdAt?: Date;
  updatedAt?: Date;
}
