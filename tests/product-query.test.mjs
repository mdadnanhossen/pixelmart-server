import { test, describe } from "node:test";
import assert from "node:assert/strict";

// Tests run against the production build (dist/) — same code the server serves.
import {
  productQueryValidationSchema,
  adminProductQueryValidationSchema,
  stripTrackingParams,
  TRACKING_QUERY_PARAMS,
} from "../dist/modules/product/product.validation.js";

const TRACKING_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
];

const allTracking = () =>
  Object.fromEntries(TRACKING_KEYS.map((k, i) => [k, `value-${i}`]));

/* ==================================================================== */
describe("productQueryValidationSchema — tracking parameters", () => {
  test("all five utm_* parameters are stripped and validation succeeds", () => {
    const result = productQueryValidationSchema.safeParse(allTracking());
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
    for (const key of TRACKING_KEYS) {
      assert.equal(key in result.data, false, `${key} must not survive parsing`);
    }
  });

  test("TRACKING_QUERY_PARAMS exports exactly the five utm parameters", () => {
    assert.deepEqual([...TRACKING_QUERY_PARAMS].sort(), [...TRACKING_KEYS].sort());
  });

  test("tracking parameters are stripped case-insensitively", () => {
    const result = productQueryValidationSchema.safeParse({
      UTM_SOURCE: "a",
      Utm_Medium: "b",
      utm_Campaign: "c",
    });
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
    // only the schema defaults remain — no utm key of any casing survives
    assert.deepEqual(result.data, { sort: "newest", page: 1, limit: 10 });
  });

  test("repeated (array-valued) tracking parameters are stripped too", () => {
    const result = productQueryValidationSchema.safeParse({
      utm_source: ["a", "b"],
      utm_term: "",
      page: "3",
    });
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
    assert.equal(result.data.page, 3);
    assert.equal("utm_source" in result.data, false);
    assert.equal("utm_term" in result.data, false);
  });

  test("functional parameters keep working alongside tracking parameters", () => {
    const categoryId = "6b2d74d93da5f8cc3d02d86e";
    const result = productQueryValidationSchema.safeParse({
      search: "  ui kit  ",
      categoryId,
      minPrice: "10",
      maxPrice: "100.5",
      sort: "price-low",
      page: "2",
      limit: "12",
      ...allTracking(),
    });
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
    assert.deepEqual(result.data, {
      search: "ui kit",
      categoryId,
      minPrice: 10,
      maxPrice: 100.5,
      sort: "price-low",
      page: 2,
      limit: 12,
    });
  });

  test("defaults apply when only tracking parameters are present", () => {
    const result = productQueryValidationSchema.safeParse(allTracking());
    assert.equal(result.success, true);
    assert.deepEqual(result.data, { sort: "newest", page: 1, limit: 10 });
  });

  test("the original query object is never mutated", () => {
    const query = { utm_source: "campaign", page: "3" };
    productQueryValidationSchema.safeParse(query);
    assert.deepEqual(query, { utm_source: "campaign", page: "3" });
  });

  test("non-object input still produces zod's normal type error", () => {
    const result = productQueryValidationSchema.safeParse(undefined);
    assert.equal(result.success, false);
    assert.match(result.error.issues[0].message, /expected object/);
  });
});

/* ==================================================================== */
describe("productQueryValidationSchema — existing queries preserved", () => {
  test("typical existing query parses unchanged", () => {
    const result = productQueryValidationSchema.safeParse({
      search: "dashboard",
      sort: "price-high",
      page: "2",
      limit: "12",
    });
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
    assert.deepEqual(result.data, {
      search: "dashboard",
      sort: "price-high",
      page: 2,
      limit: 12,
    });
  });

  test("price-range query parses unchanged", () => {
    const result = productQueryValidationSchema.safeParse({
      minPrice: "10",
      maxPrice: "50",
    });
    assert.equal(result.success, true);
    assert.equal(result.data.minPrice, 10);
    assert.equal(result.data.maxPrice, 50);
  });

  test("empty query still yields defaults", () => {
    const result = productQueryValidationSchema.safeParse({});
    assert.equal(result.success, true);
    assert.deepEqual(result.data, { sort: "newest", page: 1, limit: 10 });
  });

  test("unknown NON-tracking keys are still rejected (strict preserved)", () => {
    const result = productQueryValidationSchema.safeParse({
      foo: "bar",
      utm_source: "x",
    });
    assert.equal(result.success, false);
    assert.match(result.error.issues[0].message, /Unrecognized key/);
    assert.match(result.error.issues[0].message, /foo/);
  });

  test("invalid functional values are still rejected", () => {
    const cases = [
      { page: "0" },
      { page: "abc" },
      { limit: "999" },
      { minPrice: "-1" },
      { categoryId: "not-an-id" },
      { sort: "cheapest" },
    ];
    for (const query of cases) {
      const result = productQueryValidationSchema.safeParse(query);
      assert.equal(
        result.success,
        false,
        `expected rejection for ${JSON.stringify(query)}`
      );
    }
  });

  test("minPrice > maxPrice refinement is still enforced", () => {
    const result = productQueryValidationSchema.safeParse({
      minPrice: "100",
      maxPrice: "10",
    });
    assert.equal(result.success, false);
    assert.equal(
      result.error.issues[0].message,
      "Minimum price cannot exceed maximum price."
    );
  });
});

/* ==================================================================== */
describe("adminProductQueryValidationSchema — tracking + existing queries", () => {
  test("tracking parameters are stripped alongside admin filters", () => {
    const result = adminProductQueryValidationSchema.safeParse({
      status: "pending",
      search: "kit",
      page: "2",
      limit: "20",
      ...allTracking(),
    });
    assert.equal(result.success, true, JSON.stringify(result.error?.issues));
    assert.deepEqual(result.data, {
      status: "pending",
      search: "kit",
      page: 2,
      limit: 20,
    });
  });

  test("typical admin query without tracking still parses", () => {
    const result = adminProductQueryValidationSchema.safeParse({
      status: "approved",
      limit: "12",
    });
    assert.equal(result.success, true);
    assert.deepEqual(result.data, {
      status: "approved",
      page: 1,
      limit: 12,
    });
  });

  test("unknown non-tracking keys are still rejected", () => {
    const result = adminProductQueryValidationSchema.safeParse({
      status: "approved",
      sort: "newest",
    });
    assert.equal(result.success, false);
    assert.match(result.error.issues[0].message, /Unrecognized key/);
  });

  test("invalid status is still rejected", () => {
    const result = adminProductQueryValidationSchema.safeParse({
      status: "deleted",
    });
    assert.equal(result.success, false);
  });
});

/* ==================================================================== */
describe("stripTrackingParams helper", () => {
  test("returns a copy without the five utm keys", () => {
    const input = { utm_source: "a", page: "1" };
    const output = stripTrackingParams(input);
    assert.deepEqual(output, { page: "1" });
    assert.notEqual(output, input);
  });

  test("passes non-object values through untouched", () => {
    assert.equal(stripTrackingParams(undefined), undefined);
    assert.equal(stripTrackingParams(null), null);
    assert.equal(stripTrackingParams("x"), "x");
    assert.deepEqual(stripTrackingParams(["utm_source"]), ["utm_source"]);
  });

  test("leaves unrelated keys alone", () => {
    const output = stripTrackingParams({
      search: "a",
      utmId: "keep", // not a tracked parameter
      utm_source: "drop",
    });
    assert.deepEqual(output, { search: "a", utmId: "keep" });
  });
});
