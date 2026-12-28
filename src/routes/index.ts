
import { Router } from "express";
import { SellerRoutes } from "../modules/seller/seller.route.js";
import { ProductRoutes } from "../modules/product/product.route.js";
import { CategoryRoutes } from "../modules/category/category.route.js";
import { AdminRoutes } from "../modules/admin/admin.route.js";
import { CartRoutes } from "../modules/cart/cart.route.js";
import { CheckoutRoutes } from "../modules/checkout/checkout.route.js";
import { PaymentRoutes } from "../modules/payment/payment.route.js";
import { OrderRoutes } from "../modules/order/order.route.js";
import { SslcommerzWebhookRoutes } from "../modules/webhook/webhook.route.js";

const router = Router();

const moduleRoutes = [
  {
    path: "/sellers",
    route: SellerRoutes,
  },
  {
    path: "/products",
    route: ProductRoutes,
  },
  {
    path: "/categories",
    route: CategoryRoutes,
  },
  {
    path: "/admin",
    route: AdminRoutes,
  },
  {
    path: "/cart",
    route: CartRoutes,
  },
  {
    path: "/checkout",
    route: CheckoutRoutes,
  },
  {
    path: "/payments",
    route: PaymentRoutes,
  },
  {
    path: "/orders",
    route: OrderRoutes,
  },
  {
    // SSLCommerz IPN + browser success/fail/cancel callbacks
    path: "/webhooks/sslcommerz",
    route: SslcommerzWebhookRoutes,
  },
];

moduleRoutes.forEach((route) => {
  router.use(route.path, route.route);
});

export default router;
