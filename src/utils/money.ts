/**
 * Money helpers.
 *
 * All persisted amounts are INTEGER minor units (cents / poisha) — never
 * floats — so gateway reconciliation is exact. Database product prices are
 * BDT; Stripe checkout amounts are converted with a configured FX rate.
 */

/** Converts a major-unit amount (e.g. 87.5 BDT) to integer cents. */
export const toCents = (amount: number): number => Math.round(amount * 100);

/** Converts integer cents back to a major-unit number (display only). */
export const centsToAmount = (cents: number): number => cents / 100;

/**
 * Converts an amount expressed in cents from one currency to another using
 * a major-unit FX rate (e.g. USD per BDT). Rounding is half-up so the
 * result stays an integer number of cents.
 *
 * Example: 10000 BDT-cents (100.00 BDT) * 0.0084 = 84 USD-cents ($0.84).
 */
export const convertCents = (cents: number, rate: number): number =>
  Math.round(cents * rate);

/**
 * Parses a gateway decimal string ("103.00") into integer cents without
 * float artifacts (103.00 * 100 = 10300.000000000002 → 10300).
 */
export const parseDecimalToCents = (value: string | number): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid decimal amount: ${String(value)}`);
  }
  return Math.round(parsed * 100);
};

/**
 * Distributes a charged total across line items so the per-line charged
 * amounts sum EXACTLY to the total (largest-remainder allocation).
 *
 * Needed because Stripe line items are per product while the charged total
 * is converted once from BDT — independent rounding could drift by a cent
 * and fail amount reconciliation.
 *
 * Example: lines [3333, 3333, 3334] (BDT-cents), total 84 USD-cents
 *   → [28, 28, 28] (sums to 84).
 */
export const allocateChargedAmounts = (
  lineBaseCents: number[],
  totalChargedCents: number
): number[] => {
  const baseTotal = lineBaseCents.reduce((sum, v) => sum + v, 0);

  if (lineBaseCents.length === 0) return [];
  if (baseTotal <= 0) {
    // Degenerate case: no basis for allocation — put everything on the
    // first line so the invariant (sum === total) still holds.
    const result = lineBaseCents.map(() => 0);
    result[0] = totalChargedCents;
    return result;
  }

  const exact = lineBaseCents.map((v) => (v * totalChargedCents) / baseTotal);
  const allocated = exact.map((v) => Math.floor(v));
  let remainderCents =
    totalChargedCents - allocated.reduce((sum, v) => sum + v, 0);

  // Hand out the leftover cents to the largest fractional remainders.
  const order = exact
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac);

  let cursor = 0;
  while (remainderCents > 0 && order.length > 0) {
    allocated[order[cursor % order.length].index] += 1;
    remainderCents -= 1;
    cursor += 1;
  }

  return allocated;
};
