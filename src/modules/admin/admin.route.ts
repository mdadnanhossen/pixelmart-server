
import express from "express";
import { AdminController } from "./admin.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Admin: Dashboard statistics (users, sellers, products, pending work,
// recent activity). Never returns fabricated revenue.
router.get(
  "/stats",
  authenticate,
  authorize("Admin"),
  AdminController.getDashboardStats
);

export const AdminRoutes = router;
