
import { z } from "zod";

/** GET /api/v1/payments/my-payments query (pagination). */
export const listPaymentsQueryValidationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
