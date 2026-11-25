const test = require("node:test");
const assert = require("node:assert/strict");
const { validateCsv } = require("../utils/salesCsv");
const header = "date,product_id,brand,category,units_sold,promotion_flag\n";
const csv = header + "2020-02-29,1,Acme,Electrical,5,1\n";
test("CSV supports BOM, reordered headers, CRLF, quoted commas and escaped quotes", () => {
  const result = validateCsv(
    '\uFEFFproduct_id,date,category,brand,promotion_flag,units_sold\r\n1,2020-02-29,"Home, office","Acme ""Ltd""",0,0\r\n',
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.rows[0].brand, 'Acme "Ltd"');
  assert.equal(result.rows[0].category, "Home, office");
});
test("rejects invalid headers, empty files, broken quoting, dates, quantities and duplicates", () => {
  for (const text of [
    "",
    header,
    "date,date,brand,category,units_sold,promotion_flag\n1,2,3,4,5,6",
    header + '"unclosed',
  ])
    assert.throws(() => validateCsv(text));
  for (const row of [
    "2020-02-30,1,Acme,Electrical,5,1",
    "2999-01-01,1,Acme,Electrical,5,1",
    "2020-01-01,0,Acme,Electrical,5,1",
    "2020-01-01,1,Acme,Electrical,-5,1",
    "2020-01-01,1,Acme,Electrical,1.5,1",
    "2020-01-01,1,,Electrical,5,2",
    "2020-01-01,1,Acme,Electrical,5,1,extra",
  ])
    assert.ok(validateCsv(header + row).errors.length, row);
  assert.ok(
    validateCsv(csv + "2020-02-29,1,Acme,Electrical,5,1").errors.some((e) =>
      e.message.includes("Duplicate"),
    ),
  );
});

let calls,
  existing,
  failInsert,
  available = 25,
  inventoryMissing = false,
  failUpdate = false;
const client = {
  async query(sql, args) {
    calls.push({ sql, args });
    if (sql.includes("FROM inventory"))
      return {
        rows: inventoryMissing
          ? []
          : [{ product_id: 1, quantity_in_stock: available }],
      };
    if (sql.startsWith("UPDATE inventory"))
      return { rows: [], rowCount: failUpdate ? 0 : 1 };
    if (sql.startsWith("SELECT id, sku"))
      return { rows: [{ id: 1, sku: "ACME-TV-55" }] };
    if (sql.startsWith("SELECT id"))
      return {
        rows: [{ id: 1, brand: "Acme", category: "Electrical", price: 10 }],
      };
    if (sql.startsWith("SELECT product_id")) return { rows: existing };
    if (sql.startsWith("INSERT") && failInsert)
      throw new Error("simulated write failure");
    return { rows: [] };
  },
  release() {
    calls.push({ sql: "RELEASE" });
  },
};
const db = {
  connect: async () => client,
  async query(sql, args) {
    calls.push({ sql, args });
    return {
      rows: sql.includes("COUNT") ? [{ total: 1 }] : [{ id: 1, units_sold: 5 }],
    };
  },
};
require.cache[require.resolve("../config/db")] = { exports: db };
const controller = require("../controllers/salesController");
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
async function upload(text = csv, path = "/import", stock = 25) {
  calls = [];
  existing = [];
  failInsert = false;
  available = stock;
  inventoryMissing = false;
  failUpdate = false;
  const res = response();
  await controller.uploadSales(
    { file: { buffer: Buffer.from(text) }, path },
    res,
  );
  return res;
}
test("validation does not write; imports save sales and deduct stock in one transaction", async () => {
  let res = await upload(csv, "/validate");
  assert.equal(res.body.validRows, 1);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!calls.some((c) => /^(INSERT|UPDATE)/.test(c.sql)));
  res = await upload();
  assert.equal(res.code, 201);
  assert.equal(res.body.importedRows, 1);
  assert.equal(res.body.deductedUnits, 5);
  assert.deepEqual(
    calls.find((c) => c.sql.startsWith("UPDATE inventory")).args,
    [1, 5],
  );
  assert.deepEqual(calls.find((c) => c.sql.startsWith("INSERT")).args, [
    1,
    "2020-02-29",
    5,
    "50.00",
    1,
  ]);
  assert.ok(calls.some((c) => c.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});
test("unknown products, metadata mismatch and existing daily records reject the whole upload", async () => {
  for (const text of [
    csv.replace(",1,Acme", ",2,Acme"),
    csv.replace("Acme", "Wrong"),
  ]) {
    const res = await upload(text);
    assert.equal(res.code, 400);
    assert.ok(!calls.some((c) => c.sql.startsWith("INSERT")));
  }
  calls = [];
  existing = [{ product_id: 1, date: "2020-02-29" }];
  const res = response();
  await controller.uploadSales(
    { file: { buffer: Buffer.from(csv) }, path: "/import" },
    res,
  );
  assert.equal(res.code, 400);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
});
test("write failures roll back and release the connection", async () => {
  calls = [];
  existing = [];
  failInsert = true;
  const res = response();
  await controller.uploadSales(
    { file: { buffer: Buffer.from(csv) }, path: "/import" },
    res,
  );
  assert.equal(res.code, 500);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(calls.some((c) => c.sql.startsWith("UPDATE inventory")));
  assert.ok(!calls.some((c) => c.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
  failInsert = false;
});
test("missing file and malformed UTF-8 are rejected", async () => {
  let res = response();
  await controller.uploadSales({}, res);
  assert.equal(res.code, 400);
  res = response();
  await controller.uploadSales({ file: { buffer: Buffer.from([0xff]) } }, res);
  assert.equal(res.code, 400);
});
test("listing validates filters and binds date/product pagination parameters", async () => {
  for (const query of [
    { page: "0" },
    { limit: "101" },
    { startDate: "2020-02-30" },
    { startDate: "2021-01-01", endDate: "2020-01-01" },
    { product_id: "1 OR 1=1" },
  ]) {
    const res = response();
    await controller.getSales({ query }, res);
    assert.equal(res.code, 400);
  }
  calls = [];
  const res = response();
  await controller.getSales(
    {
      query: {
        product_id: "1",
        startDate: "2020-01-01",
        endDate: "2020-12-31",
        page: "2",
      },
    },
    res,
  );
  assert.equal(res.body.pagination.total, 1);
  assert.deepEqual(calls[1].args, ["1", "2020-01-01", "2020-12-31", 20, 20]);
});

test("HTTP sales routes enforce access, accept multipart CSV and reject invalid uploads", async () => {
  // Stub session verification; real JWT/session behavior is covered in auth.test.js.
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
  const express = require("express");
  const app = express();
  app.use("/api/sales", require("../routes/salesRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/sales`;
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers: { Authorization: "Admin" },
        })
      ).status,
      404,
    );
    assert.equal(
      (await fetch(url, { headers: { Authorization: "Cashier" } })).status,
      403,
    );
    for (const role of ["Admin", "Store Manager"]) {
      assert.equal(
        (await fetch(url, { headers: { Authorization: role } })).status,
        200,
      );
      calls = [];
      existing = [];
      const form = new FormData();
      form.append("file", new Blob([csv]), "sales.csv");
      const result = await fetch(url + "/validate", {
        method: "POST",
        headers: { Authorization: role },
        body: form,
      });
      assert.equal(result.status, 200);
      assert.equal((await result.json()).validRows, 1);
    }
    for (const [name, content, field] of [
      ["file.txt", csv, "file"],
      ["sales.csv", "x".repeat(2 * 1024 * 1024 + 1), "file"],
      ["sales.csv", csv, "wrong"],
    ]) {
      const form = new FormData();
      form.append(field, new Blob([content]), name);
      const result = await fetch(url + "/import", {
        method: "POST",
        headers: { Authorization: "Admin" },
        body: form,
      });
      assert.equal(result.status, 400);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("an upload checks and deducts the summed quantity per product across dates", async () => {
  const multiple = csv + "2020-03-01,1,Acme,Electrical,4,0\n";
  let res = await upload(multiple, "/import", 8);
  assert.equal(res.code, 409);
  assert.match(res.body.errors[0].message, /9 units uploaded, 8 available/);
  assert.ok(!calls.some((c) => /^(INSERT|UPDATE)/.test(c.sql)));
  res = await upload(multiple, "/import", 9);
  assert.equal(res.code, 201);
  assert.equal(res.body.deductedUnits, 9);
  assert.deepEqual(
    calls
      .filter((c) => c.sql.startsWith("UPDATE inventory"))
      .map((c) => c.args),
    [[1, 9]],
  );
  res = await upload(multiple, "/validate", 8);
  assert.equal(res.code, 409);
  assert.ok(!calls.some((c) => c.sql.startsWith("UPDATE")));
});

test("missing stock rejects positive sales; zero sales need no inventory deduction", async () => {
  calls = [];
  existing = [];
  failInsert = false;
  inventoryMissing = true;
  const res = response();
  await controller.uploadSales(
    { file: { buffer: Buffer.from(csv) }, path: "/import" },
    res,
  );
  assert.equal(res.code, 409);
  assert.ok(!calls.some((c) => c.sql.startsWith("INSERT")));
  inventoryMissing = false;
  const zero = await upload(csv.replace(",5,1", ",0,1"), "/import", 0);
  assert.equal(zero.code, 201);
  assert.equal(zero.body.deductedUnits, 0);
  assert.ok(!calls.some((c) => c.sql.startsWith("UPDATE inventory")));
});

test("a failed conditional stock update rolls back and never inserts sales", async () => {
  calls = [];
  existing = [];
  failInsert = false;
  available = 25;
  failUpdate = true;
  const res = response();
  await controller.uploadSales(
    { file: { buffer: Buffer.from(csv) }, path: "/import" },
    res,
  );
  failUpdate = false;
  assert.equal(res.code, 409);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!calls.some((c) => c.sql.startsWith("INSERT")));
});

test("SKU CSV resolves the internal product ID and rejects unknown SKUs", async () => {
  const skuCsv =
    "date,sku,brand,category,units_sold,promotion_flag\n2020-02-29,ACME-TV-55,Acme,Electrical,5,1\n";
  const parsed = validateCsv(skuCsv);
  assert.deepEqual(parsed.errors, []);
  let res = await upload(skuCsv);
  assert.equal(res.code, 201);
  assert.deepEqual(calls.find((c) => c.sql.startsWith("INSERT")).args, [
    1,
    "2020-02-29",
    5,
    "50.00",
    1,
  ]);
  res = await upload(skuCsv.replace("ACME-TV-55", "UNKNOWN"));
  assert.equal(res.code, 400);
  assert.ok(!calls.some((c) => c.sql.startsWith("INSERT")));
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(
    validateCsv(
      skuCsv + "2020-02-29,ACME-TV-55,Acme,Electrical,1,0",
    ).errors.some((e) => e.message.includes("Duplicate")),
  );
});
test("SKU sales filter binds SKU in both count and data queries", async () => {
  calls = [];
  const res = response();
  await controller.getSales({ query: { sku: "ACME-TV-55" } }, res);
  assert.equal(res.code, 200);
  for (const call of calls) {
    assert.ok(call.sql.includes("JOIN products"));
    assert.ok(call.sql.includes("p.sku = $1"));
    assert.equal(call.args[0], "ACME-TV-55");
  }
});
