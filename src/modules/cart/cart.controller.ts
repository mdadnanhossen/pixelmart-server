
import { NextFunction, Response } from "express";
import { Types } from "mongoose";
import { CartService } from "./cart.service.js";
import { AuthenticatedRequest } from "../../middlewares/auth.middleware.js";
import {
  addToCartValidationSchema,
  updateCartValidationSchema,
} from "./cart.validation.js";

// Get the current user's cart
const getCart = async (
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

    const result = await CartService.getCart(req.user.id);

    res.status(200).json({
      success: true,
      message: "Cart retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Add a product to the cart
const addToCart = async (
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

    const validationResult = addToCartValidationSchema.safeParse(req.body);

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

    const result = await CartService.addToCart(
      req.user.id,
      validationResult.data.productId
    );

    res.status(201).json({
      success: true,
      message: "Product added to cart.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Update (re-validate / refresh) a cart item
const updateCartItem = async (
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

    const productId = req.params.productId;

    if (typeof productId !== "string" || !Types.ObjectId.isValid(productId)) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const validationResult = updateCartValidationSchema.safeParse(
      req.body ?? {}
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

    const result = await CartService.updateCartItem(req.user.id, productId);

    res.status(200).json({
      success: true,
      message: "Cart item updated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Remove one item from the cart
const removeFromCart = async (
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

    const productId = req.params.productId;

    if (typeof productId !== "string" || !Types.ObjectId.isValid(productId)) {
      res.status(400).json({
        success: false,
        message: "Invalid product ID.",
      });
      return;
    }

    const result = await CartService.removeFromCart(req.user.id, productId);

    res.status(200).json({
      success: true,
      message: "Product removed from cart.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// Clear the entire cart
const clearCart = async (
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

    const result = await CartService.clearCart(req.user.id);

    res.status(200).json({
      success: true,
      message: "Cart cleared successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const CartController = {
  getCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
};
