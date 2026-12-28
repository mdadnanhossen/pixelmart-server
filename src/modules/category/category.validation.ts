
import { z } from "zod";

const slugSchema = z
  .string()
  .trim()
  .min(3, "Slug must be at least 3 characters.")
  .max(60, "Slug cannot exceed 60 characters.")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug may only contain lowercase letters, numbers and hyphens."
  );

const categoryNameSchema = z
  .string()
  .trim()
  .min(3, "Category name must be at least 3 characters.")
  .max(50, "Category name cannot exceed 50 characters.");

const categoryDescriptionSchema = z
  .string()
  .trim()
  .max(500, "Description cannot exceed 500 characters.");

const categoryImageSchema = z
  .string()
  .url("Please provide a valid image URL.")
  .optional()
  .or(z.literal(""));

const parentCategorySchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid parent category ID.")
  .optional()
  .nullable();

export const createCategoryValidationSchema = z
  .object({
    name: categoryNameSchema,

    slug: slugSchema.optional(),

    description: categoryDescriptionSchema.optional(),

    image: categoryImageSchema,

    parentCategory: parentCategorySchema,
  })
  .strict();

export type CreateCategoryInput = z.infer<
  typeof createCategoryValidationSchema
>;

export const updateCategoryValidationSchema = z
  .object({
    name: categoryNameSchema.optional(),

    slug: slugSchema.optional(),

    description: categoryDescriptionSchema.optional(),

    image: categoryImageSchema,

    isActive: z.boolean().optional(),

    parentCategory: parentCategorySchema,
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    {
      message: "At least one field is required to update.",
    }
  );

export type UpdateCategoryInput = z.infer<
  typeof updateCategoryValidationSchema
>;
