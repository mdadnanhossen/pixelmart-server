
import { z } from "zod";

// Allowed image formats for product thumbnails
const IMAGE_EXTENSIONS = [
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "avif",
];

// Allowed digital file formats for the downloadable product file
// (exported so the upload endpoint enforces the exact same whitelist)
export const FILE_EXTENSIONS = [
  "zip",
  "rar",
  "7z",
  "tar",
  "gz",
  "pdf",
  "psd",
  "ai",
  "eps",
  "sketch",
  "fig",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "epub",
  "txt",
  "mp3",
  "mp4",
  "wav",
];

const isHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

// Returns the lowercase file extension of the URL path (query/hash ignored)
const getUrlExtension = (value: string): string => {
  try {
    const pathname = new URL(value).pathname;
    const lastSegment = pathname.split("/").filter(Boolean).pop() ?? "";
    if (!lastSegment.includes(".")) return "";
    return (lastSegment.split(".").pop() ?? "").toLowerCase();
  } catch {
    return "";
  }
};

const thumbnailSchema = z
  .string()
  .trim()
  .refine(isHttpUrl, "Please provide a valid thumbnail URL (http/https).")
  .refine(
    (value) => {
      const extension = getUrlExtension(value);
      // Extension-less image URLs (Unsplash, Cloudinary, ImgBB, direct
      // hosting, ...) are valid — only reject when a path extension is
      // present and it is clearly not a supported image format.
      return extension === "" || IMAGE_EXTENSIONS.includes(extension);
    },
    "Thumbnail must be an image link (.png, .jpg, .jpeg, .webp, .gif, .avif) or an extension-less image URL."
  );

const productFileUrlSchema = z
  .string()
  .trim()
  .refine(isHttpUrl, "Invalid product file URL (http/https).")
  .refine(
    (value) => FILE_EXTENSIONS.includes(getUrlExtension(value)),
    "Unsupported product file format. Supported: zip, rar, 7z, pdf, psd, ai, doc, docx, epub, mp3, mp4 and similar."
  );

const tagsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, "Tags cannot be empty.")
      .max(30, "Each tag cannot exceed 30 characters.")
  )
  .min(1, "At least one tag is required.")
  .max(10, "You can add at most 10 tags.");

const featuresSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, "Features cannot be empty.")
      .max(200, "Each feature cannot exceed 200 characters.")
  )
  .min(1, "At least one feature is required.")
  .max(15, "You can add at most 15 features.");

// Create Product Validation
export const createProductValidationSchema = z
  .object({
    categoryId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, "Invalid category ID."),

    title: z
      .string()
      .trim()
      .min(3, "Product title must be at least 3 characters.")
      .max(120, "Product title cannot exceed 120 characters."),

    description: z
      .string()
      .trim()
      .min(20, "Description must be at least 20 characters.")
      .max(3000, "Description cannot exceed 3000 characters."),

    price: z
      .number()
      .finite()
      .min(0.01, "Price must be greater than 0."),

    discountPrice: z
      .number()
      .finite()
      .min(0.01, "Discount price must be greater than 0.")
      .optional(),

    thumbnail: thumbnailSchema,

    previewImages: z
      .array(z.string().url("Invalid preview image URL."))
      .optional(),

    productFile: z.object({
      url: productFileUrlSchema,
      publicId: z.string().trim().min(1, "File public ID is required."),
    }),

    tags: tagsSchema,

    features: featuresSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.discountPrice !== undefined &&
      data.discountPrice >= data.price
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["discountPrice"],
        message:
          "Discount price must be less than the regular price.",
      });
    }
  });

// Product Query Validation
//
// Marketing/tracking parameters that must never fail query validation.
// They carry no functional meaning (they only tag shared/campaign links),
// so they are stripped BEFORE parsing — while `.strict()` keeps rejecting
// every other unknown key and all functional parameters keep their exact
// validation rules. Matching is case-insensitive (UTM_SOURCE == utm_source)
// and applies to repeated/array values as well.
export const TRACKING_QUERY_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

const trackingParamSet = new Set<string>(TRACKING_QUERY_PARAMS);

/**
 * Returns a SHALLOW COPY of the query object without the tracking
 * parameters. The original object (e.g. Express req.query) is never
 * mutated; non-object input passes through untouched so zod can report
 * its normal type error.
 */
export const stripTrackingParams = (data: unknown): unknown => {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return data;
  }

  const cleaned: Record<string, unknown> = {
    ...(data as Record<string, unknown>),
  };

  for (const key of Object.keys(cleaned)) {
    if (trackingParamSet.has(key.toLowerCase())) {
      delete cleaned[key];
    }
  }

  return cleaned;
};

export const productQueryValidationSchema = z.preprocess(
  stripTrackingParams,
  z
    .object({
      search: z.string().trim().optional(),

      categoryId: z
        .string()
        .regex(/^[0-9a-fA-F]{24}$/, "Invalid category ID.")
        .optional(),

      minPrice: z.coerce.number().finite().min(0).optional(),

      maxPrice: z.coerce.number().finite().min(0).optional(),

      sort: z
        .enum(["newest", "price-low", "price-high"])
        .default("newest"),

      page: z.coerce.number().int().min(1).default(1),

      limit: z.coerce.number().int().min(1).max(50).default(10),
    })
    .strict()
    .refine(
      (data) =>
        data.minPrice === undefined ||
        data.maxPrice === undefined ||
        data.minPrice <= data.maxPrice,
      {
        message: "Minimum price cannot exceed maximum price.",
        path: ["minPrice"],
      }
    )
);

export type CreateProductInput = z.infer<
  typeof createProductValidationSchema
>;

export type ProductQueryInput = z.infer<
  typeof productQueryValidationSchema
>;

const productStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
  "archived",
]);

// Admin: Product list query validation (status filter + pagination + search)
// Same tracking-parameter tolerance as the public query schema above.
export const adminProductQueryValidationSchema = z.preprocess(
  stripTrackingParams,
  z
    .object({
      status: productStatusSchema.optional(),

      search: z.string().trim().max(120, "Search term cannot exceed 120 characters.").optional(),

      page: z.coerce.number().int().min(1).default(1),

      limit: z.coerce.number().int().min(1).max(50).default(12),
    })
    .strict()
);

export type AdminProductQueryInput = z.infer<
  typeof adminProductQueryValidationSchema
>;

// Admin: Approve / reject / archive / restore a product
export const updateProductStatusValidationSchema = z
  .object({
    status: productStatusSchema,

    rejectionReason: z
      .string()
      .trim()
      .min(
        10,
        "Rejection reason must be at least 10 characters."
      )
      .max(500, "Rejection reason cannot exceed 500 characters.")
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === "rejected" && !data.rejectionReason) {
      ctx.addIssue({
        code: "custom",
        path: ["rejectionReason"],
        message: "A rejection reason is required when rejecting a product.",
      });
    }
  });

export type UpdateProductStatusInput = z.infer<
  typeof updateProductStatusValidationSchema
>;

// Update Product Validation
export const updateProductValidationSchema = z
  .object({
    categoryId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, "Invalid category ID.")
      .optional(),

    title: z
      .string()
      .trim()
      .min(3, "Product title must be at least 3 characters.")
      .max(120, "Product title cannot exceed 120 characters.")
      .optional(),

    description: z
      .string()
      .trim()
      .min(20, "Description must be at least 20 characters.")
      .max(3000, "Description cannot exceed 3000 characters.")
      .optional(),

    price: z
      .number()
      .finite()
      .min(0.01, "Price must be greater than 0.")
      .optional(),

    discountPrice: z
      .number()
      .finite()
      .min(0.01, "Discount price must be greater than 0.")
      .optional(),

    thumbnail: thumbnailSchema.optional(),

    previewImages: z
      .array(z.string().url())
      .optional(),

    productFile: z
      .object({
        url: productFileUrlSchema,
        publicId: z.string().trim().min(1),
      })
      .optional(),

    tags: tagsSchema.optional(),

    features: featuresSchema.optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    {
      message: "At least one field is required to update.",
    }
  )
  .superRefine((data, ctx) => {
    if (
      data.price !== undefined &&
      data.discountPrice !== undefined &&
      data.discountPrice >= data.price
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["discountPrice"],
        message:
          "Discount price must be less than the regular price.",
      });
    }
  });

export type UpdateProductInput = z.infer<
  typeof updateProductValidationSchema
>;
