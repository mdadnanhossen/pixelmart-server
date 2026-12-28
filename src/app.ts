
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
import { parseOrigins } from "./utils/origins.js";

const app: Application = express();

// Trust the FIRST proxy for X-Forwarded-* headers (single reverse proxy /
// load balancer in front of the app, e.g. nginx or a cloud LB).
// This makes req.ip and "secure" cookies correct behind TLS termination.
// NOTE: only safe when exactly one trusted proxy sits in front — if the app
// is ever exposed directly to the internet, remove this line (otherwise a
// client could spoof X-Forwarded-For). Absolute file URLs do not depend on
// this: they are built from env.PUBLIC_API_URL.
app.set("trust proxy", 1);

// Allowed browser origins: comma-separated entries in CLIENT_URL, e.g.
// "https://my-app.vercel.app,http://localhost:3000". Each entry is
// canonicalized to a real Origin (scheme://host[:port] — no trailing
// slash, path, quotes or whitespace) so it always matches the Origin
// header browsers actually send; matching is done on that canonical form.
const allowedOrigins = parseOrigins(env.CLIENT_URL);

if (allowedOrigins.length === 0) {
  // Fail fast: with no usable origin the cors package would silently send
  // NO Access-Control-Allow-Origin header on every response and every
  // browser request would fail at runtime with an opaque CORS error.
  console.error(
    'CLIENT_URL must contain at least one full http(s) origin, e.g. "https://my-app.vercel.app" (comma-separated to allow several).'
  );
  process.exit(1);
}

console.log(`CORS allowed origins: ${allowedOrigins.join(", ")}`);

// CORS is deliberately the FIRST middleware:
//  - it answers every OPTIONS preflight itself with 204 + the CORS
//    headers, short-circuiting BEFORE Better Auth and all API routes
//    mounted below, and
//  - it attaches Access-Control-Allow-Origin / Allow-Credentials to every
//    other response as well.
// `origin` is an explicit allow-list — never "*", which browsers refuse
// to combine with credentials (requirement: no wildcard + credentials) —
// and `credentials: true` lets the browser send the Better Auth session
// cookie cross-origin.
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    // `allowedHeaders` is intentionally omitted: the cors package then
    // reflects the browser's Access-Control-Request-Headers, so every
    // header Better Auth or the API needs is allowed without keeping a
    // second hand-maintained list that could drift out of sync.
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
