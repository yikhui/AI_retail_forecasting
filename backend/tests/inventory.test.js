const test = require("node:test");
const assert = require("node:assert/strict");
let calls = [],
  missing = false,
  failInventory = false,
  missingInventory = false;
const client = {
  async query(sql, args) {
    calls.push({ sql, args });
    if (sql.includes("INSERT INTO inventory") && failInventory)
      throw new Error("simulated inventory failure");
    if (sql.includes("UPDATE inventory") && missingInventory)
      return { rows: [], rowCount: 0 };
    return {
      rows: sql.includes("RETURNING id") ? [{ id: 12 }] : [],
      rowCount: missing ? 0 : 1,
    };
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
      rows: sql.includes("COUNT")
        ? [{ total: 21 }]
        : [
            {
              id: 12,
              product_name: "TV",
              brand: "Acme",
              category: "Electrical",
              unit_price: 10,
              current_stock: 5,
              minimum_stock: 10,
              supplier: "Supply",
              last_restock_date: "2020-02-29",
            },
          ],
      rowCount: missing ? 0 : 1,
    };
  },
};
require.cache[require.resolve("../config/db")] = { exports: db };
const controller = require("../controllers/productController");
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
const product = () => ({
  sku: "ACME-TV-55",
  product_name: " TV ",
  brand: "Acme",
  category: "Electrical",
  unit_price: "0.00",
  current_stock: "0",
  minimum_stock: "0",
  supplier: "Supply",
  last_restock_date: "2020-02-29",
});
async function invoke(method, body = {}, params = {}, query = {}) {
  calls = [];
  const res = response();
  await controller[method]({ body, params, query }, res);
  return res;
}
test("create persists all fields, zero values, and commits product and inventory together", async () => {
  const res = await invoke("createProduct", product());
  assert.equal(res.code, 201);
  assert.equal(res.body.productId, 12);
  assert.deepEqual(
    calls.find((c) => c.sql.includes("INSERT INTO products")).args.slice(0, 5),
    ["TV", "Acme", "Electrical", "0.00", "Supply"],
  );
  assert.deepEqual(
    calls.find((c) => c.sql.includes("INSERT INTO inventory")).args,
    [12, 0, 0, "2020-02-29"],
  );
  assert.ok(calls.some((c) => c.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});
test("rejects blank text, invalid prices, stock, dates and field lengths before writing", async () => {
  for (const [key, value] of [
    ["product_name", " "],
    ["brand", ""],
    ["category", "a".repeat(101)],
    ["unit_price", ""],
    ["unit_price", "-1"],
    ["unit_price", "1.234"],
    ["unit_price", "NaN"],
    ["current_stock", "-1"],
    ["current_stock", "1.5"],
    ["minimum_stock", "2abc"],
    ["current_stock", "2147483648"],
    ["last_restock_date", "2020-02-30"],
    ["supplier", "a".repeat(151)],
  ]) {
    const res = await invoke("createProduct", { ...product(), [key]: value });
    assert.equal(res.code, 400, key + "=" + value);
    assert.equal(calls.length, 0);
  }
});
test("update supports partial changes, zero price/stock and clearing the restock date", async () => {
  const res = await invoke(
    "updateProduct",
    { unit_price: "0", current_stock: "0", last_restock_date: "" },
    { id: "12" },
  );
  assert.equal(res.code, 200);
  assert.equal(calls.find((c) => c.sql.includes("UPDATE products")).args[3], 0);
  assert.deepEqual(calls.find((c) => c.sql.includes("UPDATE inventory")).args, [
    0,
    null,
    null,
    "12",
    true,
  ]);
});
test("missing product update rolls back; invalid update/delete IDs are rejected", async () => {
  missing = true;
  let res = await invoke("updateProduct", { brand: "Acme" }, { id: "12" });
  assert.equal(res.code, 404);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!calls.some((c) => c.sql.includes("UPDATE inventory")));
  res = await invoke("deleteProduct", {}, { id: "12" });
  assert.equal(res.code, 404);
  missing = false;
  for (const method of ["updateProduct", "deleteProduct"]) {
    res = await invoke(method, {}, { id: "abc" });
    assert.equal(res.code, 400);
    assert.equal(calls.length, 0);
  }
  res = await invoke("deleteProduct", {}, { id: "12" });
  assert.equal(res.code, 200);
});
test("inventory failure rolls back the product insert and releases the connection", async () => {
  failInventory = true;
  const res = await invoke("createProduct", product());
  failInventory = false;
  assert.equal(res.code, 500);
  assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!calls.some((c) => c.sql === "COMMIT"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});
test("editing a product with a missing inventory row creates its requested balance", async () => {
  missingInventory = true;
  const res = await invoke(
    "updateProduct",
    { current_stock: "6", minimum_stock: "2" },
    { id: "12" },
  );
  missingInventory = false;
  assert.equal(res.code, 200);
  assert.deepEqual(
    calls.find((call) => call.sql.includes("INSERT INTO inventory")).args,
    ["12", 6, 2, null],
  );
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
});
test("search and combined filters apply to both data and count before pagination", async () => {
  const res = await invoke(
    "getProducts",
    {},
    {},
    {
      search: "12",
      category: "Electrical",
      minPrice: "0",
      maxPrice: "100",
      supplierFilter: "Supply",
      stockFilter: "low",
      page: "2",
      limit: "10",
    },
  );
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.pagination, {
    total: 21,
    page: 2,
    limit: 10,
    totalPages: 3,
  });
  assert.deepEqual(calls[0].args, [
    "%12%",
    "Electrical",
    0,
    100,
    "%Supply%",
    10,
    10,
  ]);
  assert.deepEqual(calls[1].args, calls[0].args.slice(0, -2));
  for (const call of calls) {
    assert.ok(call.sql.includes("LEFT JOIN inventory"));
    assert.ok(call.sql.includes("p.sku ILIKE"));
    assert.ok(call.sql.includes("COALESCE(i.quantity_in_stock, 0) <"));
  }
  assert.equal(res.body.data[0].last_restock_date, "2020-02-29");
  for (const stockFilter of ["ok", "out"]) {
    await invoke("getProducts", {}, {}, { stockFilter });
    assert.ok(calls[0].sql.includes("COALESCE(i.quantity_in_stock, 0)"));
  }
});
test("invalid filters and pagination return 400 without querying", async () => {
  for (const query of [
    { page: "0" },
    { limit: "101" },
    { page: "1.5" },
    { minPrice: "-1" },
    { maxPrice: "abc" },
    { minPrice: "20", maxPrice: "10" },
    { stockFilter: "invalid" },
  ]) {
    const res = await invoke("getProducts", {}, {}, query);
    assert.equal(res.code, 400);
    assert.equal(calls.length, 0);
  }
});
test("product routes enforce authentication, manager access and admin-only deletion", async () => {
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
  app.use(express.json());
  app.use("/products", require("../routes/productRoutes"));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/products`;
  try {
    assert.equal((await fetch(base)).status, 401);
    assert.equal(
      (await fetch(base, { headers: { authorization: "Customer" } })).status,
      403,
    );
    assert.equal(
      (await fetch(base, { headers: { authorization: "Store Manager" } }))
        .status,
      200,
    );
    assert.equal(
      (
        await fetch(base + "/12", {
          method: "DELETE",
          headers: { authorization: "Store Manager" },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(base + "/12", {
          method: "DELETE",
          headers: { authorization: "Admin" },
        })
      ).status,
      200,
    );
    const form = new FormData();
    for (const [key, value] of Object.entries(product()))
      form.append(key, value);
    assert.equal(
      (
        await fetch(base, {
          method: "POST",
          headers: { authorization: "Store Manager" },
          body: form,
        })
      ).status,
      201,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("create uses supplied SKU while ignoring caller supplied database IDs", async () => {
  const res = await invoke("createProduct", {
    ...product(),
    sku: "ACME-TV-55",
    id: 999,
    product_id: 999,
  });
  assert.equal(res.code, 201);
  const insert = calls.find((c) => c.sql.includes("INSERT INTO products"));
  assert.equal(insert.args[6], "ACME-TV-55");
  assert.ok(!insert.args.includes(999));
  assert.ok(!insert.sql.includes("(id,"));
  assert.equal(
    (await invoke("createProduct", { ...product(), sku: "bad sku" })).code,
    400,
  );
});
const productCsv =
  "sku,product_name,brand,category,unit_price,current_stock,minimum_stock\nACME-TV-55,TV,Acme,Electrical,10.00,0,0\n";
async function importCsv(text) {
  calls = [];
  const res = response();
  await controller.importProducts({ file: { buffer: Buffer.from(text) } }, res);
  return res;
}
test("product CSV creates products and inventory together with generated IDs", async () => {
  let res = await importCsv(productCsv);
  assert.equal(res.code, 201);
  assert.equal(res.body.importedRows, 1);
  assert.ok(calls.some((c) => c.sql === "COMMIT"));
  assert.deepEqual(
    calls.find((c) => c.sql.includes("INSERT INTO inventory")).args,
    [12, 0, 0, null],
  );
  assert.equal(
    calls.find((c) => c.sql.includes("INSERT INTO products")).args[5],
    "ACME-TV-55",
  );
  res = await importCsv(productCsv.replace("ACME-TV-55", ""));
  assert.equal(res.code, 400);
  assert.equal(calls.length, 0);
});
test("product CSV rejects invalid and duplicate SKUs before writes and rolls back failures", async () => {
  for (const csv of [
    productCsv + "ACME-TV-55,Other,Acme,Electrical,10,1,1",
    productCsv.replace("10.00", "-1"),
    productCsv.replace("sku,", "id,"),
  ]) {
    const res = await importCsv(csv);
    assert.equal(res.code, 400);
    assert.equal(calls.length, 0);
  }
  failInventory = true;
  try {
    const res = await importCsv(productCsv);
    assert.equal(res.code, 500);
    assert.ok(calls.some((c) => c.sql === "ROLLBACK"));
    assert.ok(!calls.some((c) => c.sql === "COMMIT"));
    assert.equal(calls.at(-1).sql, "RELEASE");
  } finally {
    failInventory = false;
  }
});

test("SKU must be entered for creation and can be updated without changing database ID", async () => {
  for (const sku of [undefined, null, "", "   "]) {
    const res = await invoke("createProduct", { ...product(), sku });
    assert.equal(res.code, 400);
    assert.equal(calls.length, 0);
  }
  const res = await invoke(
    "updateProduct",
    { sku: "USER-TV-55" },
    { id: "12" },
  );
  assert.equal(res.code, 200);
  const update = calls.find((c) => c.sql.includes("UPDATE products"));
  assert.equal(update.args[6], "12");
  assert.equal(update.args[7], "USER-TV-55");
  assert.ok(update.sql.includes("sku       = COALESCE($8, sku)"));
  const missingHeader = await importCsv(
    productCsv.replace("sku,", "").replace("ACME-TV-55,", ""),
  );
  assert.equal(missingHeader.code, 400);
  assert.equal(calls.length, 0);
});
