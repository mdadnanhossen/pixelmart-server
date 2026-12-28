
import express from "express";
import { OrderController } from "./order.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Buyer/Admin: paginated history of the caller's own orders
router.get(
  "/my-orders",
  authenticate,
  authorize("Buyer", "Admin"),
  OrderController.listMyOrders
);

// Buyer (own order) / Admin (any order) — otherwise 404
router.get(
  "/:id",
  authenticate,
  authorize("Buyer", "Admin"),
  OrderController.getOrderById
);

export const OrderRoutes = router;
