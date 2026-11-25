const test = require("node:test");
const assert = require("node:assert/strict");
let calls = [],
  fail = false;
const rows = [{ product_id: 1, sku: "SKU-1", predicted_demand: 12.25 }];
require.cache[require.resolve("../config/db")] = {
  exports: {
    async query(sql, args) {
      calls.push({ sql, args });
      if (fail) throw new Error("private connection details");
      return { rows };
    },
  },
};
const { getReport } = require("../controllers/reportController");
const response = () => ({
  code: 200,
  status(code) {
    this.code = code;
    return this;
  },
  set(key, value) {
    this[key] = value;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});
const request = (type, query = {}) => ({ params: { type }, query });

test("rejects invalid dates, ranges, SKU and stock filters before database access", async () => {
  calls = [];
  for (const query of [
    { startDate: "2026-02-30" },
    { startDate: ["2026-01-01"] },
    { endDate: "invalid" },
    { startDate: "2026-11-04", endDate: "2026-11-03" },
    { sku: ["a"] },
    { sku: "x".repeat(65) },
    { stock: "unknown" },
  ]) {
    const res = response();
    await getReport(request("forecast", query), res);
    assert.equal(res.code, 400);
  }
  const res = response();
  await getReport(request("unknown"), res);
  assert.equal(res.code, 404);
  assert.equal(calls.length, 0);
});

test("forecast report deduplicates predictions and binds inclusive dates and exact SKU", async () => {
  calls = [];
  const res = response();
  await getReport(
    request("forecast", {
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      sku: " x' OR true ",
    }),
    res,
  );
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.rows, rows);
  assert.equal(res.body.type, "forecast");
  assert.ok(res.body.generatedAt);
  assert.equal(res["Cache-Control"], "no-store");
  assert.deepEqual(calls[0].args, ["2026-11-01", "2026-11-30", "x' OR true"]);
  assert.match(calls[0].sql, /DISTINCT ON/);
  assert.match(calls[0].sql, /created_at DESC, f.id DESC/);
  assert.match(calls[0].sql, /Asia\/Kuala_Lumpur/);
  assert.doesNotMatch(calls[0].sql, /OR true/);
  assert.doesNotMatch(calls[0].sql, /LIMIT/);
});

test("inventory report covers entire catalog including products without inventory", async () => {
  calls = [];
  const res = response();
  await getReport(request("inventory", { stock: "low" }), res);
  assert.equal(res.code, 200);
  assert.deepEqual(calls[0].args, ["", "low"]);
  assert.match(calls[0].sql, /LEFT JOIN inventory/);
  assert.match(calls[0].sql, /current_stock < minimum_stock/);
  assert.match(calls[0].sql, /AS stock_value/);
  assert.doesNotMatch(calls[0].sql, /LIMIT/);
});

test("database errors return recoverable messages without private details", async () => {
  fail = true;
  try {
    const res = response();
    await getReport(request("inventory"), res);
    assert.equal(res.code, 500);
    assert.doesNotMatch(JSON.stringify(res.body), /private/);
  } finally {
    fail = false;
  }
});

test("both reports require authentication and an authorized role", async () => {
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
  app.use("/api/reports", require("../routes/reportRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    for (const type of ["forecast", "inventory"]) {
      const url = `http://127.0.0.1:${server.address().port}/api/reports/${type}`;
      assert.equal((await fetch(url)).status, 401);
      assert.equal(
        (await fetch(url, { headers: { Authorization: "Viewer" } })).status,
        403,
      );
      for (const role of ["Admin", "Store Manager"])
        assert.equal(
          (await fetch(url, { headers: { Authorization: role } })).status,
          200,
        );
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("CSV preserves decimals, Unicode, quotes, newlines and blocks formula text", async () => {
  const { reportCsv } = await import("../../frontend/src/utils/reportCsv.js");
  const csv = reportCsv(
    [
      ["name", "Product"],
      ["demand", "Demand"],
      ["extra", "Extra"],
    ],
    [
      { name: 'Café, "large"\npack', demand: 12.25, extra: null },
      { name: " \t=SUM(A1)", demand: 0, extra: "@cmd" },
    ],
  );
  assert.ok(csv.startsWith('\uFEFF"Product","Demand","Extra"\r\n'));
  assert.ok(csv.includes('"Café, ""large""\npack","12.25",""'));
  assert.ok(csv.includes('"\' \t=SUM(A1)","0","\'@cmd"'));
  assert.equal(reportCsv([["name", "Product"]], []), '\uFEFF"Product"\r\n');
});
