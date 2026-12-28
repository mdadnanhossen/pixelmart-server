
/**
 * Canonical browser-origin helpers shared by the CORS middleware (app.ts)
 * and Better Auth's `trustedOrigins` (config/auth.ts), so both layers
 * always agree on exactly which origins are allowed.
 *
 * A browser's `Origin` header is always `scheme://host[:port]` with a
 * lower-cased host, no path and no trailing slash. Configuration values
 * (CLIENT_URL, BETTER_AUTH_URL) are frequently pasted with a trailing
 * slash, a path, surrounding quotes or extra whitespace — none of which
 * can ever appear in a real Origin header, so a raw string comparison
 * would silently fail and the browser would report:
 * "No Access-Control-Allow-Origin header is present".
 *
 * Every configured entry is therefore canonicalized to `URL.origin` form
 * before it is compared.
 */

/**
 * Canonicalizes ONE configured value to a real Origin
 * (`scheme://host[:port]`, host lower-cased, no path/slash/quotes).
 *
 * Returns `undefined` when the entry cannot produce a valid http(s)
 * origin (empty, quote-only, missing scheme, non-http protocol) so the
 * caller can drop it and — for the CORS list — fail fast at startup
 * instead of silently allowing nobody.
 */
export const normalizeOrigin = (value: string): string | undefined => {
  const cleaned = value
    .trim()
    .replace(/^["']+|["']+$/g, "") // strip surrounding quotes
    .trim();

  if (cleaned === "") return undefined;

  try {
    const url = new URL(cleaned);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    // URL.origin drops any path/query, lower-cases the scheme/host and
    // removes default ports — exactly what browsers send in Origin.
    return url.origin;
  } catch {
    // Not a parseable absolute URL (e.g. "localhost:3000" without a
    // scheme) — it could never match an Origin header, so drop it.
    return undefined;
  }
};

/**
 * Builds the de-duplicated allow-list from one or more comma-separated
 * configuration values (e.g. `CLIENT_URL, BETTER_AUTH_URL`).
 * Order of first appearance is preserved; invalid entries are skipped.
 */
export const parseOrigins = (...values: string[]): string[] => {
  const seen = new Set<string>();
  const origins: string[] = [];

  for (const value of values) {
    for (const entry of value.split(",")) {
      const origin = normalizeOrigin(entry);
      if (origin !== undefined && !seen.has(origin)) {
        seen.add(origin);
        origins.push(origin);
      }
    }
  }

  return origins;
};
