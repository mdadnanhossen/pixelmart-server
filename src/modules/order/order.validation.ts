
import { z } from "zod";

/** GET /api/v1/orders/my-orders query (pagination). */
export const listOrdersQueryValidationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
