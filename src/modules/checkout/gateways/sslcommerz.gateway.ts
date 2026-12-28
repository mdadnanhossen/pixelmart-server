
import {
  isSslCommerzConfigured,
  sslCommerzApiBase,
  sslCommerzCallbackUrls,
  sslCommerzCredentials,
} from "../../../config/sslcommerz.js";
import {
  GatewayCheckoutInput,
  GatewayCheckoutResult,
  PaymentGateway,
} from "./payment-gateway.js";

/**
 * SSLCommerz gateway (Bangladesh, settles in BDT).
 *
 * Implements the official v4 "Transaction Initiation" API:
 *   POST <base>/gwprocess/v4/api.php   (application/x-www-form-urlencoded)
 * Response: { status: "SUCCESS", sessionkey, GatewayPageURL, ... }
 * Docs: https://developer.sslcommerz.com/docs#initiation
 *
 * Only the session/redirect is created here. Money is verified later
 * through the IPN -> official Order Validation API flow, never from the
 * browser redirect.
 */

const REQUEST_TIMEOUT_MS = 20000;

/** Trims and strips control characters that would break the form encoding. */
const clean = (value: string, max: number): string =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max);

export const sslcommerzGateway: PaymentGateway = {
  provider: "sslcommerz",

  isConfigured: isSslCommerzConfigured,

  async initCheckout(
    input: GatewayCheckoutInput
  ): Promise<GatewayCheckoutResult> {
    if (!input.gatewayTranId) {
      throw new Error("SSLCommerz requires a unique tran_id.");
    }

    const { storeId, storePassword } = sslCommerzCredentials();
    const callbacks = sslCommerzCallbackUrls();

    const productName =
      input.items.map((item) => item.title).join(", ") || "Digital products";

    const params = new URLSearchParams({
      /* credentials + amount (official required params) */
      store_id: storeId,
      store_passwd: storePassword,
      total_amount: (input.amountCents / 100).toFixed(2),
      currency: input.currency, // BDT
      tran_id: input.gatewayTranId,

      /* callbacks */
      success_url: callbacks.success,
      fail_url: callbacks.fail,
      cancel_url: callbacks.cancel,
      ipn_url: callbacks.ipn,

      /* shipping — digital goods are delivered electronically */
      shipping_method: "NO",
      num_of_item: String(input.items.length),
      weight_of_items: "0",

      /* product information (product_profile: non-physical-goods) */
      product_name: clean(productName, 250),
      product_category: "digital-goods",
      product_profile: "non-physical-goods",
      product_amount: (input.baseAmountCents / 100).toFixed(2),
      discount_amount: "0.00",

      /* customer — Better Auth users have no address/phone on file */
      cus_name: clean(input.buyer.name, 50) || "PixelMart customer",
      cus_email: clean(input.buyer.email, 50),
      cus_add1: "N/A",
      cus_city: "Dhaka",
      cus_postcode: "1000",
      cus_country: "Bangladesh",
      cus_phone: "N/A",

      /* round-trip references returned in the IPN */
      value_a: input.paymentId,
      value_b: input.buyer.id,
    });

    const response = await fetch(
      `${sslCommerzApiBase()}/gwprocess/v4/api.php`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: params,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      throw new Error(`SSLCommerz initiation failed (HTTP ${response.status}).`);
    }

    let data: Record<string, unknown>;
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      throw new Error("SSLCommerz initiation returned a non-JSON response.");
    }

    if (data.status !== "SUCCESS" || typeof data.GatewayPageURL !== "string") {
      // failedreason comes from the gateway and never contains credentials.
      const reason =
        typeof data.failedreason === "string" && data.failedreason
          ? data.failedreason
          : String(data.status ?? "unknown error");
      throw new Error(`SSLCommerz initiation failed: ${reason}`);
    }

    return {
      redirectUrl: data.GatewayPageURL,
      gatewayReferenceId: input.gatewayTranId,
    };
  },
};
