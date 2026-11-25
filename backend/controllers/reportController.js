const db = require("../config/db");

function validDate(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= "0001-01-01" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

exports.getReport = async (req, res) => {
  const type = req.params.type;
  if (!["forecast", "inventory"].includes(type))
    return res.status(404).json({ message: "Unknown report type." });
  const { startDate, endDate, sku = "", stock = "all" } = req.query;
  if (
    typeof sku !== "string" ||
    sku.length > 64 ||
    typeof stock !== "string" ||
    !["all", "low", "out", "in"].includes(stock) ||
    (startDate !== undefined && !validDate(startDate)) ||
    (endDate !== undefined && !validDate(endDate)) ||
    (startDate && endDate && startDate > endDate)
  ) {
    return res
      .status(400)
      .json({
        message:
          "Use valid dates in ascending order, a SKU up to 64 characters, and a valid stock status.",
      });
  }
  try {
    let result;
    if (type === "forecast") {
      result = await db.query(
        `WITH latest AS (
                SELECT DISTINCT ON (f.product_id, f.forecast_date) f.*
                FROM current_forecast_results f
                WHERE f.forecast_date >= COALESCE($1::date, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date)
                  AND f.forecast_date <= COALESCE($2::date, COALESCE($1::date, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date) + 29)
                ORDER BY f.product_id, f.forecast_date, f.created_at DESC, f.id DESC)
                SELECT p.id AS product_id, p.sku, p.name, p.brand, p.category,
                  to_char(f.forecast_date, 'YYYY-MM-DD') AS forecast_date,
                  f.predicted_demand, f.confidence_interval_lower, f.confidence_interval_upper,
                  f.created_at AS generated_at, f.model_name, f.model_version, f.forecast_run_id
                FROM latest f JOIN products p ON p.id = f.product_id
                WHERE ($3 = '' OR p.sku = $3)
                ORDER BY f.forecast_date, p.id`,
        [startDate || null, endDate || null, sku.trim()],
      );
    } else {
      result = await db.query(
        `WITH balances AS (
                SELECT p.id AS product_id, p.sku, p.name, p.brand, p.category, p.supplier, p.price AS unit_price,
                  COALESCE(i.quantity_in_stock, 0) AS current_stock, COALESCE(i.minimum_stock, 10) AS minimum_stock,
                  p.price * COALESCE(i.quantity_in_stock, 0) AS stock_value,
                  to_char(i.last_restock_date, 'YYYY-MM-DD') AS last_restock_date,
                  CASE WHEN COALESCE(i.quantity_in_stock, 0) = 0 THEN 'Out of stock'
                    WHEN i.quantity_in_stock < i.minimum_stock THEN 'Low stock' ELSE 'In stock' END AS status
                FROM products p LEFT JOIN inventory i ON i.product_id = p.id
                WHERE ($1 = '' OR p.sku = $1))
                SELECT * FROM balances WHERE $2 = 'all'
                  OR ($2 = 'low' AND current_stock < minimum_stock)
                  OR ($2 = 'out' AND current_stock = 0)
                  OR ($2 = 'in' AND current_stock > 0 AND current_stock >= minimum_stock)
                ORDER BY product_id`,
        [sku.trim(), stock],
      );
    }
    res.set("Cache-Control", "no-store");
    res.json({
      type,
      generatedAt: new Date().toISOString(),
      rows: result.rows,
    });
  } catch (error) {
    console.error("Report generation failed:", error.message);
    res
      .status(500)
      .json({ message: "Unable to generate the report. Please try again." });
  }
};
