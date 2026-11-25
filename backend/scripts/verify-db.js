const db = require("../config/db");
async function main() {
  await db.query("SELECT 1");
  for (const table of [
    "roles",
    "users",
    "products",
    "inventory",
    "sales_history",
    "forecast_results",
  ]) {
    const { rows } = await db.query(
      "SELECT COUNT(*) AS total FROM public." + table,
    );
    console.log(table + ": " + rows[0].total + " rows");
  }
  await db.query("SELECT promotion_flag FROM sales_history LIMIT 0");
  await db.query("SELECT suggested_reorder FROM forecast_results LIMIT 0");
  console.log("Supabase connection and required schema verified.");
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
