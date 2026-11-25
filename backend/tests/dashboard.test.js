const test = require("node:test");
const assert = require("node:assert/strict");
let calls, tracking, fail;
const summary = {
  total_products: 150,
  current_inventory: 420,
  monthly_sales: 1234.5,
  monthly_units: 17,
  low_stock_count: 12,
  forecast_demand: 18.25,
  forecast_products: 2,
};
const client = {
  async query(sql, args) {
    calls.push({ sql, args });
    if (fail && sql.includes("WITH clock"))
      throw new Error("simulated unavailable database");
    if (sql.includes("WITH clock")) return { rows: [summary] };
    if (sql.includes("to_regclass")) return { rows: [{ enabled: tracking }] };
    if (sql.includes("generate_series"))
      return { rows: [{ date: "2026-10-28", units: 420 }] };
    return { rows: [] };
  },
  release() {
    calls.push({ sql: "RELEASE" });
  },
};
require.cache[require.resolve("../config/db")] = {
  exports: { connect: async () => client },
};
const { getDashboard } = require("../controllers/dashboardController");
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

test("rejects invalid periods before opening a database connection", async () => {
  calls = [];
  for (const days of ["0", "365", "7.5", "30 OR true", "", ["30"], "030"]) {
    const res = response();
    await getDashboard({ query: { days } }, res);
    assert.equal(res.code, 400);
  }
  assert.deepEqual(calls, []);
});

test("dashboard uses full-catalog aggregates and one consistent read-only snapshot", async () => {
  calls = [];
  tracking = true;
  fail = false;
  const res = response();
  await getDashboard({ query: { days: "90" } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.summary.total_products, 150);
  assert.equal(res.body.summary.forecast_demand, 18.25);
  assert.equal(res.body.days, 90);
  assert.deepEqual(res.body.inventoryTrend, [
    { date: "2026-10-28", units: 420 },
  ]);
  assert.equal(calls[0].sql, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  assert.ok(
    calls.filter((call) => call.args).every((call) => call.args[0] === 90),
  );
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("existing databases without inventory tracking still return dashboard analytics", async () => {
  calls = [];
  tracking = false;
  const res = response();
  await getDashboard({ query: {} }, res);
  assert.equal(res.body.days, 30);
  assert.equal(res.body.inventoryTracking, false);
  assert.deepEqual(res.body.inventoryTrend, []);
  assert.ok(!calls.some((call) => call.sql.includes("generate_series")));
});

test("database failures roll back, release the connection and hide database details", async () => {
  calls = [];
  fail = true;
  const res = response();
  await getDashboard({ query: {} }, res);
  assert.equal(res.code, 500);
  assert.ok(!JSON.stringify(res.body).includes("simulated"));
  assert.ok(calls.some((call) => call.sql === "ROLLBACK"));
  assert.ok(!calls.some((call) => call.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
  fail = false;
});

test("dashboard routes require authentication and Admin or Store Manager role", async () => {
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
  app.use("/api/dashboard", require("../routes/dashboardRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/dashboard`;
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal(
      (await fetch(url, { headers: { Authorization: "Viewer" } })).status,
      403,
    );
    for (const role of ["Admin", "Store Manager"]) {
      calls = [];
      tracking = false;
      const res = await fetch(url, { headers: { Authorization: role } });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).summary.current_inventory, 420);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
