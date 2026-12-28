import { test, describe, after } from "node:test";
import assert from "node:assert/strict";

// Pure helpers — safe to import statically (no env dependency).
import { normalizeOrigin, parseOrigins } from "../dist/utils/origins.js";

/*
 * CORS + Better Auth trusted-origins regression tests.
 *
 * Runs against the production build (dist/) — the same code the server
 * serves. CLIENT_URL is overridden BEFORE the app module loads: dotenv
 * never overrides variables that already exist in process.env, so this
 * value wins over .env. The value deliberately contains a comma+space
 * and a trailing slash so canonicalization is proven end-to-end.
 *
 * This reproduces the production incident: the deployed frontend origin
 * (https://pixelmart-client-flame-three.vercel.app) must receive an exact
 * Access-Control-Allow-Origin header with credentials, preflights must be
 * answered before Better Auth / API routes, and unknown origins must get
 * no CORS headers at all (never a wildcard).
 */
const PROD_ORIGIN = "https://pixelmart-client-flame-three.vercel.app";
const DEV_ORIGIN = "http://localhost:3000";
const EVIL_ORIGIN = "https://evil.example.com";

process.env.CLIENT_URL = `${DEV_ORIGIN}, ${PROD_ORIGIN}/`;

const { default: app } = await import("../dist/app.js");

// The test process must open its own DB connections: products go through
// Mongoose (config/db.ts) and Better Auth through the raw MongoClient
// (config/mongodb.ts). Both are closed again in the after() hook so the
// test process can exit cleanly.
const { default: connectDB } = await import("../dist/config/db.js");
const { client, connectMongoDB } = await import("../dist/config/mongodb.js");
const mongoose = (await import("mongoose")).default;

const server = app.listen(0);
await new Promise((resolve, reject) => {
  server.once("listening", resolve);
  server.once("error", reject);
});
const port = server.address().port;

await connectDB();
await connectMongoDB();

after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await Promise.allSettled([mongoose.disconnect(), client.close()]);
});

/** Every ACAO value ever emitted, checked for "*" at the end. */
const seenAcao = [];

const req = async (method, path, { origin, headers = {}, body } = {}) => {
  const finalHeaders = { ...headers };
  if (origin !== undefined) finalHeaders.Origin = origin;

  const res = await fetch(`http://localhost:${port}${path}`, {
    method,
    headers: finalHeaders,
    body,
    redirect: "manual",
  });
  const text = await res.text();
  const acao = res.headers.get("access-control-allow-origin");
  if (acao !== null) seenAcao.push(acao);

  return { status: res.status, headers: res.headers, text, acao };
};

const preflight = (
  path,
  { origin, method = "GET", requestHeaders = "content-type" } = {}
) =>
  req("OPTIONS", path, {
    origin,
    headers: {
      "Access-Control-Request-Method": method,
      "Access-Control-Request-Headers": requestHeaders,
    },
  });

/* ==================================================================== */
describe("normalizeOrigin (unit)", () => {
  test("strips trailing slash, path and query", () => {
    assert.equal(
      normalizeOrigin("https://pixelmart-client-flame-three.vercel.app/"),
      "https://pixelmart-client-flame-three.vercel.app"
    );
    assert.equal(
      normalizeOrigin("https://a.vercel.app/dashboard?x=1"),
      "https://a.vercel.app"
    );
  });

  test("strips surrounding quotes and whitespace", () => {
    assert.equal(
      normalizeOrigin('  "https://a.vercel.app"  '),
      "https://a.vercel.app"
    );
    assert.equal(normalizeOrigin("https://a.vercel.app\n"), "https://a.vercel.app");
  });

  test("lower-cases scheme/host and drops default ports", () => {
    assert.equal(normalizeOrigin("HTTPS://A.vercel.app"), "https://a.vercel.app");
    assert.equal(normalizeOrigin("https://a.vercel.app:443"), "https://a.vercel.app");
    assert.equal(normalizeOrigin("http://localhost:3000"), "http://localhost:3000");
  });

  test("rejects values that can never match an Origin header", () => {
    assert.equal(normalizeOrigin(""), undefined);
    assert.equal(normalizeOrigin('""'), undefined);
    assert.equal(normalizeOrigin("localhost:3000"), undefined); // no scheme
    assert.equal(normalizeOrigin("pixelmart.com"), undefined); // no scheme
    assert.equal(normalizeOrigin("ftp://a.vercel.app"), undefined); // not http(s)
    assert.equal(normalizeOrigin("javascript:alert(1)"), undefined);
  });
});

/* ==================================================================== */
describe("parseOrigins (unit)", () => {
  test("normalizes, de-duplicates and drops invalid entries", () => {
    assert.deepEqual(
      parseOrigins(
        "https://a.vercel.app, https://b.vercel.app/, ,not-a-url, HTTPS://A.vercel.app"
      ),
      ["https://a.vercel.app", "https://b.vercel.app"]
    );
  });

  test("accepts multiple comma-separated values and de-dupes across them", () => {
    assert.deepEqual(
      parseOrigins("https://a.vercel.app", "https://a.vercel.app, http://localhost:3000"),
      ["https://a.vercel.app", "http://localhost:3000"]
    );
  });

  test("returns an empty list when nothing is valid", () => {
    assert.deepEqual(parseOrigins("", " , "), []);
  });

  test("keeps localhost development origins intact", () => {
    assert.deepEqual(
      parseOrigins("http://localhost:3000, https://pixelmart-client-flame-three.vercel.app/"),
      ["http://localhost:3000", "https://pixelmart-client-flame-three.vercel.app"]
    );
  });
});

/* ==================================================================== */
describe("CORS middleware (integration)", () => {
  test("preflight for GET /api/auth/get-session returns 204 with exact ACAO + credentials", async () => {
    const res = await preflight("/api/auth/get-session", { origin: PROD_ORIGIN });

    assert.equal(res.status, 204);
    assert.equal(res.acao, PROD_ORIGIN);
    assert.equal(res.headers.get("access-control-allow-credentials"), "true");
    assert.match(res.headers.get("access-control-allow-headers") ?? "", /content-type/i);
    assert.match(res.headers.get("access-control-allow-methods") ?? "", /\bGET\b/);
    assert.match(res.headers.get("vary") ?? "", /origin/i);
    assert.notEqual(res.acao, "*");
  });

  test("preflight for POST /api/auth/sign-in/email allows POST", async () => {
    const res = await preflight("/api/auth/sign-in/email", {
      origin: PROD_ORIGIN,
      method: "POST",
    });

    assert.equal(res.status, 204);
    assert.equal(res.acao, PROD_ORIGIN);
    assert.match(res.headers.get("access-control-allow-methods") ?? "", /\bPOST\b/);
  });

  test("preflight is answered by cors BEFORE the 404 handler (unknown path)", async () => {
    const res = await preflight("/api/v1/definitely-not-a-route", {
      origin: PROD_ORIGIN,
    });

    // A JSON 404 would mean the request slipped past the cors middleware.
    assert.equal(res.status, 204);
    assert.equal(res.acao, PROD_ORIGIN);
  });

  test("preflight for an existing API route carries CORS headers", async () => {
    const res = await preflight("/api/v1/products", { origin: PROD_ORIGIN });
    assert.equal(res.status, 204);
    assert.equal(res.acao, PROD_ORIGIN);
  });

  test("preflight from an unknown origin gets NO Access-Control-Allow-Origin", async () => {
    const res = await preflight("/api/auth/get-session", { origin: EVIL_ORIGIN });

    assert.equal(res.status, 204); // cors still answers the preflight…
    assert.equal(res.acao, null); // …but grants nothing
  });

  test("GET /api/auth/get-session from the production origin gets exact ACAO", async () => {
    const res = await req("GET", "/api/auth/get-session", { origin: PROD_ORIGIN });

    assert.equal(res.status, 200);
    assert.equal(res.acao, PROD_ORIGIN);
    assert.equal(res.headers.get("access-control-allow-credentials"), "true");
    assert.match(res.headers.get("vary") ?? "", /origin/i);
  });

  test("GET /api/v1/products from the production origin still works", async () => {
    const res = await req("GET", "/api/v1/products?limit=1", { origin: PROD_ORIGIN });

    assert.equal(res.status, 200);
    assert.equal(res.acao, PROD_ORIGIN);
    assert.match(res.text, /"success":true/);
  });

  test("localhost development origin is still allowed (req: preserve dev origins)", async () => {
    const res = await req("GET", "/", { origin: DEV_ORIGIN });

    assert.equal(res.status, 200);
    assert.equal(res.acao, DEV_ORIGIN);
    assert.equal(res.headers.get("access-control-allow-credentials"), "true");
  });

  test("unknown origin gets NO Access-Control-Allow-Origin (never a wildcard)", async () => {
    const res = await req("GET", "/", { origin: EVIL_ORIGIN });

    assert.equal(res.status, 200);
    assert.equal(res.acao, null);
    assert.equal(res.headers.get("access-control-allow-credentials"), "true");
  });

  test("request without an Origin header is unaffected", async () => {
    const res = await req("GET", "/");

    assert.equal(res.status, 200);
    assert.equal(res.acao, null);
    assert.match(res.text, /"success":true/);
  });

  test("no response ever emitted Access-Control-Allow-Origin: *", () => {
    assert.ok(seenAcao.length > 0, "expected ACAO headers to have been observed");
    for (const value of seenAcao) {
      assert.notEqual(value, "*", "wildcard origin must never be used with credentials");
    }
  });
});

/* ==================================================================== */
describe("Better Auth trustedOrigins (integration)", () => {
  // Valid sign-in payload: input validation must pass so Better Auth
  // actually reaches its origin check (an empty body yields 400 first).
  const signInBody = () => ({
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "cors-test-nonexistent@example.com",
      password: "Test1234!",
    }),
  });

  test("sign-in from the production origin is accepted (no INVALID_ORIGIN)", async () => {
    const res = await req("POST", "/api/auth/sign-in/email", {
      origin: PROD_ORIGIN,
      ...signInBody(),
    });

    let body = null;
    try {
      body = JSON.parse(res.text);
    } catch {
      /* non-JSON body is fine for this assertion */
    }

    assert.notEqual(res.acao, null, "response must carry CORS headers");
    assert.ok(
      !(res.status === 403 && body?.code === "INVALID_ORIGIN"),
      `expected the origin to be trusted, got ${res.status} ${res.text}`
    );
  });

  test("sign-in from an unknown origin is still rejected with 403 INVALID_ORIGIN", async () => {
    const res = await req("POST", "/api/auth/sign-in/email", {
      origin: EVIL_ORIGIN,
      ...signInBody(),
    });

    assert.equal(res.status, 403);
    assert.equal(res.acao, null);
    assert.equal(JSON.parse(res.text).code, "INVALID_ORIGIN");
  });

  test("sign-in from the localhost dev origin is accepted", async () => {
    const res = await req("POST", "/api/auth/sign-in/email", {
      origin: DEV_ORIGIN,
      ...signInBody(),
    });

    let body = null;
    try {
      body = JSON.parse(res.text);
    } catch {
      /* ignore */
    }

    assert.notEqual(res.acao, null);
    assert.ok(
      !(res.status === 403 && body?.code === "INVALID_ORIGIN"),
      `expected the dev origin to be trusted, got ${res.status} ${res.text}`
    );
  });
});
