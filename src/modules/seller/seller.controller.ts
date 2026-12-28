
import { NextFunction, Response } from "express";
import { SellerService } from "./seller.service.js";
import { AuthenticatedRequest } from "../../middlewares/auth.middleware.js";
import { createSellerValidationSchema, updateSellerProfileValidationSchema } from "./seller.validation.js";
import { ISeller } from "./seller.interface.js";
import { Types } from "mongoose";

const getSellerController = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const sellers = await SellerService.getSellerController();

    res.status(200).json({
      success: true,
      message: "Sellers retrieved successfully",
      data: sellers,
    });
  } catch (error) {
    next(error);
  }
};

const getMySellerProfile = async (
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

    const result = await SellerService.getMySellerProfile(req.user.id);

    res.status(200).json({
      success: true,
      message: "Seller profile retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const updateMySellerProfile = async (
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

    const validationResult = updateSellerProfileValidationSchema.safeParse(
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

    const result = await SellerService.updateMySellerProfile(
      req.user.id,
      validationResult.data
    );

    res.status(200).json({
      success: true,
      message: "Store profile updated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const createSeller = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    const validationResult = createSellerValidationSchema.safeParse(req.body);

    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: validationResult.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    const payload: ISeller = {
      ...validationResult.data,
      userId: new Types.ObjectId(req.user.id),
      name: req.user.name,
      email: req.user.email,
      status: "pending",
    };

    const result = await SellerService.createSeller(payload);

    res.status(201).json({
      success: true,
      message: "Seller application submitted successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const updateSellerStatus = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { status, rejectionReason } = req.body;

    if (status !== "approved" && status !== "rejected") {
      res.status(400).json({
        success: false,
        message: "Status must be approved or rejected.",
      });
      return;
    }

    const sellerId = req.params.id;

    if (typeof sellerId !== "string") {
      res.status(400).json({
        success: false,
        message: "Invalid seller ID.",
      });
      return;
    }

    const result = await SellerService.updateSellerStatus(
      sellerId,
      status,
      rejectionReason
    );

    res.status(200).json({
      success: true,
      message: `Seller application ${status} successfully.`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const SellerController = {
  getSellerController,
  getMySellerProfile,
  updateMySellerProfile,
  createSeller,
  updateSellerStatus,
};
