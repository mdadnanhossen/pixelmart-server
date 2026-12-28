
import { NextFunction, Response } from "express";
import { Types } from "mongoose";
import { ProductService } from "./product.service.js";
import { AuthenticatedRequest } from "../../middlewares/auth.middleware.js";
import {
  adminProductQueryValidationSchema,
  createProductValidationSchema,
  productQueryValidationSchema,
  updateProductStatusValidationSchema,
  updateProductValidationSchema,
} from "./product.validation.js";

// Create Product
const createProduct = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const validationResult = createProductValidationSchema.safeParse(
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

    if (!Types.ObjectId.isValid(req.user.id)) {
      res.status(400).json({
        success: false,
        message: "Invalid seller ID.",
      });
      return;
    }

    const payload = {
      ...validationResult.data,
      sellerId: new Types.ObjectId(req.user.id),
      categoryId: new Types.ObjectId(
        validationResult.data.categoryId
      ),
      slug: "",
      status: "pending" as const,
    };

    const result = await ProductService.createProduct(payload);

    res.status(201).json({
      success: true,
      message: "Product submitted successfully. Waiting for admin approval.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Get Approved Products
const getApprovedProducts = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validationResult = productQueryValidationSchema.safeParse(
      req.query
    );

    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid query parameters.",
        errors: validationResult.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const result = await ProductService.getApprovedProducts(
      validationResult.data
    );

    res.status(200).json({
      success: true,
      message: "Products retrieved successfully.",
      data: result.products,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
};

// Get a Single Approved Product (public)
const getProductById = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const product = await ProductService.getProductById(id);

    res.status(200).json({
      success: true,
      message: "Product retrieved successfully.",
      data: product,
    });
  } catch (error) {
    next(error);
  }
};


 
// Get All Products for Admin
const getAllProductsForAdmin = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const validationResult = adminProductQueryValidationSchema.safeParse(
      req.query
    );

    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid query parameters.",
        errors: validationResult.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const result = await ProductService.getAllProductsForAdmin(
      validationResult.data
    );

    res.status(200).json({
      success: true,
      message: "All products retrieved successfully.",
      data: result.products,
      pagination: result.pagination,
      statusCounts: result.statusCounts,
    });
  } catch (error) {
    next(error);
  }
};

// Get a Single Product for Admin
const getProductForAdmin = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const product = await ProductService.getProductForAdmin(id);

    res.status(200).json({
      success: true,
      message: "Product retrieved successfully.",
      data: product,
    });
  } catch (error) {
    next(error);
  }
};

// Get Seller's Own Products
const getMyProducts = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const result = await ProductService.getMyProducts(
      req.user.id
    );

    res.status(200).json({
      success: true,
      message: "Your products retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};


// Update Seller's Own Product
const updateMyProduct = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const id = req.params.id;

    if (typeof id !== "string") {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const validationResult =
      updateProductValidationSchema.safeParse(req.body);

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

    const { categoryId, ...rest } = validationResult.data;

    const payload = {
      ...rest,
      ...(categoryId
        ? { categoryId: new Types.ObjectId(categoryId) }
        : {}),
    };

    const result = await ProductService.updateMyProduct(
      req.user.id,
      id,
      payload
    );

    res.status(200).json({
      success: true,
      message: "Product updated successfully. Waiting for admin approval.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};


// Archive Seller's Own Product
const archiveMyProduct = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    const id = req.params.id;

    if (typeof id !== "string") {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const result = await ProductService.archiveMyProduct(
      req.user.id,
      id
    );

    res.status(200).json({
      success: true,
      message: "Product archived successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};


// Update Product Status by Admin
const updateProductStatus = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const id = req.params.id;

    if (typeof id !== "string" || !Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const validationResult = updateProductStatusValidationSchema.safeParse(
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

    const { status, rejectionReason } = validationResult.data;

    const result = await ProductService.updateProductStatus(
      id,
      status,
      rejectionReason
    );

    const statusMessages: Record<string, string> = {
      approved: "Product approved successfully.",
      rejected: "Product rejected successfully.",
      archived: "Product archived successfully.",
      pending: "Product moved back to review successfully.",
    };

    res.status(200).json({
      success: true,
      message: statusMessages[status] ?? `Product ${status} successfully.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const ProductController = {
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

