# Forecasting extension: inspection and implementation plan

> Historical inspection checkpoint. On 11 November 2026 the user chose option 1 (store-local identity) and authorized continuation. The original stop below records the initial finding; it is resolved under that documented assumption. Current methodology and measured results are in `docs/forecasting-experiments.md` and `docs/forecasting-results.md`. The source conflicts remain reported. The broken legacy Python environment is bypassed by the working project-local `.venv-forecast` environment.

## Status

Repository and actual local CSV inspected on 11 November 2026. Training is stopped at the Phase 2 data-quality gate. No forecasting module, saved model, application records, authentication, or database schema has been changed. The only additions are the reproducible audit and these reports. The original CSV is unchanged.

## Dataset findings

Source: `D:\Dataset\sales_data.csv` (6,346,402 bytes). SHA-256 and full results are in `profile.json`. This CSV's provenance and synthetic status cannot be confirmed from its contents; retain the source Kaggle URL/data card before making a provenance claim.

| Finding | Actual result |
| --- | --- |
| Records | 76,000 |
| Dates | 2022-01-01 through 2024-01-30; 760 distinct daily dates |
| Products / stores | 20 / 5 |
| SKU/store series | 100; each has 760 observations |
| Electronics records | 9,120 |
| Furniture records | 13,680 |
| Other categories | Clothing 12,160; Groceries 30,400; Toys 10,640 |
| Missing cells | 0 across all 16 columns |
| Exact duplicates / duplicate SKU-store-date keys | 0 / 0 |
| Invalid dates / invalid sales quantities | 0 / 0 |
| Zero-sales days | 406 of 76,000 (0.53421%) |
| Missing daily coverage | 0 within series spans and the full dataset span |
| Products with conflicting categories | All 20; affects all 76,000 records |
| SKU/store series with changing categories | 0 |
| Candidate Electronics + Furniture records | 22,800; not admitted for training |
| Records used for training | 0 |

Essential Date, Store ID, Product ID, Category and Units Sold columns exist. Inventory Level, Units Ordered, Price, Discount and Seasonality also exist. Promotion is a separate flag. There is no Holiday/Promotion, known holiday flag, or Demand Forecast column; there is a column named Demand. Do not infer that Demand is observed sales: Units Sold remains the only target. Preserve business columns in a future cleaned export but exclude unknown future values and Demand from predictors.

### Critical identity ambiguity and cleaning policy

Category is stable for each store/product series, but is **not a globally consistent Product ID attribute**. For example P0001 appears as Electronics for 760 records, Groceries for 2,280 records and Toys for 760 records. `product_category_conflicts.json` lists every affected product with per-category record counts. `sku_store_coverage.json` lists every store/product series with dates, observations, categories and coverage.

Current policy: stop before filtering/training. Excluding all ambiguous Product IDs leaves zero eligible records. No majority reassignment, manufactured identifiers, zero-filled gaps or replacement synthetic records are permitted. Consequently `dataset/processed/electronics_furniture_sales.csv` has deliberately not been written as a validated training dataset.

Corrective choices:

1. Obtain an authoritative product/category mapping or a corrected source with globally consistent product identities. This is preferred if Product ID is intended to identify the same physical item across stores.
2. Establish and document that Product ID is local to each store. Then use the existing `(Store ID, Product ID)` pair as the identity, preserve both raw identifiers, treat category as a store/product attribute, and filter complete series. This is technically supported by the observed series stability, but its semantic validity needs confirmation. It does not establish that identical Product IDs across stores represent the same item.

Neither policy has been silently applied. No model performance or winning model is available.

## Existing implementation and reusable code

| Area | Existing files and findings |
| --- | --- |
| Architecture | README describes React → Express (:5000) → FastAPI (:8000), with Supabase PostgreSQL. Preserve this architecture. |
| Authentication | `backend/config/auth.js`, `backend/middleware/authMiddleware.js`, `database/auth_sessions.sql`, `ai-service/main.py`: bcrypt/JWT/database-backed sessions; FastAPI verifies sessions through Express. This is application authentication, not Supabase Auth. |
| Training | `ai-service/train_model.py`: XGBoost pipeline, date-based 60/20/20 fit/calibration/test, TimeSeriesSplit tuning within fit dates, seasonal-naive MAE, Joblib atomic save, dependency metadata. Deployment refits all dates after evaluation. |
| Features | `ai-service/preprocess.py`: product-only grouping, brand/category encoding, date features, lag 1/7/14, shifted rolling mean 7/28. No store key. Inventory feature is generally missing during training; recursive prediction decrements stock. Benchmark features must exclude inventory and unknown future covariates. |
| Forecasting | `ai-service/predict.py`: recursive 1–90-day forecasts, approximate intervals, cold-start output, single `model.pkl`, artifact version check. Preserve operational compatibility; use explicit benchmark eligibility. |
| Evaluation limitation | Existing reported metrics are one-day-ahead with preceding observed sales; do not reuse them as recursive 7/30-day benchmark results. |
| AI API | `ai-service/main.py`: `/train`, `/metrics`, `/predict`, `/health`, `/sales-history/{product_id}`; synchronous handlers; numeric operational product IDs. |
| API gateway/storage | `backend/routes/forecastRoutes.js`, `backend/controllers/forecastController.js`: protected `/api/forecast/*`; Admin-only training; proxies AI; persists daily forecasts transactionally. Current prediction replaces future operational forecasts for a product. |
| Database | `database/schema.sql`, `product_skus.sql`, `dashboard.sql`, `auth_sessions.sql`, `user_management.sql`, setup scripts: operational products/inventory/sales/forecast_results, stock snapshots, RLS enabled, browser roles denied access. No stores or benchmark experiment tables; forecast product IDs reference integer operational products. Kaggle P0001 etc. cannot be inserted as operational IDs. |
| Replenishment | `ai-service/predict.py`, `frontend/src/pages/Recommendations.jsx`, `backend/scripts/setup-recommendations.js`: decimal shortfall `max(forecast total − current stock, 0)`. No lead-time, review-period, safety-stock, incoming-stock or backorder policy. |
| Frontend | `frontend/src/pages/Forecasting.jsx`, `Dashboard.jsx`, `Recommendations.jsx`, `App.jsx`, `components/Layout.jsx`: existing forecasting, saved forecast charts, inventory/sales dashboard, protected navigation. Uses Recharts, not Chart.js. |
| Sales imports | `backend/utils/salesCsv.js`, upload middleware and sales controller: strict UTF-8 CSV parser, six-column operational format, SKU or integer product ID, valid dates/quantities/promotions, duplicate rejection and transactional validation. Dataset audit reuses parser/date validator without importing benchmark rows. |
| Dependencies | Python requirements/lock include pandas, NumPy, sklearn, XGBoost, Joblib, FastAPI, psycopg, dotenv; no Prophet. Frontend package has Recharts, no Chart.js. |
| Tests | Python unittest in `ai-service/test_forecasting.py`; Node test runner in `backend/tests/`; frontend ESLint and Vite build. Existing forecasting tests intentionally use synthetic fixtures; these must remain separate from the benchmark. |

No XGBoost-only prohibition was found in the README; it describes the current single-model implementation. Revise that description when additional models exist.

## Planned implementation after resolving dataset identity

1. **Dataset validation:** add `ai-service/benchmark/dataset.py`, `config.py` and `ai-service/test_benchmark_dataset.py`; modify `ai-service/.env.example` to document `FORECAST_DATASET_PATH`; load configuration in the AI service, validate essential columns and identity policy before processing. Retain source fingerprint and reports, normalize Electronics/Furniture labels, and write the cleaned CSV only after passing the gate. Never load operational sales as benchmark fallback.
2. **Shared pipeline:** add `ai-service/benchmark/features.py`, `evaluation.py`, `experiment.py`; add calendar features, requested lags/shifted rolling statistics, stable product/store/category encoding and calendar splits. Keep operational preprocessing compatible. Use identical complete 7/30-day origins and eligible observations for all models and seasonal naive. Select manageable candidate configurations using expanding validation origins; evaluate the untouched test partition once. Undefined WAPE/R² must be JSON null with an explanation.
3. **Models and persistence:** add `ai-service/benchmark/models.py`, `artifacts.py`; reuse estimator and atomic save conventions from `train_model.py`, retain legacy `model.pkl`. Share recursive tree forecast logic; fit/cache Prophet only for eligible store/product series, yearly seasonality only with sufficient history. Version features/configuration/artifacts, record seeds, durations, dependency versions, split dates and data fingerprint. Modify `ai-service/requirements.txt` and lock to include Prophet after verifying package compatibility.
4. **API:** extend `ai-service/main.py`, `backend/controllers/forecastController.js`, `backend/routes/forecastRoutes.js`. Preserve legacy operational response shapes and distinguish benchmark source/string identifiers from operational integer IDs. Add metrics/compare routes, explicit validation-based auto selection, eligibility explanations, and background training job status. Keep Admin-only training and session validation. Prevent benchmark results from entering the existing operational forecast persistence path.
5. **Database:** add an additive `database/forecasting_experiments.sql` migration after finalizing the source contract: experiment/model metadata, evaluations and benchmark prediction observations with external product/store text identifiers. Keep artifacts server-side. Reuse operational `forecast_results` with additive model metadata only for explicitly mapped operational forecasts. Apply existing RLS/privileged-server access policy; preserve current product foreign keys and records. No automatic database writes during this inspection.
6. **Analytics:** add `frontend/src/pages/ModelAnalytics.jsx` and a small Chart.js component layer; modify `App.jsx`, `components/Layout.jsx`, frontend package/lock and relevant Forecasting controls. Add overview, actual metrics table, five requested charts and product/store/category/horizon/model filters. Label historical actuals, backtest predictions and future forecasts distinctly. Empty states explain untrained/ineligible status; no fabricated metrics. Preserve Recharts pages and existing dashboards.
7. **Replenishment:** extend `ai-service/predict.py` through a reusable replenishment policy helper and `frontend/src/pages/Recommendations.jsx`. Compute lead-time + review-period demand, safety stock and inventory position using identical stock assumptions for model comparisons. If required coverage exceeds the supported horizon, explicitly reject unsupported requests rather than under-cover the lead time. Keep benchmark stock scenarios separate; require an explicit operational mapping before using a benchmark forecast for real purchasing. Label assumed supplier values and lack of supplier-outcome validation.
8. **Verification/docs:** extend `ai-service/test_forecasting.py` and add meaningful benchmark model, recursive leakage, API and persistence tests; extend `backend/tests/recommendations.test.js` and forecast proxy tests; check frontend actual-result rendering. Update README and add `docs/forecasting-experiments.md` with methodology, cleaning decision, limitations and reproduction. Run existing regressions, new tests, lint and build; then save measured results and dashboard evidence.

Provisional common calendar ranges (not used yet): training 2022-01-01–2023-06-16 (532 days), validation 2023-06-17–2023-10-08 (114 days), test 2023-10-09–2024-01-30 (114 days). Evaluation must use origins whose complete horizons fit their own partition; observed pre-origin history is allowed, future actuals within an origin are not.

## Reproduction and verification

From the repository root in PowerShell:

```powershell
$env:FORECAST_DATASET_PATH = 'D:\Dataset\sales_data.csv'
node dataset/profile_dataset.cjs
```

The audit saves `profile.json`, `product_category_conflicts.json` and `sku_store_coverage.json`. Exit code 2 indicates a data-quality training block; 1 indicates an input/execution error. It uses the existing strict CSV parser and no new dependencies. It never trains or modifies the source. The present reports show a data-quality block as intended.

Python verification is separately blocked: `python` is unavailable on PATH, and `ai-service/venv/Scripts/python.exe` points to the missing `C:\Users\HUAWEI\AppData\Local\Programs\Python\Python312\python.exe`. Repair/recreate the Python environment before model tests or training. No training, validation, test metrics, model winner, cleaned training export or analytics dashboard has been produced in this stopped phase.
