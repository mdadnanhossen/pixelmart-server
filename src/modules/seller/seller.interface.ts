import { Types } from "mongoose";

export interface ISeller {
  userId: Types.ObjectId;
  name: string;
  email: string;
  storeName: string;
  storeDescription: string;
  profileImage?: string;
  phone?: string;
  website?: string;
  address?: string;

  socialLinks?: {
    facebook?: string;
    instagram?: string;
    linkedin?: string;
  };

  status: "pending" | "approved" | "rejected";
  rejectionReason?: string;

  createdAt?: Date;
  updatedAt?: Date;
}
