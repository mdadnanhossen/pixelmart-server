
import { NextFunction, Response } from "express";

import { AuthenticatedRequest } from "../../middlewares/auth.middleware.js";
import { PaymentService } from "./payment.service.js";
import { listPaymentsQueryValidationSchema } from "./payment.validation.js";

/** GET /api/v1/payments/my-payments — the caller's own payments only. */
const listMyPayments = async (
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

    const validationResult = listPaymentsQueryValidationSchema.safeParse(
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

    const { page, limit } = validationResult.data;
    const result = await PaymentService.listMyPayments(
      req.user.id,
      page,
      limit
    );

    res.status(200).json({
      success: true,
      message: "Payments retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/payments/:id — owner or Admin, otherwise 404. */
const getPaymentById = async (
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

    const payment = await PaymentService.getPaymentForUser(
      String(req.params.id),
      req.user.id,
      req.user.role ?? undefined
    );

    if (!payment) {
      res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Payment retrieved successfully.",
      data: payment,
    });
  } catch (error) {
    next(error);
  }
};

export const PaymentController = {
  listMyPayments,
  getPaymentById,
};
