const db = require("../config/db");
const positiveInteger = (value) =>
  /^(?:[1-9]\d*)$/.test(String(value)) && Number(value) <= 2147483647;

async function stockTransaction(req, res) {
  const { sku, quantity } = req.body || {};
  if (
    typeof sku !== "string" ||
    !sku.trim() ||
    sku.length > 64 ||
    !positiveInteger(quantity)
  )
    return res
      .status(400)
      .json({
        message: "Provide an existing SKU and a positive whole quantity.",
      });
  let client;
  try {
    client = await db.connect();
    await client.query("BEGIN");
    const {
      rows: [product],
    } = await client.query("SELECT id FROM products WHERE sku=$1 FOR UPDATE", [
      sku.trim(),
    ]);
    if (!product) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "SKU not found" });
    }
    await client.query(
      "SELECT set_config('app.stock_reason',$1,true), set_config('app.actor_id',$2,true)",
      ["receipt", String(req.user?.id || "")],
    );
    await client.query(
      "INSERT INTO inventory(product_id,quantity_in_stock) VALUES ($1,0) ON CONFLICT (product_id) DO NOTHING",
      [product.id],
    );
    const stock = await client.query(
      `UPDATE inventory SET quantity_in_stock=quantity_in_stock + $2,
      last_restock_date=(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      WHERE product_id=$1 AND quantity_in_stock <= 2147483647 - $2 RETURNING quantity_in_stock`,
      [product.id, Number(quantity)],
    );
    if (!stock.rowCount) {
      await client.query("ROLLBACK");
      return res
        .status(409)
        .json({ message: "Stock quantity exceeds supported range." });
    }
    await client.query("COMMIT");
    res
      .status(201)
      .json({
        message: "Stock receipt recorded",
        product_id: product.id,
        current_stock: stock.rows[0].quantity_in_stock,
      });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Stock transaction:", error.message);
    res
      .status(500)
      .json({
        message: "Unable to record transaction. No stock or sales changed.",
      });
  } finally {
    client?.release();
  }
}
module.exports = stockTransaction;
