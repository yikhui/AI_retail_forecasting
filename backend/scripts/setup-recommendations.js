const db = require('../config/db');

async function setup() {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query(`ALTER TABLE forecast_results
            ALTER COLUMN predicted_demand TYPE NUMERIC,
            ALTER COLUMN suggested_reorder TYPE NUMERIC`);
        const { rows } = await client.query(`SELECT column_name, data_type
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'forecast_results'
              AND column_name IN ('predicted_demand', 'suggested_reorder')`);
        if (rows.length !== 2 || rows.some(row => row.data_type !== 'numeric')) {
            throw new Error('Forecast quantity schema verification failed');
        }
        await client.query('COMMIT');
        console.log('Recommendation decimal quantities verified.');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

setup().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
