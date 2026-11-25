const db = require("../config/db");
const { validateCsv, validDate } = require("../utils/salesCsv");

exports.getSales = async (req, res) => {
  const {
    page = "1",
    limit = "20",
    product_id,
    sku,
    startDate,
    endDate,
  } = req.query;
  if (
    ![page, limit].every((v) => /^\d+$/.test(v)) ||
    Number(page) < 1 ||
    Number(limit) < 1 ||
    Number(limit) > 100 ||
    Number(page) > 1000000
  )
    return res.status(400).json({ message: "Invalid pagination" });
  if (
    (product_id && !/^[1-9]\d*$/.test(product_id)) ||
    (startDate && !validDate(startDate)) ||
    (endDate && !validDate(endDate)) ||
    (startDate && endDate && startDate > endDate)
  )
    return res.status(400).json({ message: "Invalid product or date filters" });
  const params = [],
    conditions = [];
  for (const [value, column, op] of [
    [sku, "p.sku", "="],
    [product_id, "s.product_id", "="],
    [startDate, "s.sale_date", ">="],
    [endDate, "s.sale_date", "<="],
  ])
    if (value) {
      params.push(value);
      conditions.push(`${column} ${op} $${params.length}`);
    }
  const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";
  try {
    const count = await db.query(
      `SELECT COUNT(*) AS total FROM sales_history s JOIN products p ON p.id = s.product_id ${where}`,
      params,
    );
    const { rows } = await db.query(
      `SELECT s.id, s.sale_date AS date, s.product_id, p.sku, p.name AS product_name, p.brand, p.category, s.quantity_sold AS units_sold, s.promotion_flag, s.total_amount FROM sales_history s JOIN products p ON p.id = s.product_id ${where} ORDER BY s.sale_date DESC, s.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, Number(limit), (Number(page) - 1) * Number(limit)],
    );
    const total = Number(count.rows[0].total);
    res.json({
      data: rows,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error) {
    console.error("Sales listing:", error.message);
    res.status(500).json({ message: "Unable to load sales records" });
  }
};

exports.uploadSales = async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "Select a CSV file" });
  let parsed;
  try {
    parsed = validateCsv(
      new TextDecoder("utf-8", { fatal: true }).decode(req.file.buffer),
    );
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
  if (parsed.errors.length)
    return res
      .status(400)
      .json({
        message: "CSV validation failed. No records imported.",
        errors: parsed.errors.slice(0, 100),
        errorCount: parsed.errors.length,
      });
  let client;
  try {
    client = await db.connect();
    await client.query("BEGIN");
    await client.query("LOCK TABLE sales_history IN SHARE ROW EXCLUSIVE MODE");
    if (parsed.rows[0].sku !== undefined) {
      const catalog = await client.query(
        "SELECT id, sku FROM products WHERE sku = ANY($1::text[]) FOR SHARE",
        [[...new Set(parsed.rows.map((r) => r.sku))]],
      );
      const bySku = new Map(catalog.rows.map((p) => [p.sku, p.id]));
      const unknown = parsed.rows.filter((r) => !bySku.has(r.sku));
      if (unknown.length) {
        await client.query("ROLLBACK");
        return res
          .status(400)
          .json({
            message: "Unknown SKU. Create or import products first.",
            errors: unknown
              .slice(0, 100)
              .map((r) => ({ row: r.row, message: "Unknown SKU: " + r.sku })),
            errorCount: unknown.length,
          });
      }
      parsed.rows.forEach((r) => {
        r.product_id = bySku.get(r.sku);
      });
    }
    const ids = [...new Set(parsed.rows.map((r) => Number(r.product_id)))];
    const products = await client.query(
      "SELECT id, brand, category, price FROM products WHERE id = ANY($1::int[]) FOR SHARE",
      [ids],
    );
    const byId = new Map(products.rows.map((p) => [p.id, p]));
    const existing = await client.query(
      "SELECT product_id, sale_date::text AS date FROM sales_history WHERE product_id = ANY($1::int[]) AND sale_date BETWEEN $2 AND $3",
      [
        ids,
        parsed.rows.reduce(
          (a, r) => (r.date < a ? r.date : a),
          parsed.rows[0].date,
        ),
        parsed.rows.reduce(
          (a, r) => (r.date > a ? r.date : a),
          parsed.rows[0].date,
        ),
      ],
    );
    const keys = new Set(existing.rows.map((r) => r.product_id + ":" + r.date));
    const errors = [];
    for (const row of parsed.rows) {
      const p = byId.get(Number(row.product_id));
      const fail = (message) => errors.push({ row: row.row, message });
      if (!p) fail("Unknown product_id");
      else {
        if (p.brand !== row.brand || p.category !== row.category)
          fail("brand/category must match the existing product");
        if (
          !Number.isFinite(Number(p.price)) ||
          Number(p.price) < 0 ||
          Number(p.price) * Number(row.units_sold) > 99999999.99
        )
          fail("Calculated total_amount exceeds the supported range");
      }
      if (keys.has(row.product_id + ":" + row.date))
        fail("Sales already exist for this product/date");
    }
    if (errors.length) {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({
          message: "CSV validation failed. No records imported.",
          errors: errors.slice(0, 100),
          errorCount: errors.length,
        });
    }

    const quantities = new Map();
    for (const row of parsed.rows)
      quantities.set(
        Number(row.product_id),
        (quantities.get(Number(row.product_id)) || 0) + Number(row.units_sold),
      );
    const inventory = await client.query(
      "SELECT product_id, quantity_in_stock FROM inventory WHERE product_id = ANY($1::int[]) ORDER BY product_id FOR UPDATE",
      [ids],
    );
    const stock = new Map(
      inventory.rows.map((row) => [
        row.product_id,
        Number(row.quantity_in_stock),
      ]),
    );
    const stockErrors = [];
    for (const [id, quantity] of quantities) {
      const available = stock.get(id) || 0;
      if (quantity > available) {
        const first = parsed.rows.find((row) => Number(row.product_id) === id);
        stockErrors.push({
          row: first.row,
          message: `Insufficient stock for ${first.sku || "product " + id}: ${quantity} units uploaded, ${available} available. Receive stock before importing.`,
        });
      }
    }
    if (stockErrors.length) {
      await client.query("ROLLBACK");
      return res
        .status(409)
        .json({
          message:
            "Insufficient stock. No sales imported or inventory changed.",
          errors: stockErrors.slice(0, 100),
          errorCount: stockErrors.length,
        });
    }
    if (req.path === "/validate") {
      await client.query("ROLLBACK");
      return res.json({
        message: "CSV is valid",
        validRows: parsed.rows.length,
      });
    }
    await client.query(
      "SELECT set_config('app.stock_reason',$1,true), set_config('app.actor_id',$2,true)",
      ["sales_import", String(req.user?.id || "")],
    );
    for (const [id, quantity] of quantities) {
      if (quantity === 0) continue;
      const updated = await client.query(
        `UPDATE inventory SET quantity_in_stock = quantity_in_stock - $2::bigint
                WHERE product_id = $1 AND quantity_in_stock >= $2::bigint RETURNING quantity_in_stock`,
        [id, quantity],
      );
      if (updated.rowCount !== 1) {
        await client.query("ROLLBACK");
        return res
          .status(409)
          .json({
            message:
              "Stock changed during import. No sales imported or inventory changed. Validate the file and retry.",
          });
      }
    }
    for (let offset = 0; offset < parsed.rows.length; offset += 500) {
      const params = [],
        tuples = parsed.rows.slice(offset, offset + 500).map((row) => {
          const n = params.length;
          params.push(
            Number(row.product_id),
            row.date,
            Number(row.units_sold),
            (
              Number(byId.get(Number(row.product_id)).price) *
              Number(row.units_sold)
            ).toFixed(2),
            Number(row.promotion_flag),
          );
          return `($${n + 1},$${n + 2},$${n + 3},$${n + 4},$${n + 5})`;
        });
      await client.query(
        "INSERT INTO sales_history (product_id,sale_date,quantity_sold,total_amount,promotion_flag) VALUES " +
          tuples.join(","),
        params,
      );
    }
    await client.query("COMMIT");
    res
      .status(201)
      .json({
        message: "Sales imported and inventory deducted successfully",
        importedRows: parsed.rows.length,
        deductedUnits: [...quantities.values()].reduce(
          (sum, quantity) => sum + quantity,
          0,
        ),
      });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Sales import:", error.message);
    res
      .status(500)
      .json({ message: "Unable to import sales. No records imported." });
  } finally {
    client?.release();
  }
};
