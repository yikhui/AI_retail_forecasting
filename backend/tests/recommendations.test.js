const test = require("node:test");
const assert = require("node:assert/strict");
const calls = [];
const forecast = {
  current_stock: 20,
  total_predicted_demand: 20.5,
  recommended_reorder: 0.5,
  suggested_reorder: 0.5,
  predictions: [
    { date: "2026-10-18", predicted_demand: 20.5, ci_lower: 10, ci_upper: 30 },
  ],
};
require.cache[require.resolve("axios")] = {
  exports: {
    async post(url, body, options) {
      calls.push({ url, body, options });
      return { data: forecast };
    },
  },
};
require.cache[require.resolve("../config/db")] = {
  exports: {
    async connect() {
      return {
        async query(sql, args) {
          calls.push({ sql, args });
        },
        release() {},
      };
    },
  },
};
const { predictForecast } = require("../controllers/forecastController");
const response = () => ({
  code: 200,
  status(code) {
    this.code = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("recommendation preserves decimal quantities in API and persistence", async () => {
  calls.length = 0;
  const res = response();
  await predictForecast(
    {
      body: { product_id: 1, horizon_days: 1 },
      headers: { authorization: "Bearer session" },
    },
    res,
  );
  assert.equal(res.code, 200);
  assert.equal(res.body.data.recommended_reorder, 0.5);
  assert.equal(calls[0].options.headers.Authorization, "Bearer session");
  assert.deepEqual(
    calls
      .find((call) => call.sql?.includes("INSERT INTO forecast_results"))
      .args.slice(0, 6),
    [1, "2026-10-18", 20.5, 10, 30, 0.5],
  );
  assert.ok(
    !calls.some((call) => call.sql?.includes("DELETE FROM forecast_results")),
  );
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
});

test("invalid product and horizon are rejected before generating or saving", async () => {
  for (const body of [
    { product_id: "1abc" },
    { product_id: 0 },
    { product_id: 1, horizon_days: 0 },
    { product_id: 1, horizon_days: 91 },
    { product_id: 1, horizon_days: 1.5 },
  ]) {
    calls.length = 0;
    const res = response();
    await predictForecast({ body, headers: {} }, res);
    assert.equal(res.code, 400);
    assert.equal(calls.length, 0);
  }
});
