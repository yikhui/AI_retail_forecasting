// Add isolated demo records without modifying existing inventory or sales.
const db = require('../config/db');

const products = [
    ['Smart TV 55 Inch', 'LG', 'Electrical', 2499, 45, 10, 3, 'DEMO-LG-TV55'],
    ['Wireless Headphones', 'Sony', 'Electrical', 349.90, 120, 20, 8, 'DEMO-SONY-HEADPHONES'],
    ['Microwave Oven', 'Midea', 'Electrical', 399, 6, 15, 4, 'DEMO-MIDEA-MICROWAVE'],
    ['Refrigerator', 'Sharp', 'Electrical', 1799, 18, 8, 2, 'DEMO-SHARP-FRIDGE'],
    ['Air Conditioner', 'Midea', 'Electrical', 1399, 0, 10, 3, 'DEMO-MIDEA-AC'],
    ['Electric Kettle', 'Philips', 'Electrical', 129.90, 85, 20, 10, 'DEMO-PHILIPS-KETTLE'],
    ['Office Chair', 'IKEA', 'Furniture', 499, 32, 10, 4, 'DEMO-IKEA-CHAIR'],
    ['L-Shaped Sofa', 'IKEA', 'Furniture', 2499, 3, 5, 1, 'DEMO-IKEA-SOFA'],
    ['Dining Table', 'Ashley', 'Furniture', 1299, 15, 5, 2, 'DEMO-ASHLEY-TABLE'],
    ['Wardrobe', 'IKEA', 'Furniture', 899, 0, 5, 1, 'DEMO-IKEA-WARDROBE'],
    ['Bookshelf', 'Ashley', 'Furniture', 299, 40, 10, 5, 'DEMO-ASHLEY-BOOKSHELF'],
    ['Recliner', 'Ashley', 'Furniture', 1599, 7, 7, 2, 'DEMO-ASHLEY-RECLINER'],
];

async function seed() {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '30s'");
        // Serialize reruns of this seed, including concurrent invocations.
        await client.query('SELECT pg_advisory_xact_lock(82746103)');
        // Imported rows may have explicit IDs ahead of their identity sequences.
        // Lock writers while advancing sequences; never move a sequence backwards.
        await client.query('LOCK TABLE products, inventory, sales_history IN SHARE ROW EXCLUSIVE MODE');
        for (const table of ['products', 'inventory', 'sales_history']) {
            await client.query(
                `SELECT setval(pg_get_serial_sequence('${table}', 'id'),
                    GREATEST(COALESCE((SELECT MAX(id) FROM ${table}), 0),
                             nextval(pg_get_serial_sequence('${table}', 'id'))), true)`
            );
        }
        const { rows: dates } = await client.query(
            "SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date::text AS today"
        );
        const today = dates[0].today;
        let productsAdded = 0;
        let inventoryAdded = 0;
        let salesAdded = 0;
        const ids = [];
        for (const [index, [label, brand, category, price, stock, minimum, daily, sku]] of products.entries()) {
            const name = `[DEMO] ${label}`;
            const description = 'Synthetic testing data created by backend/scripts/seed-demo.js';
            let { rows } = await client.query(
                'SELECT id, price FROM products WHERE name = $1 AND description = $2', [name, description]
            );
            if (rows.length > 1) throw new Error(`Ambiguous demo product: ${name}`);
            if (!rows.length) {
                ({ rows } = await client.query(
                    `INSERT INTO products (name, brand, category, description, price, supplier, sku)
                     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, price`,
                    [name, brand, category, description, price, 'Demo Testing Supplier', sku]
                ));
                productsAdded++;
            }
            const product = rows[0];
            ids.push(product.id);
            const inventory = await client.query(
                `INSERT INTO inventory (product_id, quantity_in_stock, minimum_stock, last_restock_date)
                 VALUES ($1, $2, $3, $4::date - 7)
                 ON CONFLICT (product_id) DO NOTHING`, [product.id, stock, minimum, today]
            );
            inventoryAdded += inventory.rowCount;
            // Completed days only. Explicit daily observations support forecasting lags.
            const sales = await client.query(
                `WITH days AS (
                    SELECT $2::date - 180 + n AS sale_date, n,
                           CASE WHEN (n + $4::int) % 14 = 0 THEN 1 ELSE 0 END AS promo
                    FROM generate_series(0, 179) AS series(n)
                 ), quantities AS (
                    SELECT sale_date, promo,
                           GREATEST(0, $3::int + ((n * 7 + $4::int * 3) % 5) - 2
                             + CASE WHEN EXTRACT(ISODOW FROM sale_date) IN (6, 7) THEN 2 ELSE 0 END
                             + CASE WHEN n >= 150 THEN 1 ELSE 0 END + promo * 3) AS quantity
                    FROM days
                 )
                 INSERT INTO sales_history (product_id, sale_date, quantity_sold, total_amount, promotion_flag)
                 SELECT $1, q.sale_date, q.quantity, ROUND(q.quantity * $5::numeric, 2), q.promo
                 FROM quantities q
                 WHERE NOT EXISTS (
                     SELECT 1 FROM sales_history s WHERE s.product_id = $1 AND s.sale_date = q.sale_date
                 )`, [product.id, today, daily, index, product.price]
            );
            salesAdded += sales.rowCount;
        }
        const { rows: summary } = await client.query(
            `SELECT COUNT(*) AS sales_records, MIN(sale_date) AS first_sale, MAX(sale_date) AS last_sale
             FROM sales_history WHERE product_id = ANY($1::int[])`, [ids]
        );
        if (Number(summary[0].sales_records) < products.length * 180) {
            throw new Error('Demo sales verification failed');
        }
        await client.query('COMMIT');
        console.log(JSON.stringify({ productsAdded, inventoryAdded, salesAdded, demoProductIds: ids, ...summary[0] }, null, 2));
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

seed().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
