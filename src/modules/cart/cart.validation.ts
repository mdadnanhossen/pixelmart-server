
import { z } from "zod";

// Add to cart validation — only a product ID is accepted; prices are never
// trusted from the client (they are always read from the product document).
export const addToCartValidationSchema = z
  .object({
    productId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, "Invalid product ID."),
  })
  .strict();

export type AddToCartInput = z.infer<typeof addToCartValidationSchema>;

// Update cart item validation — the cart row has no client-writable fields
// (only addedAt is refreshed server-side), so the body must be an empty
// object. Anything else is rejected.
export const updateCartValidationSchema = z.object({}).strict();

export type UpdateCartInput = z.infer<typeof updateCartValidationSchema>;
