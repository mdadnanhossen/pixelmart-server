
import { z } from "zod";

/**
 * POST /api/v1/checkout/session body.
 *
 * STRICT: only the provider is accepted. Prices, totals and product ids
 * are never read from the client — everything is recomputed from the
 * cart/database server-side, so unknown fields are rejected outright.
 */
export const createCheckoutSessionValidationSchema = z
  .object({
    provider: z.enum(["stripe", "sslcommerz"]),
  })
  .strict();

export type CreateCheckoutSessionInput = z.infer<
  typeof createCheckoutSessionValidationSchema
>;
