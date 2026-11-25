function advice(rows, stock) {
  if (!rows.length) return null;
  const policy = rows[0].replenishment_policy;
  const required = policy
    ? Number(policy.lead_time_days) + Number(policy.review_period_days)
    : rows.length;
  const complete =
    rows.length >= required &&
    rows
      .slice(0, required)
      .every(
        (row, index) =>
          Date.parse(row.forecast_date) ===
          Date.parse(rows[0].forecast_date) + index * 86400000,
      );
  const target =
    rows
      .slice(0, required)
      .reduce((sum, row) => sum + Number(row.predicted_demand), 0) +
    Number(policy?.safety_stock || 0);
  const position =
    Number(stock) +
    Number(policy?.on_order || 0) -
    Number(policy?.backorders || 0);
  return {
    current_stock: Number(stock),
    forecast_demand: rows.reduce(
      (sum, row) => sum + Number(row.predicted_demand),
      0,
    ),
    recommended_reorder: complete
      ? Math.max(0, Number((target - position).toFixed(4)))
      : null,
    coverage_complete: complete,
    policy: policy || "Remaining saved forecast demand minus current stock",
    advisory: true,
  };
}
async function recommendations(client) {
  const { rows } =
    await client.query(`SELECT f.*, COALESCE(i.quantity_in_stock,0) AS current_stock, p.sku, p.name
    FROM current_forecast_results f JOIN products p ON p.id=f.product_id LEFT JOIN inventory i ON i.product_id=f.product_id
    WHERE f.forecast_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
    ORDER BY f.product_id,f.forecast_date`);
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.product_id)) groups.set(row.product_id, []);
    groups.get(row.product_id).push(row);
  }
  return [...groups].map(([product_id, days]) => ({
    product_id,
    sku: days[0].sku,
    name: days[0].name,
    model: days[0].model_name,
    model_version: days[0].model_version,
    forecast_run_id: days[0].forecast_run_id,
    generated_at: days[0].created_at,
    ...advice(days, days[0].current_stock),
  }));
}
module.exports = { advice, recommendations };
