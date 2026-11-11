const db = require('../config/db');
const { recommendations } = require('../utils/forecastAdvice');

// All calendar boundaries use the store timezone, independent of the DB host.
const todaySql = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date";

function zeroFillDays(today, days, rows) {
    const byDate = new Map(rows.map(row => [row.date, row]));
    const end = Date.parse(`${today}T00:00:00Z`);
    return Array.from({ length: days }, (_, index) => {
        const date = new Date(end - (days - 1 - index) * 86400000).toISOString().slice(0, 10);
        return byDate.get(date) ?? { date, units: 0, revenue: 0 };
    });
}

exports.getDashboard = async (req, res) => {
    const days = req.query.days === undefined ? 30 : Number(req.query.days);
    if (req.query.days !== undefined && (typeof req.query.days !== 'string' || !['7', '30', '90'].includes(req.query.days))) {
        return res.status(400).json({ message: 'days must be 7, 30 or 90' });
    }
    let client;
    try {
        client = await db.connect();
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [summary] } = await client.query(`WITH clock AS (SELECT ${todaySql} AS today)
            SELECT (SELECT COUNT(*) FROM products) AS total_products,
              (SELECT COALESCE(SUM(quantity_in_stock), 0) FROM inventory) AS current_inventory,
              (SELECT COUNT(*) FROM products p LEFT JOIN inventory i ON i.product_id=p.id
                WHERE COALESCE(i.quantity_in_stock,0) < COALESCE(i.minimum_stock,10)) AS low_stock_count,
              (SELECT COALESCE(SUM(total_amount), 0) FROM sales_history, clock
                WHERE sale_date BETWEEN date_trunc('month', today)::date AND today) AS monthly_sales,
              (SELECT COALESCE(SUM(quantity_sold), 0) FROM sales_history, clock
                WHERE sale_date BETWEEN date_trunc('month', today)::date AND today) AS monthly_units,
              (SELECT COALESCE(SUM(predicted_demand), 0) FROM (
                SELECT DISTINCT ON (product_id, forecast_date) product_id, forecast_date, predicted_demand
                FROM current_forecast_results, clock WHERE forecast_date BETWEEN today AND today + 29
                ORDER BY product_id, forecast_date, created_at DESC, id DESC) latest) AS forecast_demand,
              (SELECT COUNT(DISTINCT product_id) FROM current_forecast_results, clock
                WHERE forecast_date BETWEEN today AND today + 29) AS forecast_products,
              (SELECT MAX(created_at) FROM current_forecast_results, clock
                WHERE forecast_date BETWEEN today AND today + 29) AS forecast_updated_at,
              to_char(today, 'YYYY-MM-DD') AS today FROM clock`);
        const { rows: lowStock } = await client.query(`SELECT p.id, p.name, p.brand,
            COALESCE(i.quantity_in_stock,0) AS current_stock, COALESCE(i.minimum_stock,10) AS minimum_stock
            FROM products p LEFT JOIN inventory i ON i.product_id = p.id
            WHERE COALESCE(i.quantity_in_stock,0) < COALESCE(i.minimum_stock,10)
            ORDER BY COALESCE(i.quantity_in_stock,0) ASC, p.id LIMIT 8`);
        const { rows: salesRows } = await client.query(`SELECT to_char(s.sale_date, 'YYYY-MM-DD') AS date,
            SUM(s.quantity_sold) AS units, SUM(s.total_amount) AS revenue
            FROM sales_history s WHERE s.sale_date BETWEEN ${todaySql} - ($1::int - 1) AND ${todaySql}
            GROUP BY s.sale_date ORDER BY s.sale_date`, [days]);
        // Days without sales are real zeros; fill them so charts and week-over-week comparisons stay honest.
        const salesTrend = salesRows.length ? zeroFillDays(summary.today, days, salesRows) : [];
        const { rows: topProducts } = await client.query(`SELECT p.id, p.name, p.brand,
            SUM(s.quantity_sold) AS units, SUM(s.total_amount) AS revenue
            FROM sales_history s JOIN products p ON p.id = s.product_id
            WHERE s.sale_date BETWEEN ${todaySql} - ($1::int - 1) AND ${todaySql}
            GROUP BY p.id HAVING SUM(s.quantity_sold) > 0
            ORDER BY units DESC, revenue DESC, p.id LIMIT 5`, [days]);
        // Compare actuals only for the product/date pairs with a saved forecast.
        // Missing observations remain NULL, rather than being presented as zero sales.
        const { rows: forecastComparison } = await client.query(`WITH latest AS (
            SELECT DISTINCT ON (product_id, forecast_date) product_id, forecast_date, predicted_demand
            FROM forecast_results WHERE forecast_date BETWEEN ${todaySql} - ($1::int - 1) AND ${todaySql} + 29
            ORDER BY product_id, forecast_date, created_at DESC, id DESC),
            actual AS (SELECT product_id, sale_date, SUM(quantity_sold) AS units FROM sales_history
                WHERE sale_date BETWEEN ${todaySql} - ($1::int - 1) AND ${todaySql}
                GROUP BY product_id, sale_date)
            SELECT to_char(f.forecast_date, 'YYYY-MM-DD') AS date,
              SUM(f.predicted_demand) AS forecast,
              CASE WHEN COUNT(a.units) = COUNT(*) THEN SUM(a.units) ELSE NULL END AS actual
            FROM latest f LEFT JOIN actual a ON a.product_id = f.product_id AND a.sale_date = f.forecast_date
            GROUP BY f.forecast_date ORDER BY f.forecast_date`, [days]);
        const { rows: [tracking] } = await client.query("SELECT to_regclass('public.inventory_snapshots') IS NOT NULL AS enabled");
        let inventoryTrend = [];
        if (tracking.enabled) {
            const result = await client.query(`WITH dates AS (
                SELECT generate_series(GREATEST(${todaySql} - ($1::int - 1),
                    (SELECT MIN(snapshot_date) FROM public.inventory_snapshots)), ${todaySql}, '1 day')::date AS day),
                products AS (SELECT DISTINCT product_id FROM public.inventory_snapshots)
                SELECT to_char(d.day, 'YYYY-MM-DD') AS date, COALESCE(SUM(s.quantity), 0) AS units
                FROM dates d CROSS JOIN products p LEFT JOIN LATERAL (
                    SELECT quantity FROM public.inventory_snapshots
                    WHERE product_id = p.product_id AND snapshot_date <= d.day
                    ORDER BY snapshot_date DESC LIMIT 1) s ON true
                GROUP BY d.day ORDER BY d.day`, [days]);
            inventoryTrend = result.rows;
        }
        const reorderRecommendations = await recommendations(client);
        await client.query('COMMIT');
        res.json({ days, summary, lowStock, salesTrend, topProducts, forecastComparison,
            inventoryTrend, inventoryTracking: tracking.enabled, recommendations: reorderRecommendations });
    } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.error('Dashboard analytics failed:', error.message);
        res.status(500).json({ message: 'Unable to load dashboard analytics. Please retry.' });
    } finally {
        client?.release();
    }
};
