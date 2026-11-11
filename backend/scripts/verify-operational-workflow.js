// Publish one genuine saved operational forecast from the read-only AI verifier,
// then verify actual Dashboard, Reports and dynamic advice against Supabase.
// No stock or sales records are written. Run the Python verifier immediately first.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const db = require('../config/db');
const axios = require('axios');
const forecastController = require('../controllers/forecastController');
const { getDashboard } = require('../controllers/dashboardController');
const { getReport } = require('../controllers/reportController');
const { recommendations } = require('../utils/forecastAdvice');
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, set() { return this; }, json(body) { this.body = body; return this; } });

async function main() {
  const previewPath = path.join(__dirname, '../../.tools/operational-preview.json');
  if (Date.now() - fs.statSync(previewPath).mtimeMs > 15 * 60 * 1000) throw new Error('Run ai-service/verify_operational.py first; predictions must be fresh');
  const preview = JSON.parse(fs.readFileSync(previewPath, 'utf8'));
  const generated = preview.result.comparisons.find(row => row.model === preview.report.best_model);
  const counts = async () => (await db.query('SELECT (SELECT COUNT(*) FROM sales_history) AS sales, (SELECT SUM(quantity_in_stock) FROM inventory) AS stock')).rows[0];
  const before = await counts();
  const original = axios.post;
  try {
    // Preserve real AI inference output while invoking the normal persistence controller.
    axios.post = async () => ({ data: structuredClone(generated) });
    const saved = response();
    await forecastController.operationalPredict({ body: { product_id: generated.product_id, horizon_days: 7 }, headers: {} }, saved);
    assert.equal(saved.code, 200, JSON.stringify(saved.body));
    const report = response(); await getReport({ params: { type: 'forecast' }, query: {} }, report);
    assert.equal(report.code, 200);
    const rows = report.body.rows.filter(row => row.forecast_run_id === saved.body.data.forecast_run_id);
    assert.equal(rows.length, 7); assert.ok(rows.every(row => row.model_version === generated.model_version));
    const dashboard = response(); await getDashboard({ query: {} }, dashboard);
    assert.equal(dashboard.code, 200); assert.ok(dashboard.body.summary.forecast_products > 0);
    const advice = (await recommendations(db)).find(row => row.product_id === generated.product_id);
    assert.ok(advice); assert.equal(advice.forecast_run_id, saved.body.data.forecast_run_id);
    assert.equal(advice.current_stock, generated.current_stock);
    assert.equal(advice.recommended_reorder, generated.recommended_reorder);
    assert.deepEqual(await counts(), before);
    console.log(JSON.stringify({ status: 'passed', published_forecast_run: saved.body.data.forecast_run_id, days: 7,
      model: generated.model, model_version: generated.model_version, dashboard: 'verified', reports: 'verified',
      recommendations: 'verified', stock_and_sales: 'unchanged' }));
  } finally { axios.post = original; }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
