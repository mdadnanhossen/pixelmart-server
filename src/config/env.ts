
import dotenv from "dotenv";

dotenv.config();

interface EnvConfig {
  PORT: number;
  NODE_ENV: string;
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  CLIENT_URL: string;
  /**
   * Public origin of this API used to build absolute file URLs
   * (e.g. product file downloads). Never derived from request Host
   * headers, so a spoofed Host cannot poison stored URLs.
   */
  PUBLIC_API_URL: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;

  /* ---------------- Payment providers (optional) ---------------- */
  /** Stripe TEST secret key (sk_test_…). Live keys are rejected at startup. */
  STRIPE_SECRET_KEY?: string;
  /** Stripe webhook signing secret (whsec_…) for POST /api/v1/webhooks/stripe. */
  STRIPE_WEBHOOK_SECRET?: string;
  /** USD per 1 BDT — DB prices are BDT; Stripe checkout charges USD. */
  USD_PER_BDT?: number;
  /** SSLCommerz store id (sandbox or live, see SSLCOMMERZ_SANDBOX). */
  SSLCOMMERZ_STORE_ID?: string;
  /** SSLCommerz store password. */
  SSLCOMMERZ_STORE_PASSWORD?: string;
  /** true = sandbox environment, false = live (securepay) environment. */
  SSLCOMMERZ_SANDBOX: boolean;
  /** Optional override of the SSLCommerz API base URL (used for local mock testing). */
  SSLCOMMERZ_API_BASE?: string;
}

// Variables the application cannot run without. Checked once at startup
// (this module is imported before the server listens). Only NAMES are
// printed — never the values.
const REQUIRED_ENV_VARS = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "CLIENT_URL",
  "PUBLIC_API_URL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
] as const;

const missing = REQUIRED_ENV_VARS.filter((name) => {
  const value = process.env[name];
  return typeof value !== "string" || value.trim() === "";
});

if (missing.length > 0) {
  // Fail fast with an actionable message instead of crashing later with a
  // cryptic error (e.g. during Mongo connect or Google sign-in).
  console.error(
    `Missing required environment variable(s): ${missing.join(", ")}. ` +
      "Add them to the .env file and restart the server."
  );
  process.exit(1);
}

/** Reads an optional variable; empty/whitespace values count as unset. */
const readOptional = (name: string): string | undefined => {
  const value = process.env[name];
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : undefined;
};

/* ---------------- Payment credential validation ---------------- */
// Providers are enabled only when fully configured. Misconfiguration
// (half a pair, live Stripe keys, missing FX rate) stops the server at
// startup instead of failing at the first checkout.

const paymentConfigErrors: string[] = [];

const stripeSecretKey = readOptional("STRIPE_SECRET_KEY");
const stripeWebhookSecret = readOptional("STRIPE_WEBHOOK_SECRET");

if (Boolean(stripeSecretKey) !== Boolean(stripeWebhookSecret)) {
  paymentConfigErrors.push(
    "STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET must be set together (both or neither)"
  );
}

if (stripeSecretKey && !/^(sk|rk)_test_/.test(stripeSecretKey)) {
  paymentConfigErrors.push(
    "STRIPE_SECRET_KEY must be a TEST key (sk_test_… / rk_test_…) — live keys are rejected; Stripe stays in test mode"
  );
}

const usdPerBdtRaw = readOptional("USD_PER_BDT");
const usdPerBdt = usdPerBdtRaw !== undefined ? Number(usdPerBdtRaw) : undefined;

if (
  stripeSecretKey &&
  stripeWebhookSecret &&
  (usdPerBdt === undefined || !Number.isFinite(usdPerBdt) || usdPerBdt <= 0)
) {
  paymentConfigErrors.push(
    "USD_PER_BDT must be a positive number when Stripe is configured (DB prices are BDT)"
  );
}

const sslcommerzStoreId = readOptional("SSLCOMMERZ_STORE_ID");
const sslcommerzStorePassword = readOptional("SSLCOMMERZ_STORE_PASSWORD");

if (Boolean(sslcommerzStoreId) !== Boolean(sslcommerzStorePassword)) {
  paymentConfigErrors.push(
    "SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD must be set together (both or neither)"
  );
}

const sslcommerzSandboxRaw = readOptional("SSLCOMMERZ_SANDBOX");
if (
  sslcommerzSandboxRaw !== undefined &&
  !["true", "false"].includes(sslcommerzSandboxRaw.toLowerCase())
) {
  paymentConfigErrors.push("SSLCOMMERZ_SANDBOX must be either true or false");
}

if (paymentConfigErrors.length > 0) {
  console.error(
    `Invalid payment configuration: ${paymentConfigErrors.join("; ")}.`
  );
  process.exit(1);
}

// Absolute origin without a trailing slash, so URLs can be built as
// `${env.PUBLIC_API_URL}/uploads/...` without double slashes.
const publicApiUrl = (process.env.PUBLIC_API_URL as string)
  .trim()
  .replace(/\/+$/, "");

const env: EnvConfig = {
  PORT: Number(process.env.PORT) || 5000,
  NODE_ENV: process.env.NODE_ENV || "development",
  DATABASE_URL: process.env.DATABASE_URL as string,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET as string,
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL as string,
  CLIENT_URL: process.env.CLIENT_URL as string,
  PUBLIC_API_URL: publicApiUrl,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID as string,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET as string,

  STRIPE_SECRET_KEY: stripeSecretKey,
  STRIPE_WEBHOOK_SECRET: stripeWebhookSecret,
  USD_PER_BDT: usdPerBdt,
  SSLCOMMERZ_STORE_ID: sslcommerzStoreId,
  SSLCOMMERZ_STORE_PASSWORD: sslcommerzStorePassword,
  SSLCOMMERZ_SANDBOX:
    sslcommerzSandboxRaw === undefined
      ? true
      : sslcommerzSandboxRaw.toLowerCase() === "true",
  SSLCOMMERZ_API_BASE: readOptional("SSLCOMMERZ_API_BASE"),
};

// Provider status only — never key/value material.
const stripeEnabled = Boolean(
  env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.USD_PER_BDT
);
const sslcommerzEnabled = Boolean(
  env.SSLCOMMERZ_STORE_ID && env.SSLCOMMERZ_STORE_PASSWORD
);
console.log(
  `Payment providers — stripe: ${
    stripeEnabled ? "enabled (TEST mode)" : "disabled"
  }, sslcommerz: ${
    sslcommerzEnabled
      ? `enabled (${env.SSLCOMMERZ_SANDBOX ? "sandbox" : "live"})`
      : "disabled"
  }`
);

export default env;
