
import express from "express";
import { CartController } from "./cart.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Buyer: Get current user's cart
router.get("/", authenticate, authorize("Buyer"), CartController.getCart);

// Buyer: Add a product to cart
router.post("/", authenticate, authorize("Buyer"), CartController.addToCart);

// Buyer: Update (re-validate / refresh) a cart item
router.patch(
  "/:productId",
  authenticate,
  authorize("Buyer"),
  CartController.updateCartItem
);

// Buyer: Remove one item
router.delete(
  "/:productId",
  authenticate,
  authorize("Buyer"),
  CartController.removeFromCart
);

// Buyer: Clear entire cart
router.delete("/", authenticate, authorize("Buyer"), CartController.clearCart);

export const CartRoutes = router;
