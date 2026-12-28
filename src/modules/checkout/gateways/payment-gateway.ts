
import type { PaymentProvider } from "../../payment/payment.interface.js";

/**
 * Provider-independent checkout initialisation contract.
 *
 * Both gateways implement this interface so checkout/order business logic
 * is written once and never duplicated per provider. Gateways only return
 * a redirect URL and their reference — they never touch orders or carts.
 */

export interface GatewayCheckoutInput {
  /** Our Payment id (also passed to the gateway as metadata/value_a). */
  paymentId: string;
  buyer: { id: string; name: string; email: string };
  items: Array<{
    title: string;
    productId: string;
    /** Per-line amount in the CHARGED currency (sums to amountCents). */
    chargedLineCents: number;
  }>;
  /** Total to charge (integer cents, charged currency). */
  amountCents: number;
  /** Charged currency: "BDT" (SSLCommerz) or "USD" (Stripe). */
  currency: string;
  /** Platform pricing snapshot (integer BDT poisha). */
  baseAmountCents: number;
  /** SSLCommerz: our unique tran_id (`PM-<paymentId>`). */
  gatewayTranId?: string;
}

export interface GatewayCheckoutResult {
  /** Where the buyer must be redirected to complete payment. */
  redirectUrl: string;
  /**
   * Gateway reference stored on the Payment and used later to reconcile
   * webhook/IPN callbacks: Stripe → session id (cs_…),
   * SSLCommerz → our tran_id.
   */
  gatewayReferenceId: string;
}

export interface PaymentGateway {
  provider: PaymentProvider;
  /** False when credentials are missing — checkout returns 503. */
  isConfigured(): boolean;
  initCheckout(input: GatewayCheckoutInput): Promise<GatewayCheckoutResult>;
}
