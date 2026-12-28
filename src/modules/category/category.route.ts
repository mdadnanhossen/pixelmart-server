
import express from "express";
import { CategoryController } from "./category.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Public: Get active categories (used by sellers and public pages)
router.get("/", CategoryController.getActiveCategories);

// Admin: Get all categories (active + inactive) with product counts
router.get(
  "/admin/all",
  authenticate,
  authorize("Admin"),
  CategoryController.getAllCategoriesForAdmin
);

// Admin: Create category
router.post(
  "/",
  authenticate,
  authorize("Admin"),
  CategoryController.createCategory
);

// Admin: Update / activate / deactivate category
router.patch(
  "/:id",
  authenticate,
  authorize("Admin"),
  CategoryController.updateCategory
);

// Admin: Delete category
router.delete(
  "/:id",
  authenticate,
  authorize("Admin"),
  CategoryController.deleteCategory
);

export const CategoryRoutes = router;
