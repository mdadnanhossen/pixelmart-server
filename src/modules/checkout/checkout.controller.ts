
import { NextFunction, Response } from "express";

import { AuthenticatedRequest } from "../../middlewares/auth.middleware.js";
import { CheckoutService } from "./checkout.service.js";
import { createCheckoutSessionValidationSchema } from "./checkout.validation.js";

/**
 * POST /api/v1/checkout/session
 *
 * Buyer only. The body carries ONLY the provider choice — every price,
 * total and product decision is made server-side from the cart/database,
 * so client-side price tampering is rejected by the strict schema and
 * re-derived amounts can never be influenced by the request.
 */
const createCheckoutSession = async (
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

    const validationResult = createCheckoutSessionValidationSchema.safeParse(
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

    const result = await CheckoutService.createCheckoutSession(
      {
        id: req.user.id,
        name: req.user.name ?? "",
        email: req.user.email,
      },
      validationResult.data.provider
    );

    res.status(201).json({
      success: true,
      message: "Checkout session created.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const CheckoutController = {
  createCheckoutSession,
};
