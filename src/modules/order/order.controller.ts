
import { NextFunction, Response } from "express";

import { AuthenticatedRequest } from "../../middlewares/auth.middleware.js";
import { OrderService } from "./order.service.js";
import { listOrdersQueryValidationSchema } from "./order.validation.js";

/** GET /api/v1/orders/my-orders — the caller's own orders only. */
const listMyOrders = async (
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

    const validationResult = listOrdersQueryValidationSchema.safeParse(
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
    const result = await OrderService.listMyOrders(req.user.id, page, limit);

    res.status(200).json({
      success: true,
      message: "Orders retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/** GET /api/v1/orders/:id — owner or Admin, otherwise 404. */
const getOrderById = async (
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

    const order = await OrderService.getOrderForUser(
      String(req.params.id),
      req.user.id,
      req.user.role ?? undefined
    );

    if (!order) {
      res.status(404).json({
        success: false,
        message: "Order not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Order retrieved successfully.",
      data: order,
    });
  } catch (error) {
    next(error);
  }
};

export const OrderController = {
  listMyOrders,
  getOrderById,
};
