// Set RUN_DASHBOARD_DB_TEST=1, then run: node --test tests/dashboard-live.test.js
const test = require("node:test");
const assert = require("node:assert/strict");

test(
  "PostgreSQL analytics aggregate sales, deduplicate forecasts and carry stock forward",
  {
    skip: process.env.RUN_DASHBOARD_DB_TEST !== "1",
  },
  async () => {
    const db = require("../config/db");
    const client = await db.connect();
    try {
      for (const name of [
        "products",
        "inventory",
        "sales_history",
        "forecast_results",
      ]) {
        await client.query(
          `CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL)`,
        );
      }
      await client.query(`CREATE TEMP TABLE dashboard_snapshots (
            product_id INT, snapshot_date DATE, quantity INT, PRIMARY KEY(product_id, snapshot_date))`);
      const clock =
        "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date";
      await client.query(
        `CREATE TEMP VIEW current_forecast_results AS SELECT * FROM pg_temp.forecast_results`,
      );
      await client.query(`INSERT INTO products(id, sku, name, brand, category, price)
            VALUES (1, 'TEST-A', 'Test A', 'Test', 'Test', 2), (2, 'TEST-B', 'Test B', 'Test', 'Test', 3)`);
      await client.query(`INSERT INTO inventory(id, product_id, quantity_in_stock, minimum_stock)
            VALUES (1, 1, 4, 10), (2, 2, 20, 10)`);
      await client.query(`INSERT INTO sales_history(id, product_id, sale_date, quantity_sold, total_amount)
            VALUES (1, 1, ${clock}, 2, 4), (2, 1, ${clock}, 3, 6), (3, 1, ${clock} - 1, 3, 6)`);
      await client.query(`INSERT INTO forecast_results(id, product_id, forecast_date, predicted_demand, created_at)
            VALUES (1, 1, ${clock}, 10, CURRENT_TIMESTAMP - INTERVAL '1 hour'),
              (2, 1, ${clock}, 12, CURRENT_TIMESTAMP), (3, 2, ${clock}, 5, CURRENT_TIMESTAMP),
              (4, 1, ${clock} - 1, 8, CURRENT_TIMESTAMP)`);
      await client.query(`INSERT INTO dashboard_snapshots VALUES
            (1, ${clock} - 2, 9), (2, ${clock} - 2, 20), (1, ${clock}, 4)`);
      const dbPath = require.resolve("../config/db");
      const original = require.cache[dbPath];
      require.cache[dbPath] = {
        exports: {
          connect: async () => ({
            query: (sql, args) =>
              client.query(
                sql.replaceAll(
                  "public.inventory_snapshots",
                  "pg_temp.dashboard_snapshots",
                ),
                args,
              ),
            release() {},
          }),
        },
      };
      const controllerPath =
        require.resolve("../controllers/dashboardController");
      delete require.cache[controllerPath];
      const { getDashboard } = require(controllerPath);
      require.cache[dbPath] = original;
      const res = {
        code: 200,
        status(code) {
          this.code = code;
          return this;
        },
        json(body) {
          this.body = body;
        },
      };
      await getDashboard({ query: { days: "7" } }, res);
      assert.equal(res.code, 200);
      assert.equal(res.body.summary.total_products, 2);
      assert.equal(res.body.summary.current_inventory, 24);
      assert.equal(res.body.summary.low_stock_count, 1);
      assert.equal(res.body.summary.forecast_demand, 17);
      assert.equal(res.body.salesTrend.at(-1).units, 5);
      assert.equal(res.body.salesTrend.at(-1).revenue, 10);
      assert.equal(res.body.topProducts[0].units, 8);
      assert.equal(res.body.forecastComparison[0].forecast, 8);
      assert.equal(res.body.forecastComparison[0].actual, 3);
      assert.equal(res.body.forecastComparison[1].forecast, 17);
      assert.equal(res.body.forecastComparison[1].actual, null);
      assert.deepEqual(
        res.body.inventoryTrend.map((row) => row.units),
        [29, 29, 24],
      );
    } finally {
      client.release(true);
      await db.end();
    }
  },
);
