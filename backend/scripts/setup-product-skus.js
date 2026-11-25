const fs = require("node:fs");
const path = require("node:path");
const db = require("../config/db");
(async () => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query(
      fs.readFileSync(
        path.join(__dirname, "../../database/product_skus.sql"),
        "utf8",
      ),
    );
    const { rows } = await client.query(
      "SELECT COUNT(*) AS total, COUNT(DISTINCT sku) AS unique_skus FROM products",
    );
    await client.query("COMMIT");
    console.log("Product SKUs ready:", rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
})()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
