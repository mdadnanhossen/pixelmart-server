
import { z } from "zod";

export const createSellerValidationSchema = z
  .object({
    storeName: z
      .string()
      .trim()
      .min(3, "Store name must be at least 3 characters.")
      .max(50, "Store name cannot exceed 50 characters."),

    storeDescription: z
      .string()
      .trim()
      .min(10, "Store description must be at least 10 characters.")
      .max(500, "Store description cannot exceed 500 characters."),

    profileImage: z.string().url().optional().or(z.literal("")),

    phone: z
      .string()
      .trim()
      .min(1, "Phone number cannot be empty.")
      .max(20, "Phone number cannot exceed 20 characters.")
      .optional(),

    website: z.string().url().optional().or(z.literal("")),

    address: z.string().trim().max(200).optional(),

    socialLinks: z
      .object({
        facebook: z.string().url().optional().or(z.literal("")),
        instagram: z.string().url().optional().or(z.literal("")),
        linkedin: z.string().url().optional().or(z.literal("")),
      })
      .strict()
      .optional(),
  })
  .strict();

export type CreateSellerInput = z.infer<
  typeof createSellerValidationSchema
>;

// Update Seller Profile Validation (approved sellers only)
export const updateSellerProfileValidationSchema = z
  .object({
    storeName: z
      .string()
      .trim()
      .min(3, "Store name must be at least 3 characters.")
      .max(50, "Store name cannot exceed 50 characters.")
      .optional(),

    storeDescription: z
      .string()
      .trim()
      .min(10, "Store description must be at least 10 characters.")
      .max(500, "Store description cannot exceed 500 characters.")
      .optional(),

    profileImage: z.string().url().optional().or(z.literal("")),

    phone: z
      .string()
      .trim()
      .min(1, "Phone number cannot be empty.")
      .max(20, "Phone number cannot exceed 20 characters.")
      .optional(),

    website: z.string().url().optional().or(z.literal("")),

    address: z.string().trim().max(200).optional(),

    socialLinks: z
      .object({
        facebook: z.string().url().optional().or(z.literal("")),
        instagram: z.string().url().optional().or(z.literal("")),
        linkedin: z.string().url().optional().or(z.literal("")),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required to update.",
  });

export type UpdateSellerProfileInput = z.infer<
  typeof updateSellerProfileValidationSchema
>;
