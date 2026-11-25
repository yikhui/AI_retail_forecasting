const test = require("node:test");
const assert = require("node:assert/strict");
let calls = [],
  stock = 10,
  missing = false,
  failReceipt = false;
const client = {
  async query(sql, args) {
    calls.push({ sql, args });
    if (sql.startsWith("SELECT id"))
      return { rows: missing ? [] : [{ id: 1 }] };
    if (sql.startsWith("UPDATE inventory")) {
      const next = stock + args[1];
      return {
        rowCount: next < 0 || next > 2147483647 ? 0 : 1,
        rows: [{ quantity_in_stock: next }],
      };
    }
    if (failReceipt && sql.includes("INSERT INTO inventory"))
      throw new Error("Simulated receipt failure");
    return { rows: [], rowCount: 1 };
  },
  release() {
    calls.push({ sql: "RELEASE" });
  },
};
require.cache[require.resolve("../config/db")] = {
  exports: { connect: async () => client },
};
const transact = require("../utils/stockTransaction");
const { advice } = require("../utils/forecastAdvice");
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
async function invoke(body = { sku: "TV", quantity: 3 }) {
  calls = [];
  const res = response();
  await transact({ body, user: { id: 2 } }, res);
  return res;
}
test("receipt adds inventory and never writes a sale", async () => {
  const res = await invoke();
  assert.equal(res.code, 201);
  assert.equal(res.body.current_stock, 13);
  assert.ok(calls.some((c) => c.sql.includes("FOR UPDATE")));
  assert.ok(calls.some((c) => c.sql === "COMMIT"));
  assert.ok(!calls.some((c) => c.sql.includes("sales_history")));
});
test("invalid, missing, overflowing and failed receipts leave no committed changes", async () => {
  for (const body of [
    { sku: "", quantity: 1 },
    { sku: "TV", quantity: 0 },
    { sku: "TV", quantity: 1.5 },
  ]) {
    assert.equal((await invoke(body)).code, 400);
    assert.equal(calls.length, 0);
  }
  missing = true;
  assert.equal((await invoke()).code, 404);
  missing = false;
  stock = 2147483647;
  assert.equal((await invoke()).code, 409);
  stock = 10;
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!calls.some((c) => c.sql === "COMMIT"));
  failReceipt = true;
  assert.equal((await invoke()).code, 500);
  failReceipt = false;
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});
test("recommendations change with current inventory and reject incomplete supplier coverage", () => {
  const rows = [1, 2].map((n) => ({
    forecast_date: `2026-11-0${n}`,
    predicted_demand: 10.25,
  }));
  assert.equal(advice(rows, 5).recommended_reorder, 15.5);
  assert.equal(advice(rows, 21).recommended_reorder, 0);
  rows[0].replenishment_policy = {
    lead_time_days: 1,
    review_period_days: 1,
    safety_stock: 5,
    on_order: 3,
    backorders: 1,
  };
  assert.equal(advice(rows, 5).recommended_reorder, 18.5);
  assert.equal(advice(rows.slice(0, 1), 5).recommended_reorder, null);
});
