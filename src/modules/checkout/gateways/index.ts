
import type { PaymentProvider } from "../../payment/payment.interface.js";
import type { PaymentGateway } from "./payment-gateway.js";
import { stripeGateway } from "./stripe.gateway.js";
import { sslcommerzGateway } from "./sslcommerz.gateway.js";

/** Gateway registry — checkout never branches on provider logic itself. */
const gateways: Record<PaymentProvider, PaymentGateway> = {
  stripe: stripeGateway,
  sslcommerz: sslcommerzGateway,
};

export const getGateway = (provider: PaymentProvider): PaymentGateway => {
  const gateway = gateways[provider];
  if (!gateway) {
    throw new Error(`Unknown payment provider: ${provider}`);
  }
  return gateway;
};

export type {
  PaymentGateway,
  GatewayCheckoutInput,
  GatewayCheckoutResult,
} from "./payment-gateway.js";
