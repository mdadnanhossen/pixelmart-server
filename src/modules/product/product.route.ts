
import express from "express";
import { ProductController } from "./product.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Public: Get Approved Products
router.get("/", ProductController.getApprovedProducts);

// Seller: Create Product
router.post(
  "/",
  authenticate,
  authorize("Seller"),
  ProductController.createProduct
);

// Seller: Update Their Own Product
router.patch(
  "/my-products/:id",
  authenticate,
  authorize("Seller"),
  ProductController.updateMyProduct
);

// Seller: Archive Their Own Product
router.patch(
  "/my-products/:id/archive",
  authenticate,
  authorize("Seller"),
  ProductController.archiveMyProduct
);

// Seller: Get Their Own Products
router.get(
  "/my-products",
  authenticate,
  authorize("Seller"),
  ProductController.getMyProducts
);

// Admin: Get All Products
router.get(
  "/admin/all",
  authenticate,
  authorize("Admin"),
  ProductController.getAllProductsForAdmin
);

// Admin: Approve or Reject Product
router.patch(
  "/admin/:id/status",
  authenticate,
  authorize("Admin"),
  ProductController.updateProductStatus
);

// Admin: Get a Single Product (any status) for review
router.get(
  "/admin/:id",
  authenticate,
  authorize("Admin"),
  ProductController.getProductForAdmin
);

// Public: Get a Single Approved Product (must be registered last
// so it does not shadow /my-products or /admin/all)
router.get("/:id", ProductController.getProductById);

export const ProductRoutes = router;
