
import express from "express";
import { SellerController } from "./seller.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

router.post(
  "/",
  authenticate,
  authorize("Buyer"),
  SellerController.createSeller
);

// Seller নিজের profile দেখবে
router.get(
  "/me",
  authenticate,
  authorize("Seller"),
  SellerController.getMySellerProfile
);

// Seller নিজের store profile আপডেট করবে
router.patch(
  "/me",
  authenticate,
  authorize("Seller"),
  SellerController.updateMySellerProfile
);

// Admin seller applications দেখবে
router.get(
  "/",
  authenticate,
  authorize("Admin"),
  SellerController.getSellerController
);

router.patch(
  "/:id/status",
  authenticate,
  authorize("Admin"),
  SellerController.updateSellerStatus
);

export const SellerRoutes = router;
