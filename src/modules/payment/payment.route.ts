
import express from "express";
import { PaymentController } from "./payment.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Buyer/Admin: paginated history of the caller's own payments
router.get(
  "/my-payments",
  authenticate,
  authorize("Buyer", "Admin"),
  PaymentController.listMyPayments
);

// Buyer (own payment) / Admin (any payment) — otherwise 404
router.get(
  "/:id",
  authenticate,
  authorize("Buyer", "Admin"),
  PaymentController.getPaymentById
);

export const PaymentRoutes = router;
