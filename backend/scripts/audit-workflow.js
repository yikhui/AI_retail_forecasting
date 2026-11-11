// Read-only inspection. Never prints credentials or customer rows.
const db = require('../config/db');
async function main() {
  const queries = {
    columns: "SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position",
    triggers: 'SELECT tgname,pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal',
    sales: 'SELECT MIN(sale_date)::text AS first,MAX(sale_date)::text AS last,COUNT(DISTINCT sale_date) AS dates,COUNT(DISTINCT product_id) AS products FROM sales_history',
    security: "SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname='public'",
  };
  for (const [name, sql] of Object.entries(queries)) console.log(JSON.stringify({ name, rows: (await db.query(sql)).rows }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
