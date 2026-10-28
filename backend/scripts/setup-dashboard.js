const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/db');

async function setup() {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '5s'");
        // Serialize setup with inventory writes while installing triggers and seeding the baseline.
        await client.query('LOCK TABLE public.inventory IN SHARE ROW EXCLUSIVE MODE');
        await client.query(fs.readFileSync(path.join(__dirname, '../../database/dashboard.sql'), 'utf8'));
        const { rows } = await client.query('SELECT COUNT(*) AS snapshots FROM public.inventory_snapshots');
        await client.query('COMMIT');
        console.log(`Dashboard tracking ready (${rows[0].snapshots} snapshots).`);
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally { client.release(); }
}
setup().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
