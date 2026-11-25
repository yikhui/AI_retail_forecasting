const fs = require("node:fs");
const path = require("node:path");
const db = require("../config/db");
async function main() {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query(
      fs.readFileSync(
        path.join(__dirname, "../../database/workflow.sql"),
        "utf8",
      ),
    );
    await client.query(
      "SELECT forecast_run_id, model_version FROM public.current_forecast_results LIMIT 0",
    );
    const security = await client.query(
      "SELECT relrowsecurity FROM pg_class WHERE oid='public.inventory_movements'::regclass",
    );
    if (!security.rows[0].relrowsecurity)
      throw new Error("Inventory ledger RLS is required");
    await client.query("COMMIT");
    console.log(
      "Operational forecast history and inventory ledger installed and verified. No existing records changed.",
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
