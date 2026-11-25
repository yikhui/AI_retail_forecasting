const fs = require("node:fs");
const path = require("node:path");
const db = require("../config/db");

async function setup() {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query(
      fs.readFileSync(
        path.join(__dirname, "../../database/forecasting_experiments.sql"),
        "utf8",
      ),
    );
    const { rows } =
      await client.query(`SELECT relname, relrowsecurity FROM pg_class
            JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
            WHERE nspname = 'public' AND relname IN ('forecasting_experiments','forecasting_models','model_evaluations')`);
    if (rows.length !== 3 || rows.some((row) => !row.relrowsecurity))
      throw new Error("Benchmark RLS verification failed");
    const grants =
      await client.query(`SELECT table_name FROM information_schema.role_table_grants
            WHERE table_schema = 'public' AND table_name IN ('forecasting_experiments','forecasting_models','model_evaluations')
            AND grantee IN ('PUBLIC','anon','authenticated')`);
    if (grants.rows.length)
      throw new Error("Unexpected benchmark browser grants");
    await client.query("COMMIT");
    console.log("Benchmark schema and server-only RLS access verified.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
setup()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
