
import { Types } from "mongoose";
import Category from "./category.models.js";
import Product from "../product/product.models.js";
import { ICategory } from "./category.interface.js";

type ServiceError = Error & { statusCode: number };

const createServiceError = (
  message: string,
  statusCode: number
): ServiceError => {
  const error = new Error(message) as ServiceError;
  error.statusCode = statusCode;
  return error;
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const slugify = (value: string): string =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

interface UpdateCategoryPayload {
  name?: string;
  slug?: string;
  description?: string;
  image?: string;
  isActive?: boolean;
  parentCategory?: Types.ObjectId | null;
}

const createCategory = async (
  payload: Omit<ICategory, "slug" | "isActive"> & { slug?: string }
) => {
  const slug = payload.slug ? slugify(payload.slug) : slugify(payload.name);

  if (!slug) {
    throw createServiceError(
      "Category name must contain English letters or numbers.",
      400
    );
  }

  const existingCategory = await Category.findOne({
    $or: [
      {
        name: {
          $regex: `^${escapeRegex(payload.name.trim())}$`,
          $options: "i",
        },
      },
      { slug },
    ],
  });

  if (existingCategory) {
    const duplicateName =
      existingCategory.name.toLowerCase() === payload.name.trim().toLowerCase();

    throw createServiceError(
      duplicateName
        ? "Category with this name already exists."
        : "Category with this slug already exists.",
      409
    );
  }

  if (payload.parentCategory) {
    const parent = await Category.findOne({
      _id: payload.parentCategory,
      isActive: true,
    });

    if (!parent) {
      throw createServiceError(
        "Parent category not found or inactive.",
        404
      );
    }
  }

  return await Category.create({
    ...payload,
    slug,
    isActive: true,
  });
};

// Admin: every category (active and inactive) with its product count
const getAllCategoriesForAdmin = async () => {
  const [categories, productCounts] = await Promise.all([
    Category.find()
      .select("-__v")
      .sort({ name: 1 })
      .lean(),

    Product.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $group: { _id: "$categoryId", count: { $sum: 1 } } },
    ]),
  ]);

  const countByCategory = new Map(
    productCounts.map((entry) => [String(entry._id), entry.count])
  );

  return categories.map((category) => ({
    ...category,
    productCount: countByCategory.get(String(category._id)) ?? 0,
  }));
};

// Admin: update a category (also used to activate / deactivate it)
const updateCategory = async (
  categoryId: string,
  payload: UpdateCategoryPayload
) => {
  if (!Types.ObjectId.isValid(categoryId)) {
    throw createServiceError("Invalid category ID.", 400);
  }

  const category = await Category.findById(categoryId);

  if (!category) {
    throw createServiceError("Category not found.", 404);
  }

  const { name, slug, parentCategory, ...rest } = payload;
  const updateData: Record<string, unknown> = { ...rest };

  if (name !== undefined) {
    updateData.name = name;
  }

  if (slug !== undefined) {
    const normalizedSlug = slugify(slug);

    if (!normalizedSlug) {
      throw createServiceError(
        "Slug must contain English letters or numbers.",
        400
      );
    }

    updateData.slug = normalizedSlug;
  }

  if (parentCategory !== undefined) {
    if (parentCategory === null) {
      updateData.parentCategory = null;
    } else {
      if (String(parentCategory) === categoryId) {
        throw createServiceError(
          "A category cannot be its own parent.",
          400
        );
      }

      const parent = await Category.findOne({
        _id: parentCategory,
        isActive: true,
      });

      if (!parent) {
        throw createServiceError(
          "Parent category not found or inactive.",
          404
        );
      }

      updateData.parentCategory = parentCategory;
    }
  }

  // Prevent duplicate names / slugs (excluding the category itself).
  const finalName = name ?? category.name;
  const finalSlug = (updateData.slug as string | undefined) ?? category.slug;

  const existingCategory = await Category.findOne({
    _id: { $ne: category._id },
    $or: [
      {
        name: {
          $regex: `^${escapeRegex(finalName.trim())}$`,
          $options: "i",
        },
      },
      { slug: finalSlug },
    ],
  });

  if (existingCategory) {
    const duplicateName =
      existingCategory.name.toLowerCase() === finalName.trim().toLowerCase();

    throw createServiceError(
      duplicateName
        ? "Category with this name already exists."
        : "Category with this slug already exists.",
      409
    );
  }

  return await Category.findByIdAndUpdate(
    categoryId,
    { $set: updateData },
    { new: true, runValidators: true }
  ).select("-__v");
};

// Admin: delete a category (only when nothing references it)
const deleteCategory = async (categoryId: string) => {
  if (!Types.ObjectId.isValid(categoryId)) {
    throw createServiceError("Invalid category ID.", 400);
  }

  const category = await Category.findById(categoryId);

  if (!category) {
    throw createServiceError("Category not found.", 404);
  }

  const [productCount, subCategoryCount] = await Promise.all([
    Product.countDocuments({ categoryId: category._id }),
    Category.countDocuments({ parentCategory: category._id }),
  ]);

  if (productCount > 0) {
    throw createServiceError(
      `Cannot delete "${category.name}" because ${productCount} product${
        productCount === 1 ? " is" : "s are"
      } linked to it. Reassign or remove them first.`,
      409
    );
  }

  if (subCategoryCount > 0) {
    throw createServiceError(
      `Cannot delete "${category.name}" because it has ${subCategoryCount} subcategor${
        subCategoryCount === 1 ? "y" : "ies"
      }.`,
      409
    );
  }

  await Category.findByIdAndDelete(categoryId);

  return { _id: category._id, name: category.name };
};

const getActiveCategories = async () => {
  return await Category.find({ isActive: true })
    .select("-__v")
    .sort({ name: 1 });
};

export const CategoryService = {
  createCategory,
  getAllCategoriesForAdmin,
  updateCategory,
  deleteCategory,
  getActiveCategories,
};
