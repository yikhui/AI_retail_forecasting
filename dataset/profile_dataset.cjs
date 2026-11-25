const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { parseCsv, validDate } = require("../backend/utils/salesCsv");

const source =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ||
  process.env.FORECAST_DATASET_PATH;
const storeLocal =
  process.argv.includes("--store-local") ||
  process.env.FORECAST_IDENTITY_POLICY === "store_local";
if (!source || !fs.existsSync(source) || !fs.statSync(source).isFile()) {
  console.error(
    "Dataset file not found. Set FORECAST_DATASET_PATH or pass a CSV path. No dummy fallback.",
  );
  process.exit(1);
}
const raw = fs.readFileSync(source);
const [headers, ...values] = parseCsv(raw.toString("utf8"));
if (
  new Set(headers).size !== headers.length ||
  values.some((row) => row.length !== headers.length)
) {
  throw new Error("Duplicate headers or malformed CSV row widths");
}
const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases = {
  date: ["date", "sale_date"],
  product: ["product id", "product_id"],
  store: ["store id", "store_id"],
  category: ["category", "product category"],
  sales: ["units sold", "quantity sold"],
};
const resolved = Object.fromEntries(
  Object.entries(aliases).map(([key, names]) => [
    key,
    headers.find((h) => names.map(normalize).includes(normalize(h))),
  ]),
);
const missingEssential = Object.keys(resolved).filter((key) => !resolved[key]);
if (missingEssential.length)
  throw new Error(`Missing essential columns: ${missingEssential.join(", ")}`);
const rows = values.map((row) =>
  Object.fromEntries(headers.map((h, i) => [h, row[i]])),
);
const categories = {},
  products = new Map(),
  series = new Map(),
  keys = new Map(),
  exact = new Set();
const missing = Object.fromEntries(headers.map((h) => [h, 0]));
let invalidDates = 0,
  invalidSales = 0,
  zero = 0,
  candidate = 0,
  duplicates = 0;
const dates = new Set(),
  stores = new Set();
const allowed = new Set(["electronics", "furniture"]);
for (const row of rows) {
  for (const h of headers) if (!row[h]) missing[h]++;
  const date = row[resolved.date],
    product = row[resolved.product],
    store = row[resolved.store];
  const category = row[resolved.category].trim().toLowerCase();
  categories[category] = (categories[category] || 0) + 1;
  candidate += Number(allowed.has(category));
  const mapping = products.get(product) || {};
  mapping[category] = (mapping[category] || 0) + 1;
  products.set(product, mapping);
  stores.add(store);
  const key = JSON.stringify([product, store, date]);
  keys.set(key, (keys.get(key) || 0) + 1);
  const exactKey = JSON.stringify(headers.map((h) => row[h]));
  duplicates += Number(exact.has(exactKey));
  exact.add(exactKey);
  const seriesKey = JSON.stringify([product, store]);
  const item = series.get(seriesKey) || {
    product_id: product,
    store_id: store,
    observations: 0,
    dates: new Set(),
    categories: new Set(),
  };
  item.observations++;
  item.categories.add(category);
  if (validDate(date)) {
    dates.add(date);
    item.dates.add(date);
  } else invalidDates++;
  series.set(seriesKey, item);
  const quantity = Number(row[resolved.sales]);
  if (
    !row[resolved.sales] ||
    !Number.isFinite(quantity) ||
    quantity < 0 ||
    !Number.isInteger(quantity)
  )
    invalidSales++;
  else if (quantity === 0) zero++;
}
const orderedDates = [...dates].sort();
const span = (start, end) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
const globalSpan = orderedDates.length
  ? span(orderedDates[0], orderedDates.at(-1))
  : 0;
const conflicts = [...products]
  .filter(([, counts]) => Object.keys(counts).length > 1)
  .map(([product_id, category_records]) => ({
    product_id,
    category_records,
    affected_records: Object.values(category_records).reduce(
      (a, b) => a + b,
      0,
    ),
  }));
const conflictIds = new Set(conflicts.map((item) => item.product_id));
const perSeries = [...series.values()].map((item) => {
  const days = [...item.dates].sort();
  const observedSpan = days.length ? span(days[0], days.at(-1)) : 0;
  return {
    product_id: item.product_id,
    store_id: item.store_id,
    observations: item.observations,
    distinct_dates: days.length,
    start: days[0] || null,
    end: days.at(-1) || null,
    categories: [...item.categories].sort(),
    missing_dates_within_series_span: observedSpan - days.length,
    missing_dates_within_dataset_span: globalSpan - days.length,
  };
});
const reliableRows = rows.filter(
  (row) =>
    allowed.has(row[resolved.category].toLowerCase()) &&
    (storeLocal || !conflictIds.has(row[resolved.product])),
).length;
const blocking = [];
if (conflicts.length && !storeLocal)
  blocking.push(
    "Product IDs have inconsistent categories. Authoritative product/category mapping or documented store-local identity policy required.",
  );
if (perSeries.some((s) => s.categories.length > 1))
  blocking.push(
    "Categories change within a product/store series. Correct the source before training.",
  );
if (
  invalidDates ||
  invalidSales ||
  Object.values(missing).some(
    (n, i) => n && Object.values(resolved).includes(headers[i]),
  )
)
  blocking.push(
    "Invalid or missing essential values require an explicit cleaning policy.",
  );
if ([...keys.values()].some((n) => n > 1))
  blocking.push(
    "Duplicate product/store/date keys require an explicit resolution policy.",
  );
const summary = {
  source: path.resolve(source),
  sha256: crypto.createHash("sha256").update(raw).digest("hex"),
  total_records: rows.length,
  columns: headers,
  essential_columns: resolved,
  expected_optional_columns_missing: [
    "Demand Forecast",
    "Holiday/Promotion",
  ].filter((h) => !headers.includes(h)),
  optional_notes:
    "Promotion is present separately; no known holiday flag. Demand is not assumed equivalent to Demand Forecast and must not be a predictor or target. Source provenance/synthetic status cannot be established from this CSV alone.",
  date_range: {
    start: orderedDates[0],
    end: orderedDates.at(-1),
    distinct_dates: dates.size,
  },
  stores: stores.size,
  products: products.size,
  category_records: categories,
  missing_values: missing,
  exact_duplicate_records: duplicates,
  duplicate_sku_store_date_records: [...keys.values()].reduce(
    (a, n) => a + n - 1,
    0,
  ),
  invalid_dates: invalidDates,
  invalid_sales_quantities: invalidSales,
  zero_sales_records: zero,
  zero_sales_percent: (zero / rows.length) * 100,
  sku_store_series: perSeries.length,
  observations_per_series: {
    min: Math.min(...perSeries.map((s) => s.observations)),
    max: Math.max(...perSeries.map((s) => s.observations)),
  },
  missing_dates_within_series_span: perSeries.reduce(
    (a, s) => a + s.missing_dates_within_series_span,
    0,
  ),
  missing_dates_within_dataset_span: perSeries.reduce(
    (a, s) => a + s.missing_dates_within_dataset_span,
    0,
  ),
  inconsistent_products: conflicts.length,
  affected_records: conflicts.reduce((a, s) => a + s.affected_records, 0),
  inconsistent_sku_store_series: perSeries.filter(
    (s) => s.categories.length > 1,
  ).length,
  candidate_electronics_furniture_records: candidate,
  reliable_electronics_furniture_records: reliableRows,
  training_status: blocking.length ? "blocked" : "not_started",
  blocking_reasons: blocking,
  identity_policy: storeLocal
    ? "store_local (user authorized 2026-11-11)"
    : "global",
  cleaning_policy: storeLocal
    ? "Preserve raw product/store IDs as composite identity; category must be constant within each pair. Cross-store conflicts remain reported. Filter complete Electronics/Furniture series."
    : "Stop on inconsistent product categories before filtering; preserve original CSV.",
  tentative_calendar_split:
    orderedDates.length >= 60
      ? {
          training: [
            orderedDates[0],
            orderedDates[Math.floor(dates.size * 0.7) - 1],
          ],
          validation: [
            orderedDates[Math.floor(dates.size * 0.7)],
            orderedDates[Math.floor(dates.size * 0.85) - 1],
          ],
          testing: [
            orderedDates[Math.floor(dates.size * 0.85)],
            orderedDates.at(-1),
          ],
          status: "Proposed only; not used for training",
        }
      : null,
};
const output = path.join(__dirname, "reports");
fs.mkdirSync(output, { recursive: true });
for (const [name, data] of Object.entries({
  profile: summary,
  product_category_conflicts: conflicts,
  sku_store_coverage: perSeries,
})) {
  fs.writeFileSync(
    path.join(output, `${name}.json`),
    JSON.stringify(data, null, 2) + "\n",
  );
}
console.log(JSON.stringify(summary, null, 2));
process.exitCode = blocking.length ? 2 : 0;
