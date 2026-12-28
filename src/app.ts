
import express, { Application, Request, Response } from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toNodeHandler } from "better-auth/node";

import { auth } from "./config/auth.js";
import env from "./config/env.js";
import router from "./routes/index.js";
import { UploadRoutes } from "./modules/upload/upload.route.js";
import { StripeWebhookRoutes } from "./modules/webhook/webhook.route.js";
import globalErrorHandler from "./middlewares/globalErrorHandler.js";

const app: Application = express();

// Trust the FIRST proxy for X-Forwarded-* headers (single reverse proxy /
// load balancer in front of the app, e.g. nginx or a cloud LB).
// This makes req.ip and "secure" cookies correct behind TLS termination.
// NOTE: only safe when exactly one trusted proxy sits in front — if the app
// is ever exposed directly to the internet, remove this line (otherwise a
// client could spoof X-Forwarded-For). Absolute file URLs do not depend on
// this: they are built from env.PUBLIC_API_URL.
app.set("trust proxy", 1);

// Allowed browser origins (comma-separated in CLIENT_URL)
const allowedOrigins = env.CLIENT_URL.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

// Better Auth must come before body parsers
app.all("/api/auth/{*any}", toNodeHandler(auth));

// Product file upload accepts large JSON bodies (base64 file data), so it
// mounts BEFORE the global 100kb JSON parser with its own size limit.
app.use("/api/v1/uploads", express.json({ limit: "160mb" }), UploadRoutes);

// Stripe webhook verification needs the exact raw bytes Stripe signed, so
// it mounts BEFORE the global JSON parser (with its own body handling).
app.use(
  "/api/v1/webhooks/stripe",
  express.raw({ type: "*/*" }),
  StripeWebhookRoutes
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/v1", router);

// Serve stored product files: /uploads/product-files/<id>.<ext>
const uploadsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../uploads"
);
app.use(
  "/uploads",
  express.static(uploadsDir, {
    dotfiles: "deny",
    index: false,
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
    },
  })
);

app.get("/", (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "PixelMart API is running",
  });
});

// Consistent JSON 404 for every unmatched route (mounted after ALL routes,
// including the static /uploads handler, and before the error handler).
// Missing upload files now return JSON too, instead of Express' default
// HTML 404 page.
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.path}`,
  });
});

app.use(globalErrorHandler);

export default app;
