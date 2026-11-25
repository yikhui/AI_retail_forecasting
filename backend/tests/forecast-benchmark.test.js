const test = require("node:test");
const assert = require("node:assert/strict");
const calls = [];
let fail = false;
const axios = async (options) => {
  calls.push(options);
  if (fail)
    throw {
      response: { status: 422, data: { detail: "Invalid benchmark request" } },
    };
  return {
    status: 200,
    data: { comparisons: [{ model: "prophet", mae: 12.34 }] },
  };
};
axios.post = async (url, body, options) => {
  calls.push({ url, body, ...options });
  if (fail)
    throw {
      response: { status: 400, data: { detail: "Unknown product/store" } },
    };
  return {
    status: url.endsWith("/train") ? 202 : 200,
    data: url.endsWith("/train")
      ? { job_id: "job", status: "queued" }
      : { source: "benchmark", product_id: "P0001", selected_model: "prophet" },
  };
};
require.cache[require.resolve("axios")] = { exports: axios };
require.cache[require.resolve("../config/db")] = {
  exports: {
    async connect() {
      throw new Error("Benchmark touched operational database");
    },
  },
};
const controller = require("../controllers/forecastController");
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
const headers = { authorization: "Bearer test-session" };

test("benchmark predictions forward model/store/horizon without writing operational forecasts", async () => {
  calls.length = 0;
  const body = {
    source: "benchmark",
    run_id: "trained-run",
    product_id: "P0001",
    store_id: "S001",
    model: "prophet",
    horizon: 7,
    replenishment: {
      current_stock: 20,
      lead_time_days: 7,
      review_period_days: 0,
    },
  };
  const res = response();
  await controller.predictForecast({ body, headers }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(calls[0].body, body);
  assert.equal(calls[0].headers.Authorization, headers.authorization);
  assert.equal(res.body.data.selected_model, "prophet");
});

test("dataset history forwards store, product and trained run without database access", async () => {
  calls.length = 0;
  const res = response();
  const query = {
    product_id: "P0001",
    store_id: "S001",
    run_id: "trained-run",
  };
  await controller.benchmarkProxy("/models/series")(
    { method: "GET", query, headers },
    res,
  );
  assert.deepEqual(calls[0].params, query);
  assert.ok(calls[0].url.endsWith("/models/series"));
  assert.equal(calls[0].headers.Authorization, headers.authorization);
});
test("benchmark training returns accepted job and forwards selected models", async () => {
  calls.length = 0;
  const body = { source: "benchmark", models: ["random_forest"] };
  const res = response();
  await controller.trainModel({ body, headers }, res);
  assert.equal(res.code, 202);
  assert.deepEqual(calls[0].body, body);
  assert.equal(res.body.data.status, "queued");
});
test("legacy training forwards no benchmark request", async () => {
  calls.length = 0;
  await controller.trainModel({ body: {}, headers }, response());
  assert.equal(calls[0].body, null);
});
test("metrics/compare proxy preserves filters, measured results and session", async () => {
  calls.length = 0;
  const res = response();
  const query = { product_id: "P0001", store_id: "S001", horizon: "30" };
  await controller.benchmarkProxy("/models/compare")(
    { method: "GET", query, headers },
    res,
  );
  assert.deepEqual(calls[0].params, query);
  assert.equal(calls[0].headers.Authorization, headers.authorization);
  assert.equal(res.body.comparisons[0].mae, 12.34);
});
test("upstream input errors preserve recoverable status and reason", async () => {
  fail = true;
  try {
    const res = response();
    await controller.predictForecast(
      { body: { source: "benchmark" }, headers },
      res,
    );
    assert.equal(res.code, 400);
    assert.equal(res.body.detail, "Unknown product/store");
    const comparison = response();
    await controller.benchmarkProxy("/models/compare")(
      { method: "GET", query: {}, headers },
      comparison,
    );
    assert.equal(comparison.code, 422);
  } finally {
    fail = false;
  }
});
