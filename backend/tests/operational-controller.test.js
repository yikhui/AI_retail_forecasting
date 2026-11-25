const test = require("node:test");
const assert = require("node:assert/strict");
let calls = [],
  compare = false,
  failWrite = false;
const forecast = {
  source: "operational",
  model: "random_forest",
  selected_model: "random_forest",
  model_version: "op-test",
  suggested_reorder: 1.25,
  predictions: [{ date: "2026-11-12", predicted_demand: 3.25 }],
};
const client = {
  async query(sql, args) {
    calls.push({ sql, args });
    if (failWrite && sql.includes("INSERT INTO forecast_results"))
      throw new Error("Simulated unavailable database");
    return { rows: [], rowCount: 1 };
  },
  release() {
    calls.push({ sql: "RELEASE" });
  },
};
const axios = async () => ({ status: 200, data: {} });
axios.post = async (url, body, options) => {
  calls.push({ url, body, options });
  return {
    data: compare ? { comparisons: [forecast] } : structuredClone(forecast),
  };
};
require.cache[require.resolve("axios")] = { exports: axios };
require.cache[require.resolve("../config/db")] = {
  exports: { connect: async () => client },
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
const request = () => ({
  body: { product_id: 10, horizon_days: 7 },
  headers: { authorization: "Bearer session" },
});
test("operational forecast preserves version and batch metadata without changing stock or deleting history", async () => {
  calls = [];
  const res = response();
  await controller.operationalPredict(request(), res);
  assert.equal(res.code, 200);
  assert.ok(res.body.data.forecast_run_id);
  const write = calls.find((c) =>
    c.sql?.includes("INSERT INTO forecast_results"),
  );
  assert.deepEqual(write.args.slice(0, 6), [
    10,
    "2026-11-12",
    3.25,
    null,
    null,
    1.25,
  ]);
  assert.equal(write.args[7], "random_forest");
  assert.equal(write.args[8], "op-test");
  assert.equal(calls[0].options.headers.Authorization, "Bearer session");
  assert.ok(
    !calls.some((c) =>
      /DELETE|UPDATE inventory|INSERT INTO sales_history/.test(c.sql || ""),
    ),
  );
});
test("comparison previews do not replace the saved forecast; save failures roll back", async () => {
  calls = [];
  compare = true;
  const res = response();
  await controller.operationalPredict(request(), res);
  compare = false;
  assert.equal(res.code, 200);
  assert.equal(calls.length, 1);
  calls = [];
  failWrite = true;
  const failed = response();
  await controller.operationalPredict(request(), failed);
  failWrite = false;
  assert.equal(failed.code, 503);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!calls.some((c) => c.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});
test("operational routes enforce authenticated access and Admin-only training/activation", async () => {
  require.cache[require.resolve("../middleware/authMiddleware")] = {
    exports: {
      verifyToken(req, res, next) {
        if (!req.headers.authorization) return res.sendStatus(401);
        req.user = { role: req.headers.authorization };
        next();
      },
      authorizeRole(...roles) {
        return (req, res, next) =>
          roles.includes(req.user.role) ? next() : res.sendStatus(403);
      },
    },
  };
  const app = require("express")();
  app.use(require("express").json());
  app.use("/api/forecast", require("../routes/forecastRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/forecast`;
  try {
    assert.equal((await fetch(`${base}/operational/models`)).status, 401);
    for (const path of [
      "/metrics",
      "/models/metrics",
      "/models/compare",
      "/models/dataset",
      "/models/series",
      "/models/jobs/test",
    ]) {
      assert.equal(
        (
          await fetch(base + path, {
            headers: { Authorization: "Store Manager" },
          })
        ).status,
        403,
      );
    }
    assert.equal(
      (
        await fetch(base + "/models/replenishment/compare", {
          method: "POST",
          headers: { Authorization: "Store Manager" },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(base + "/operational/models", {
          headers: { Authorization: "Store Manager" },
        })
      ).status,
      200,
    );
    calls = [];
    assert.equal(
      (
        await fetch(base + "/operational/predict", {
          method: "POST",
          headers: {
            Authorization: "Store Manager",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ product_id: 10, horizon_days: 7 }),
        })
      ).status,
      200,
    );
    for (const action of ["train", "activate"]) {
      assert.equal(
        (
          await fetch(`${base}/operational/${action}`, {
            method: "POST",
            headers: { Authorization: "Store Manager" },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(`${base}/operational/${action}`, {
            method: "POST",
            headers: { Authorization: "Admin" },
          })
        ).status,
        200,
      );
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
