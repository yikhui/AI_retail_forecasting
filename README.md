# Retail AI Forecasting

## Dummy inventory and sales data

Run `node backend/scripts/seed-demo.js` from the project root using the database configured in `backend/.env`.
This adds 12 `[DEMO]` products in Electrical and Furniture, 12 inventory balances
(including low and zero stock), and 180 completed days of daily sales per product.
Sales include weekend variation, promotions, and recent demand growth; revenue uses each product's price.
Existing products and records are preserved. Reruns skip existing demo inventory and product/date sales;
on later dates they add newly completed sales days. All data writes run in one transaction.
The script also advances identity sequences when imported IDs are ahead of them.
These records are synthetic and are intended only for testing.

A retail inventory and demand forecasting application built with React/Vite, an Express API, a Python FastAPI/XGBoost service, and Supabase PostgreSQL.

## Current project progress

Last reviewed: **28 October 2026**. This summary reflects the current working-tree implementation, including uncommitted changes. See each module's verification notes for remaining live-service and browser validation.

| Area | Status | Current implementation |
| --- | --- | --- |
| Authentication and authorization | Implemented | Bcrypt password verification, one-day JWTs, PostgreSQL-backed sessions, session restoration, logout/revocation, cross-tab logout, and current database role checks. Admin and Store Manager routes are protected in both the frontend and API. |
| Inventory management | Implemented; automated validation passed, live validation pending | Product creation, editing, Admin-only deletion, product image uploads, stock/minimum-stock/restock fields, search, category/price/supplier filters, pagination, and CSV export of the currently displayed products. Product and inventory writes use database transactions. |
| Module 3: Sales management | Implemented; live validation pending | CSV upload, validation without saving, atomic historical imports, row-level errors, duplicate protection, and paginated sales records with product/date filters. Accessible to Admin and Store Manager. Automated checks pass; configured database connection timed out. |
| Module 6: Dashboard | Implemented; SQL/live API validation passed, browser validation pending | Seven database-backed widgets, Forecast vs Actual, Sales Trend, and Inventory Trend charts; 7/30/90-day filters, refresh, loading/error/empty states, and accessible chart tables. Inventory snapshots start on setup. |
| Demand forecasting | Module 4 implemented; live validation pending | XGBoost regression, shared preprocessing, chronological tuning/evaluation, empirical prediction bounds, saved model.pkl pipeline, MAE/RMSE/R2, recursive daily forecasts, and reorder suggestions. Existing Admin training and forecasting UI/API use the new pipeline. Bundled model uses synthetic demo data. |
| Module 5: Inventory recommendations | Implemented; automated validation passed, live forecasting/browser validation pending | Recommendations page for Admin and Store Manager, product selection, 1–90 day forecasts, and Product / Current Stock / Forecast Demand / Recommended Quantity output. Reorder quantity is the positive demand-minus-stock shortfall, preserving decimals. Database quantity update applied and verified. |
| Database migration | Implemented in code | Both servers use Supabase PostgreSQL instead of MySQL. Schema, demo products/inventory/sales seeds, session migration, TLS configuration, database verification, and account creation scripts are present. |
| Profile images | Implemented | Authenticated profile image upload and local backend file serving. Product images also use local uploads. |
| Additional modules | Pending | Separate Products, Reports, Users, and Settings navigation entries are disabled placeholders. Product management is currently available through Inventory. |

### Current architecture

- `frontend/`: React 19, React Router, Vite, Tailwind CSS, and Recharts; login, dashboard, inventory, sales, forecasting, and recommendations pages.
- `backend/`: Express APIs for authentication, products/inventory, sales, and forecasting; PostgreSQL access, JWT/session validation, and Multer uploads. Default port: `5000`.
- `ai-service/`: FastAPI, pandas, scikit-learn, and XGBoost; training and prediction with authentication delegated to the backend. Default port: `8000`.
- `database/`: PostgreSQL schema, demo seeds, and an additive authentication-session setup script.

### Remaining work and known limitations

- Verify the complete login, inventory, training, prediction, recommendations, and logout flows with the live Supabase database and all three services running. Module 5 browser interaction and live forecasting remain unverified. A deployed, production-ready system has not been established by this documentation review.
- Verify the dashboard layout and interactions in the browser. Inventory history begins at snapshot setup; earlier balances cannot be reconstructed. Reports remains a separate pending module.
- Validate the new sales upload/import flow with the live database and browser, then implement the remaining navigation modules.
- Forecast evaluation now uses chronological dates and past-only features. Validate on representative real sales before relying on accuracy; bundled metrics/model use synthetic demo data. Multi-day intervals are approximate, and historical inventory snapshots are unavailable in the current database.
- Inventory CSV export covers the currently displayed page; the forecasting product selector loads at most 100 products.
- Prepare deployment configuration: frontend API URLs and uploaded-image URLs currently reference localhost, uploads and model artifacts are stored locally, and Supabase Auth/Storage migrations remain future work.

### Verification status

On **14 October 2026**, `node --test tests/auth.test.js tests/sales.test.js` passed **10 tests**, covering authentication and the new Sales module with a simulated database and local HTTP requests. The frontend production build and Sales page ESLint check passed. The build reports a large JavaScript chunk warning. A read-only live sales-schema query failed with a connection timeout; no live records were imported. Browser interaction and Python model execution were not performed.

## Setup and implementation notes

## Module 6: Dashboard

Implemented on **28 October 2026**. Open `/dashboard` as Admin or Store Manager. All widgets use the authenticated `GET /api/dashboard?days=7|30|90` endpoint, with a consistent read-only PostgreSQL transaction; no AI service is required to view saved forecasts.

- **Total Products** counts the entire catalog, and **Current Inventory** sums current units without pagination.
- **Monthly Sales** shows stored revenue in RM and units for the current calendar month to date. Imported revenue is estimated using the product price at import time.
- **Low Stock Alerts** counts products below their configured minimum and lists the eight lowest stock balances.
- **Forecast Summary** sums the latest saved prediction per product/date for today and the next 29 days. Coverage depends on saved forecast horizons; forecasts may be stale or generated by the bundled synthetic demo model.
- **Demand Trends** compares units in the last seven completed days with the previous seven. Both windows need daily observations and the baseline must be positive. Select 30 or 90 days for this comparison.
- **Top Products** ranks the five highest-selling products by units within the selected period.
- **Sales Trend** displays recorded daily revenue. **Forecast vs Actual** compares saved predictions with actual units for the same products/dates; incomplete actual coverage remains a gap. The selected period controls historical data; the comparison also includes the next 29 forecast days. This chart does not establish model accuracy.
- **Inventory Trend** displays daily last-observed units, carrying unchanged balances forward. Today's balance is provisional. Snapshots survive product deletion, which records a zero balance for that product.

For new and existing installations, enable inventory tracking once:

```powershell
cd backend
node scripts/setup-dashboard.js
```

This idempotent, transactional setup installs `database/dashboard.sql`, enables RLS and blocks browser Data API access, installs inventory change triggers, and records today's baseline. It does not invent past stock history. The other dashboard widgets work even before setup. Calendar boundaries use `Asia/Kuala_Lumpur`.

Verification: frontend production build and Dashboard ESLint pass; 25 backend regression tests and the PostgreSQL integration test pass. The integration test uses session-local temporary tables to verify sales aggregation, forecast deduplication, missing actual coverage, top-product ranking, and stock carry-forward. All three periods returned successful analytics against the configured live database. Snapshot update/delete triggers passed transactional checks with changes rolled back. Inventory tracking was enabled successfully. Browser interaction remains unverified; the existing bundle-size warning remains.

```powershell
cd backend
node --test tests/auth.test.js tests/sales.test.js tests/inventory.test.js tests/recommendations.test.js tests/dashboard.test.js
# Optional PostgreSQL aggregation test; uses only session-local temporary fixture tables:
$env:RUN_DASHBOARD_DB_TEST = '1'
node --test tests/dashboard-live.test.js
Remove-Item Env:RUN_DASHBOARD_DB_TEST
```

## Module 5: Inventory Recommendation Engine

Implemented on **17 October 2026**. Automated validation passed; live forecasting and browser validation remain pending.

Open **Recommendations** (`/recommendations`) as Admin or Store Manager. Select a product and a 1–90 day forecast period, then generate a recommendation. The output shows **Product**, **Current Stock**, **Forecast Demand**, and **Recommended Quantity**. All product pages are loaded into the selector.

Business rule: when predicted demand exceeds current stock, recommend `predicted_demand - current_stock`; otherwise recommend zero. For example, forecast demand of 120 and stock of 80 produces a recommended quantity of 40.

The authenticated existing `POST /api/forecast/predict` endpoint retrieves current stock and generates a fresh forecast. Its response includes `recommended_reorder = max(0, total_predicted_demand - current_stock)`; `suggested_reorder` remains an identical compatibility alias for Forecasting. Reorders are recommended only when demand exceeds stock. Equal or excess stock produces zero. Decimal quantities preserve the requested subtraction without rounding up to whole units. No purchase order is placed and inventory is unchanged.

Requires the backend, AI service, trained model, and configured database. Existing saved forecasts retain their previous suggestions until regenerated. Automated tests cover shortage, zero stock, equal/excess stock, decimal demand, and forecast integration; live database/browser validation remains pending.
For existing databases, run `node scripts/setup-recommendations.js` from `backend` once before generating forecasts. It widens saved demand/reorder columns to numeric and verifies their types transactionally.

Verification on 17 October 2026: 9 Python tests and 20 backend tests passed; the frontend build and Recommendations page ESLint passed (existing bundle-size warning remains). The configured database decimal-column update applied successfully and its types were verified. Browser interaction and live forecasting remain unverified.

## Module 4: AI Demand Forecasting

Implemented on **17 October 2026** in `ai-service/`:

- `preprocess.py`: date/numeric cleaning, missing target removal, duplicate validation, train-fitted median imputation, unknown-safe category/brand one-hot encoding, month/weekday/weekend features, exact calendar lags (1/7/14 days), and past-only rolling means (7/28 days). Missing calendar days stay unknown rather than becoming zero sales.
- `train_model.py`: XGBoost regression and a four-candidate hyperparameter search with three expanding chronological folds. Date groups stay together. The oldest 60% of dates train/tune, the next 20% calibrate intervals, and the newest 20% evaluate. At least 60 distinct sales dates are required. The evaluated model is retained without refitting to preserve interval calibration.
- `predict.py`: reusable forecast function and CSV CLI, recursive 1–90-day forecasts, optional future promotion schedule (default off), nonnegative daily demand, prediction bounds, cold-start indicator, and reorder quantity. The saved `model.pkl` includes the estimator, fitted preprocessing, interval calibration, and evaluation metadata; separate encoders are unnecessary.
- `main.py`: existing authenticated `/train`, `/predict`, `/metrics`, and `/health` routes use this pipeline. Admin-only training and existing response fields remain supported.

From the project root, using Python 3.12 or newer:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ai-service/requirements-lock.txt
.\.venv\Scripts\python.exe ai-service/train_model.py --dummy
.\.venv\Scripts\python.exe -m unittest discover -s ai-service -v
```

A portable Python runtime used for this workspace's verification is available as `.venv/python.exe` (the original `ai-service/venv` points to a missing Python installation). For that runtime, use `.\.venv\python.exe` in place of `.\.venv\Scripts\python.exe`. The runtime is ignored by Git.

For real CSV training:

```powershell
python ai-service/train_model.py --csv sales.csv
python ai-service/predict.py --history sales.csv --product-id 1 --category Grocery --brand Acme --stock 50 --horizon 30 --start-date 2026-10-18
```

CSV schema (one observed daily total per product/date):

```csv
product_id,sale_date,quantity_sold,category,brand,promotion_flag,current_stock
1,2026-10-01,12,Grocery,Acme,0,80
```

`date`/`units_sold`, `product_category`/`product_brand`, and `current_inventory` are accepted aliases. Missing promotion values and stock are imputed using training data; missing category/brand become `Unknown`. Missing/unparseable dates, product IDs, or targets are dropped; negative/infinite values, invalid promotion flags, and conflicting duplicate product/date rows are rejected. Exact duplicate rows are removed.

MAE, RMSE, R², calibration size, hyperparameters, and measured test interval coverage are saved in `metrics.json` and the model. These are **one-day-ahead** metrics using observed earlier sales, not a 90-day recursive backtest. Bounds use the held-out absolute residual quantile at nominal 90% confidence; recursive forecasts widen it by the square root of the day offset. Temporal dependence, distribution shifts, and this widening rule mean future/multi-day coverage is not guaranteed. The bundled model is labeled **synthetic demo** in the API metadata and metrics display; retrain on actual sales through the Admin Train button or CSV CLI before operational use.

Reorder quantity is `max(0, total forecast demand - current stock)`, rounded to two decimal places. This is the exact Module 5 shortfall rule, with no safety-stock buffer or whole-unit rounding. Future promotions default to zero; `/predict` also accepts a `promotions` map such as `{"2026-10-18": 1}`.

The database stores current inventory but no historical inventory snapshots. Database training leaves stock missing rather than joining today's stock to historical targets; CSV training can learn this feature when genuine start-of-day historical stock is supplied. Current stock still controls reorder suggestions. Database and browser end-to-end verification remain pending; synthetic tests do not establish real-world accuracy. No live sales are inserted by the dummy-data command.

Verification on 17 October 2026: all **8 Python tests** and **18 backend regression tests** passed. The prediction CLI produced a complete 7-day forecast from the saved model. Synthetic holdout results: MAE **2.707**, RMSE **3.417**, R² **0.773**, measured interval coverage **80.9%** at nominal 90%. This gap is reported alongside model metrics. The frontend production build passed with its existing large-chunk warning. Forecasting page ESLint still reports 3 errors and 4 warnings; the same findings were confirmed against the original committed page (unused imports and existing effect/dependency issues).

## Module 3: Sales Management

Implemented on **14 October 2026**. Open **Sales** in the sidebar (`/sales`) as Admin or Store Manager. Select a CSV, optionally click **Validate CSV** to check it without saving, then click **Import sales**. Import always revalidates the complete file. The records table supports product ID/date filters, pagination, loading/error/empty states, and refresh. Existing seeded records are also displayed.

Required CSV columns (order can vary):

```csv
date,product_id,brand,category,units_sold,promotion_flag
2020-02-29,1,Acme,Electrical,5,1
```

The example product ID, brand, and category must be replaced with values from your product catalog. A header-only template is available from the Sales page.

- UTF-8 CSV only, maximum 2 MB and 10,000 data rows; BOM, CRLF, quoted commas, and escaped quotes are supported.
- Dates must be real `YYYY-MM-DD` dates, today or earlier in Asia/Kuala_Lumpur. Product IDs must exist, and brand/category must match the catalog exactly after trimming whitespace.
- `units_sold` must be a nonnegative whole number; `promotion_flag` must be `0` or `1`. Missing/extra columns, malformed CSV, invalid values, and duplicate product/date pairs in the file or database reject the complete import. Responses show up to 100 row errors and the total error count.
- All inserts run in one transaction; database failures roll back the import. A table lock serializes imports to prevent concurrent duplicate uploads. No schema migration is needed for the repository's existing `sales_history` schema.
- CSV `date` maps to `sale_date`, and `units_sold` maps to `quantity_sold`, so imports are available to forecasting. Brand/category are validated against products and displayed from the current catalog. Historical imports leave inventory unchanged.
- `total_amount` is calculated from units and the **current product price**, because the required CSV format contains no historical price. It is an estimate of historical revenue.

Protected API endpoints: `GET /api/sales` (query: `page`, `limit`, `product_id`, `startDate`, `endDate`), `POST /api/sales/validate`, and `POST /api/sales/import`. Both POST endpoints accept multipart form data with one CSV in the `file` field. Every endpoint uses existing JWT/session checks and permits Admin and Store Manager only.

Verification: run `node --test tests/auth.test.js tests/sales.test.js` from `backend`. Sales tests cover CSV parsing/validation, field mapping, no-write validation, atomic imports/rollback, duplicate/unknown-product rejection, filters, and multipart/access handling using a simulated database. `npm run build` and `npx eslint src/pages/Sales.jsx` pass in `frontend`. A read-only check of the configured live database timed out; live database import and browser interaction remain unverified.

## Module 2: Inventory Management

Reviewed and corrected on **14 October 2026**. All seven features are implemented: create, update, delete, view (inventory table), search, filter, and pagination. All ten requested fields are stored and displayed: Product ID (generated automatically), Product Name, Brand, Category, Unit Price, Current Stock, Minimum Stock, Supplier, and Last Restock Date. Admin and Store Manager can view/create/update; deletion is Admin-only.

Search matches product name, brand, or product ID. Category, price range, supplier, and stock filters run in the API before pagination and use the same conditions for record counts. Each page contains 10 products. Low stock means stock below minimum; out of stock means zero; in stock means positive stock at or above minimum. Low and out-of-stock results can overlap. Deleting the last record on a page returns the view to a valid page.

API validation rejects blank required text, overlong text, negative or fractional stock, invalid prices, and impossible restock dates. Zero prices and stock are supported. Product/inventory creation and updates are transactional; missing products return 404; a blank restock date clears the value. The table displays RM prices and minimum stock for every row. CSV export includes the restock date, escapes quoted values, and exports only the displayed page. Existing schema deletion cascades to inventory, sales history, and forecast results.

Validation: `node --test tests/auth.test.js tests/sales.test.js tests/inventory.test.js` from `backend` passes **18 tests**, including **8 inventory tests** for persistence, validation, rollback, partial updates, missing products, filters/pagination, multipart forms, and role restrictions. Inventory component ESLint checks and the frontend production build pass; the build retains its large-chunk warning. Tests use a simulated database and local HTTP requests. A read-only query of the configured live inventory schema timed out; browser interaction and live CRUD remain unverified. No live records were changed.
## Module 1: Authentication

The app uses bcrypt passwords and signed HS256 JWTs with a one-day lifetime. Sessions persist in PostgreSQL and the browser keeps the token across reloads. On reload, `GET /api/auth/me` validates the session and loads the current user and role from the database. Expired or revoked sessions return 401 and clear the browser session. `POST /api/auth/logout` removes the database session, invalidating subsequent reuse of its token. Logout is synchronized across browser tabs.

For existing installations, run `node scripts/setup-auth.js` from `backend` once to create the session table. Fresh installations include it in `database/schema.sql`. Set `JWT_SECRET` to a random secret of at least 32 characters; placeholder secrets are rejected. Existing tokens require a new login after this update.

Admin and Store Manager can access dashboard, inventory, and forecasting. Only Admin can delete products or train the model. Role checks use the current database role, not browser storage or stale JWT roles. The Python service validates protected requests through the backend; set `AUTH_API_URL` in `ai-service/.env` if Express is not at `http://localhost:5000/api/auth/me`. Public root and health endpoints remain available.

Run backend regression tests with `node --test tests/auth.test.js`. These use a simulated database to exercise login, current-role verification, session revocation, and invalid tokens. Live database and Python checks must also pass in the deployment environment.

The React frontend talks to the existing Express API. Express and the Python AI service now connect to Supabase's PostgreSQL database using server-only connection strings, replacing MySQL. Existing bcrypt passwords, JWT login, role checks, and local image uploads are retained; Supabase Auth and Storage are separate future migrations.

## Run Frontend
cd D:\AI_retail_forecasting\frontend
npm run dev

## Run Backend
cd D:\AI_retail_forecasting\backend
node server.js

## Run Ai Service
cd D:\AI_retail_forecasting\ai-service
.\venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
