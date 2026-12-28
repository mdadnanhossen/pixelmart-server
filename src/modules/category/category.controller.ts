
import { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";
import { CategoryService } from "./category.service.js";
import {
  createCategoryValidationSchema,
  updateCategoryValidationSchema,
} from "./category.validation.js";

const createCategory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validationResult = createCategoryValidationSchema.safeParse(
      req.body
    );

    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validationResult.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const { parentCategory, ...rest } = validationResult.data;

    const payload = {
      ...rest,
      parentCategory: parentCategory
        ? new Types.ObjectId(parentCategory)
        : null,
    };

    const result = await CategoryService.createCategory(payload);

    res.status(201).json({
      success: true,
      message: "Category created successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Admin: get every category (active and inactive) with product counts
const getAllCategoriesForAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await CategoryService.getAllCategoriesForAdmin();

    res.status(200).json({
      success: true,
      message: "Categories retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Admin: update a category (including activate / deactivate)
const updateCategory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
      return;
    }

    const validationResult = updateCategoryValidationSchema.safeParse(
      req.body
    );

    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: validationResult.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const { parentCategory, ...rest } = validationResult.data;

    const payload = {
      ...rest,
      ...(parentCategory !== undefined
        ? {
            parentCategory: parentCategory
              ? new Types.ObjectId(parentCategory)
              : null,
          }
        : {}),
    };

    const result = await CategoryService.updateCategory(id, payload);

    res.status(200).json({
      success: true,
      message: "Category updated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Admin: delete a category
const deleteCategory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
      return;
    }

    const result = await CategoryService.deleteCategory(id);

    res.status(200).json({
      success: true,
      message: "Category deleted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getActiveCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await CategoryService.getActiveCategories();

    res.status(200).json({
      success: true,
      message: "Categories retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const CategoryController = {
  createCategory,
  getAllCategoriesForAdmin,
  updateCategory,
  deleteCategory,
  getActiveCategories,
};
