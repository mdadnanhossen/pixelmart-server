
import env from "./env.js";

/**
 * SSLCommerz configuration (Bangladesh gateway, settles in BDT).
 *
 * Sandbox and live environments have separate base URLs and separate store
 * credentials — selected via SSLCOMMERZ_SANDBOX (default: sandbox).
 * Credentials live only in the backend .env and are sent exclusively to
 * SSLCommerz servers (init + official validation API).
 *
 * API reference: https://developer.sslcommerz.com/docs (v4)
 *   Initiation : POST <base>/gwprocess/v4/api.php
 *   Validation : GET  <base>/validator/api/validationserverAPI.php
 */

const SANDBOX_BASE = "https://sandbox.sslcommerz.com";
const LIVE_BASE = "https://securepay.sslcommerz.com";

/** True when SSLCommerz can be used (store id + password present). */
export const isSslCommerzConfigured = (): boolean =>
  Boolean(env.SSLCOMMERZ_STORE_ID && env.SSLCOMMERZ_STORE_PASSWORD);

/**
 * API base for the selected environment. SSLCOMMERZ_API_BASE overrides it
 * (used by local mock testing); otherwise sandbox/live URL per config.
 */
export const sslCommerzApiBase = (): string => {
  const override = env.SSLCOMMERZ_API_BASE;
  if (override) return override.replace(/\/+$/, "");
  return env.SSLCOMMERZ_SANDBOX ? SANDBOX_BASE : LIVE_BASE;
};

/** Store credentials — never logged, only forwarded to SSLCommerz. */
export const sslCommerzCredentials = (): {
  storeId: string;
  storePassword: string;
} => {
  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw new Error("SSLCommerz is not configured.");
  }
  return {
    storeId: env.SSLCOMMERZ_STORE_ID,
    storePassword: env.SSLCOMMERZ_STORE_PASSWORD,
  };
};

/**
 * Callback URLs sent to SSLCommerz at transaction initiation.
 * The browser redirects (success/fail/cancel) and the server-to-server IPN
 * all land on this API; fulfilment happens ONLY after the IPN verifies the
 * transaction through the official validation API.
 */
export const sslCommerzCallbackUrls = (): {
  success: string;
  fail: string;
  cancel: string;
  ipn: string;
} => {
  const base = `${env.PUBLIC_API_URL}/api/v1/webhooks/sslcommerz`;
  return {
    success: `${base}/success`,
    fail: `${base}/fail`,
    cancel: `${base}/cancel`,
    ipn: `${base}/ipn`,
  };
};
