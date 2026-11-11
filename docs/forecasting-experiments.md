# Forecasting experiment methodology and operations

## Current application workflow

AI Model Analytics trains and evaluates XGBoost, Random Forest and Prophet. Forecating uses the latest completed run: select a trained model (or validation-based automatic selection), a store/product pair, and a 7/30-day horizon. Enter scenario stock and optional supplier policy. Recent history comes from the trained run snapshot through GET /api/forecast/models/series?product_id=...&store_id=...&run_id=.... Prediction requests also include run_id; if a new run has been published, reload before forecasting. Missing run IDs remain supported by the API for compatibility.

This workflow does not read or write operational inventory/sales/forecast tables. Changing the source CSV requires retraining; existing artifacts remain tied to their saved snapshot. Stock values are user assumptions, not historical CSV inventory. The old operational-model UI section has been removed; legacy API contracts remain supported. Older screenshots below predate this page split.

## Data and identity

Use the original user-supplied CSV through `FORECAST_DATASET_PATH`. Relative paths resolve against `ai-service`, independent of working directory. No default dummy dataset is permitted. The source remains unchanged. Keep the Kaggle URL/data card with future research submissions; the CSV's contents alone cannot establish provenance or whether its generator is synthetic.

The original audit found globally conflicting categories for all 20 Product IDs, affecting all 76,000 records. The user approved a store-local identity policy on 11 November 2026. The identity is the existing pair `(Store ID, Product ID)`, and raw identifiers are preserved. Category must be constant within this pair. No majority-category assignment or new product identifier is generated. The distinction matters: matching Product IDs across stores are not claimed to be the same physical item.

Both validators retain cross-store conflict reports. The Python AI-service gate validates essential columns, missing identifiers, calendar dates, finite nonnegative whole sales quantities and duplicate keys before filtering. Exact duplicate records may be removed and their count recorded; conflicting daily records stop training. Nonessential missing values are retained in the export and excluded from model inputs. Category labels are trimmed and matched case-insensitively; only canonical `Electronics` and `Furniture` series remain. Category changes within a pair stop training. Missing daily sales stay unknown rather than being imputed as zero.

Outputs:

- `dataset/reports/profile.json`: complete raw-data profile and identity policy.
- `dataset/reports/product_category_conflicts.json`: affected IDs and record counts per category.
- `dataset/reports/sku_store_coverage.json`: observations, categories and missing-day coverage for each pair.
- `dataset/reports/cleaning_report.json`: Python gate, fingerprint, retained columns and filtered counts.
- `dataset/processed/electronics_furniture_sales.csv`: 22,800 validated rows, retaining the business columns. This generated data file is ignored by Git.

## Features, models and leakage prevention

Both tree regressors use an identical sklearn preprocessor and calendar features (weekday, day, month, ISO week, weekend), lags 1/7/14/28, shifted rolling means 7/14/28 and population standard deviations 7/14. Store ID, Product ID and Category are one-hot encoded consistently with unknown handling. Numeric imputation is fitted only on data available at each fit origin. Initial warm-up features can be missing and use the fitted median.

There is no known holiday calendar in the CSV. No future prices/promotions are supplied to this experiment, so these are excluded along with Inventory Level, Units Ordered, Demand and any Demand Forecast column. Retaining a source column in the export does not make it a predictor. Units Sold is the sole target.

XGBoost retains the existing estimator/library and Joblib atomic-save convention in an isolated pipeline. Random Forest uses the same records/features. Each uses two manageable candidate configurations (the specified initial settings and a simpler alternative), seed 42 and two estimator threads. These candidates are a limited search, not evidence of globally optimal hyperparameters.

Prophet fits only eligible product/store series. It uses weekly additive seasonality, no daily seasonality, interval width 0.95, seed 42, and candidate changepoint scales 0.05/0.01. Yearly seasonality is enabled only with at least 730 days of historical span. Uncertainty simulation is disabled because this benchmark does not evaluate intervals. Prophet models use its JSON serializer; tree models use trusted server-local Joblib artifacts. Loading untrusted pickle files is unsupported.

Trees recursively generate each future day and update lag histories with previous predictions. Neither trees nor the repeated-week seasonal-naive baseline use actual sales inside a forecast horizon. All evaluated and user-facing unit predictions are clipped to zero; Prophet errors are calculated on these clipped values. Future actuals are used only to score completed forecasts. The legacy XGBoost page and its one-step interval methodology remain unchanged.

## Splits, tuning and fair comparison

The common 70/15/15 calendar split has 532 training days, 114 validation days and 114 testing days. All series share boundaries. A minimum of 200 distinct dates is enforced; shorter datasets fail with an explicit message instead of silently changing methodology. Minimum series history defaults to 90 observations and minimum daily coverage to 0.95; configure `FORECAST_MIN_HISTORY` and `FORECAST_MIN_COVERAGE` to change future experiments. The 28 recent lag dates and all 30 target dates must exist at every common evaluation origin.

Two nonoverlapping 30-day windows are used in each held-out partition. Their origins are the partition's first date and date offset `floor((partition length - 30)/2)`. Thus the current validation origins are 2023-06-17 and 2023-07-29; test origins are 2023-10-09 and 2023-11-20. These are limited backtests, not complete evaluation of every held-out date. Expanding-origin fits include only observations strictly before each origin. Earlier observed test sales may enter the second test-origin history as they would at that later real forecast origin; hyperparameters are already locked.

Candidate parameters minimize pooled validation MAE across both origins and horizons. The 7-day observations also appear in the 30-day horizon, so pooled overall metrics give the first week double weight. Horizon-specific metrics avoid that mixing. Final test labels do not select parameters, features or models. Deployment artifacts are subsequently refitted using all available historical data; reported backtest scores remain attached to the historical origin fits, not that deployment refit.

All compared models and seasonal naive share the exact same eligible identities, origins, dates and actuals. A model failure aborts publication of a new run rather than publishing an unequal comparison. The previous complete run stays available. Successful reports include eligible/success/failed/skipped counts and timing metadata. Failed jobs retain their status and error; partially fitted artifacts are not selected by `latest.json`.

MAE is the primary metric. RMSE, WAPE in percent, R² and observation counts are reported overall, by horizon, by category/horizon and by SKU/store/horizon for validation and testing. WAPE is null when actual demand sums to zero. R² is null for constant actuals or fewer than two observations. Negative R² is retained. Timing includes validation candidates, final test fits and deployment refit, and is affected by hardware load. The baseline needs no fitting.

Global best model uses lowest pooled validation MAE. `auto` prediction chooses lowest validation MAE specifically for the requested product/store and horizon among the models trained in the latest run. Test scores never override this choice. Models omitted from a run are disabled with a reason. Ineligible series have explicit reasons rather than fabricated forecasts or undisclosed fallbacks.

## API and storage

Use the existing authenticated Express `/api/forecast` gateway. FastAPI paths omit that prefix. Both roles can read/generate results; only Admins can train. Existing empty operational training requests still call the legacy database-sales XGBoost trainer. Benchmark training explicitly requires `source=benchmark`.

```json
POST /api/forecast/train
{"source":"benchmark","models":["xgboost","random_forest","prophet"]}
```

This returns HTTP 202 with a job under `data`. Poll `GET /api/forecast/models/jobs/{job_id}` until `completed` or `failed`. Keep one AI service worker: the current queue/lock is in-process. Queued/running saved job records are reported as interrupted after restart. A second concurrent API job gets HTTP 409. This is a local application queue, not a distributed task system.

- `GET /api/forecast/models/dataset`: validate the configured source and return the filtered profile.
- `GET /api/forecast/models/metrics`: latest complete report, measured evaluations, series eligibility and reproducibility metadata.
- `GET /api/forecast/models/compare?product_id=P0001&store_id=S001&category=Electronics&horizon=7&partition=testing`: measured filtered results. Optional model filter supports all three models and seasonal naive. Chart observations represent one series/origin, explicitly labeled.

```json
POST /api/forecast/predict
{"source":"benchmark","product_id":"P0001","store_id":"S001","model":"auto","horizon":7}
```

Supported models are `xgboost`, `random_forest`, `prophet`, `auto`. Horizons are 7/30. A store identifier also routes a request to the benchmark contract; it never reaches operational integer-ID forecast persistence. The response includes model/version, fingerprint, dates, nonnegative daily/total demand, timings, metadata, eligibility, timestamp and limitations. Forecast dates start the day after that series' last dataset observation (2024-01-31 in this run). These are historical dataset continuations, not current-calendar sales forecasts. No calibrated multi-step bounds are claimed.

Versioned run directories contain `report.json`, `history.csv`, `predictions.csv`, generated `forecasts/*.json`, tree pipelines and per-series Prophet JSON. The latest pointer is published atomically only after a complete run. Feature version/list and dataset fingerprint are checked against tree artifacts; experiment feature compatibility is checked for every model. Model binaries and data snapshots are intentionally ignored by Git. `benchmark.export_results` writes a reviewable full metrics report and measured Markdown tables; it does not invent missing results.

The additive `database/forecasting_experiments.sql` and `backend/scripts/setup-forecasting-experiments.js` store experiment/model/evaluation metadata in Supabase PostgreSQL without changing operational records. RLS is enabled and grants are revoked from PUBLIC/anon/authenticated, matching the existing privileged-server access model. Database-backed app sessions and role checks remain unchanged. Model files and detailed daily observations stay server-side. No operational table has been repurposed for external Kaggle IDs.

`python -m benchmark.persistence` transactionally synchronizes the latest completed run and can be repeated. Set `FORECAST_PERSIST_DB=true` for automatic API-job synchronization. On sync failure the valid local run stays available and the job reports a warning. Local metrics/compare endpoints read the versioned report files; database synchronization is a metadata copy, not a requirement for serving those results.

## Replenishment

The shared helper `ai-service/replenishment.py` implements:

```text
Reorder point = demand during lead time + safety stock
Target stock = demand during lead time + review period + safety stock
Inventory position = current stock + incoming stock - backorders
Suggested order = max(target stock - inventory position, 0)
```

The entire lead-time + review-period horizon must be covered; unsupported coverage is rejected. Benchmark scenarios support at most 30 days; choose the 30-day horizon when seven days cannot cover the policy. For example, a 10-day lead time plus a 7-day review period needs at least 17 daily predictions. Inventory position may be negative when backorders exceed stock and incoming supply. Order quantities retain decimals, matching existing forecast quantities; supplier pack-size rounding is outside this policy.

To compare models, `POST /api/forecast/models/replenishment/compare` accepts the same benchmark prediction request plus:

```json
"replenishment": {
  "current_stock": 20,
  "lead_time_days": 10,
  "review_period_days": 7,
  "safety_stock": 5,
  "on_order": 30,
  "backorders": 2
}
```

Use `horizon:30` with that example. Every trained model receives the same entered policy. These fields are scenario assumptions; Kaggle inventory and supplier lead times are not substituted. No operational stock is updated and supplier outcomes have not been validated.

Legacy operational prediction requests can opt into the same helper; the Recommendations page has been removed. Forecating now uses the dataset three-model workflow described above. The AI service reads current stock from the operational database and overrides any client-supplied current stock. Incoming stock/backorders/lead times/safety stock are explicitly entered assumptions because the current schema lacks those fields. Without the optional policy, the original shortfall calculation is preserved. Benchmark models are not automatically transferred to operational product IDs; a verified mapping and operational retraining would be required before that use.

## Checks and UI evidence

From the repository root:

```powershell
.\.venv-forecast\Scripts\python.exe -m unittest discover -s ai-service -v
node --test backend/tests/*.test.js
npm.cmd run lint --prefix frontend
npm.cmd run build --prefix frontend
```

Python tests cover strict CSV validation, identity/category consistency, duplicate policies, date splits, missing days, past-only rolling features, recursive future-label invariance, all three model fits, saved model predictions, fair observations, validation-based selection, replenishment, API contracts and authentication/Admin guards. Small deterministic unit fixtures are labeled as tests; they are never used for benchmark performance reports. Actual artifact/API integration tests skip when no completed real run exists.

Browser checks use headless Chrome with local preview authentication stubs and **actual AI-service experiment results**. They do not bypass production authorization. Backend/FastAPI authorization is tested separately. Screenshots are in `docs/screenshots/`; the dashboard includes five Chart.js charts, real metrics, filters, forecast controls and stock scenarios. Browser evidence is local UI verification, not a claim that a real signed-in user workflow was exercised end to end.

References used for integration: [Prophet installation](https://facebook.github.io/prophet/docs/installation.html) and [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security). The dataset source URL is still needed to verify provenance.
