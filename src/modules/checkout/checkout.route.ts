
import express from "express";
import { CheckoutController } from "./checkout.controller.js";
import {
  authenticate,
  authorize,
} from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Buyer: start a checkout session (pending Payment + gateway redirect URL)
router.post(
  "/session",
  authenticate,
  authorize("Buyer"),
  CheckoutController.createCheckoutSession
);

export const CheckoutRoutes = router;
