# Retail AI Forecasting

A retail management application for inventory, sales imports, demand forecasting, and replenishment planning. It supports **Admin** and **Store Manager** accounts and displays monetary values in Malaysian Ringgit (RM).

## Features and access

| Module | Features |
| --- | --- |
| Dashboard | Sales and inventory summaries, low-stock alerts, saved forecasts, and 7/30/90-day trends. |
| Inventory | Products, SKUs, images, suppliers, stock receipts, search, filters, CSV import/export, and movement tracking. |
| Sales | Validate and import historical sales CSVs, deduct stock atomically, and browse sales records. |
| Forecasting | Generate and save demand forecasts from live sales; compare XGBoost, Random Forest, and Prophet; review reorder advice. |
| AI Model Analytics | Train and evaluate operational models; review candidates; explore separate dataset benchmarks and backtests. |
| Reports | Preview and export forecast and current-inventory CSV reports with SKU, date, and stock filters. |
| Users | Manage accounts, roles, passwords, account status, and activity logs. |

Both roles can use the operational modules. Only Admins can delete products, train or activate models, and manage users. The application protects the last active Admin from removal.

## Architecture

```text
React frontend (Vite)
    |
    | HTTP / JSON + bearer token
    v
Express API (:5000) ----------> FastAPI AI service (:8000)
    |                              |
    |                              | Session validation via Express
    v                              v
Supabase PostgreSQL <--------- Sales data for training and inference
```

- **Frontend:** React 19, React Router, Vite, Tailwind CSS, Recharts, and Chart.js.
- **Backend:** Express, PostgreSQL transactions, bcrypt passwords, JWTs, database-backed sessions, and local image uploads.
- **AI service:** FastAPI, pandas, scikit-learn, XGBoost, and Prophet, with chronological evaluation and saved model artifacts.
- **Database:** Supabase-hosted PostgreSQL, accessed by the server services using credentials and TLS.

Authentication is implemented by the application. Profile and product images live in `backend/uploads/`.

## Quick start

The examples use **Windows PowerShell**, run from the repository root unless stated otherwise. Use Node.js 20.19+ or 22.12+ (as required by Vite 8), npm, Python 3.12+, and a Supabase PostgreSQL database.

### 1. Install dependencies

```powershell
npm.cmd ci --prefix frontend
npm.cmd ci --prefix backend
python -m venv .venv-forecast
.\.venv-forecast\Scripts\python.exe -m pip install -r ai-service/requirements-lock.txt
```

`npm.cmd` works when PowerShell blocks the `npm.ps1` wrapper. On other shells, use `npm`; on macOS/Linux, the virtual environment interpreter is `.venv-forecast/bin/python`.

### 2. Configure the services

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item ai-service/.env.example ai-service/.env
```

For a new checkout, copy the examples once, then replace the placeholders. Preserve existing `.env` files when updating an installation.

| Variable | Service | Purpose |
| --- | --- | --- |
| `SUPABASE_DB_URL` | Both | Supabase PostgreSQL Session pooler URI; percent-encode special characters in the password. |
| `SUPABASE_DB_CA_CERT` | Both | Database CA certificate path; required by the backend. Relative paths resolve from each service folder. |
| `JWT_SECRET` | Backend | Random signing secret of at least 32 characters; placeholder values are rejected. |
| `PORT` | Backend | API port, default `5000`. |
| `AI_SERVICE_URL` | Backend | AI service address, default `http://localhost:8000`. |
| `AUTH_API_URL` | AI | Session validation address, default `http://localhost:5000/api/auth/me`. |
| `FORECAST_DATASET_PATH` | AI | Local benchmark CSV path; required only for dataset benchmark operations. |
| `FORECAST_IDENTITY_POLICY` | AI | Use `store_local` for the supplied benchmark data. |
| `FORECAST_PERSIST_DB` | AI | Set `true` to synchronize benchmark API training results to PostgreSQL; default `false`. |

Keep credentials and `.env` files out of Git. The frontend API addresses currently use `http://localhost:5000/api` in source; changing the backend address requires updating those references.

### 3. Initialize the database

Apply [database/schema.sql](database/schema.sql) through your PostgreSQL client. For a minimal installation, insert the roles:

```sql
INSERT INTO roles (name) VALUES ('Admin'), ('Store Manager')
ON CONFLICT (name) DO NOTHING;
```

For optional demo data, use [database/seed.sql](database/seed.sql) instead of the role insert, followed by [database/seed_sales.sql](database/seed_sales.sql). Apply demo seeds only to a fresh database and avoid inserting roles twice.

Run the setup scripts from `backend/` after the base schema. They install or upgrade sessions, account/activity tracking, SKUs, snapshots, forecast quantities, experiment metadata, forecast history, and the movement ledger:

```powershell
cd backend
node scripts/setup-auth.js
node scripts/setup-users.js
node scripts/setup-product-skus.js
node scripts/setup-dashboard.js
node scripts/setup-recommendations.js
node scripts/setup-forecasting-experiments.js
node scripts/setup-workflow.js
node scripts/verify-db.js
```

Use the applicable scripts when upgrading an existing database. In particular, account activation fields must exist before sign-in, and workflow tracking is required for stock movements and versioned forecasts.

Create the initial Admin from `backend/`:

```powershell
$env:RETAIL_USER_PASSWORD = 'replace-with-a-strong-password'
node scripts/create-user.js admin@example.com Admin Retail Admin
Remove-Item Env:RETAIL_USER_PASSWORD
```

### 4. Start the application

Open three terminals at the repository root:

| Service | Command | Address |
| --- | --- | --- |
| Backend | `node backend/server.js` | `http://localhost:5000` |
| AI service | `.\.venv-forecast\Scripts\python.exe -m uvicorn main:app --app-dir ai-service --host 127.0.0.1 --port 8000` | `http://localhost:8000` |
| Frontend | `npm.cmd run dev --prefix frontend` | Open the URL printed by Vite. |

AI health: `http://localhost:8000/health`. Interactive API documentation: `http://localhost:8000/docs`. Use one AI worker because training jobs use a shared in-process queue.

## Daily workflow

### Inventory and sales

Create or import products in **Inventory**, including SKU and starting stock. Use **Receive stock** to select an existing product and record received units. Receipts update inventory and the movement ledger in one transaction.

The **Sales** page accepts UTF-8 CSV files up to 2 MB and 10,000 data rows:

```csv
date,product_id,brand,category,units_sold,promotion_flag
2026-10-01,1,Acme,Grocery,12,0
```

Replace the sample product details with existing catalog values. Dates must be valid and not in the future, units must be nonnegative whole numbers, and promotion flags must be `0` or `1`. Revenue is estimated using the product price at import time.

Validation does not change stock. A successful import saves sales and deducts the total uploaded units per product atomically. Invalid rows, duplicate product/date pairs, or insufficient stock reject the entire file. Existing sales are not retroactively deducted. Manual sale entry is unavailable.

### Operational forecasting

1. In **AI Model Analytics**, an Admin trains the three operational algorithms on live sales using past-only features and chronological evaluation. Training requires at least 100 distinct sales dates and sufficient common observations per product.
2. The first successful database-synchronized run activates the model with the lowest validation MAE. Later runs remain candidates until an Admin reviews and activates them.
3. In **Forecasting**, select a product, model (or the active best model), and horizon. Comparison requests are previews; **Generate and save forecast** appends a versioned run.
4. Dashboard and Reports show the current run per product, including when a new run has a shorter horizon. Older runs remain available in storage.

Inference loads saved models without fitting. Reorder advice uses current stock and remaining saved demand, refreshes every 30 seconds, and supports manual refresh. It is advisory: it does not change stock or place orders. Optional supplier policies require sufficient forecast coverage.

Model versions, preprocessing, training snapshots, evaluations, and matched predictions are stored in `ai-service/operational-models/runs/`; metadata is synchronized to the database. Back up these artifacts alongside PostgreSQL. Generated operational and legacy runs are excluded from Git.

Operational evaluation currently covers recursive seven-day forecasts. Thirty-day accuracy and calibrated intervals are not established. Missing dates remain unknown; up to 28 stale days can be bridged with disclosed predictions, while older histories require recent observations.

### Dataset benchmarks

The analytics page also supports local dataset training, historical backtests, and category/product/store/horizon filters. These experiments use store-local identities and separate artifacts; their outputs do not become live inventory forecasts. `/recommendations` redirects to `/forecasting`.

Set `FORECAST_DATASET_PATH` and `FORECAST_IDENTITY_POLICY=store_local` in `ai-service/.env`. Missing or invalid data produces an explicit error rather than falling back to operational or demo sales.

To run benchmarks from the repository root after configuring the AI environment (replace the profiling CSV path with your own):

```powershell
node dataset/profile_dataset.cjs 'D:\Dataset\sales_data.csv' --store-local
cd ai-service
..\.venv-forecast\Scripts\python.exe -m benchmark.experiment
..\.venv-forecast\Scripts\python.exe -m benchmark.export_results
..\.venv-forecast\Scripts\python.exe -m benchmark.persistence
```

The final command explicitly synchronizes the latest completed run to PostgreSQL. For API training jobs, `FORECAST_PERSIST_DB=true` enables automatic synchronization. Local benchmark results remain usable if synchronization fails; the job reports a warning.

See [experiment methodology and API examples](docs/forecasting-experiments.md), [measured results](docs/forecasting-results.md), and [dataset inspection](dataset/reports/inspection_and_plan.md) for dataset identity decisions, provenance limits, and evaluation details.

## Development checks

Run from the repository root:

```powershell
npm.cmd run lint --prefix frontend
npm.cmd run build --prefix frontend
node --test backend/tests/*.test.js
.\.venv-forecast\Scripts\python.exe -m unittest discover -s ai-service -v
```

Most backend tests simulate the database. Set `RUN_DASHBOARD_DB_TEST=1` and `RUN_WORKFLOW_DB_TEST=1` to opt into PostgreSQL integration checks, which use temporary tables.

Additional verification tools:

- `ai-service/verify_operational.py` checks live database reads and saved inference without publishing forecasts.
- `backend/scripts/verify-operational-workflow.js` publishes a genuine seven-day forecast and verifies Dashboard, Reports, and recommendations. It does not alter sales or stock.

## Project layout

```text
frontend/src/
  components/             Shared layout, inventory, and forecasting components
  context/                Authentication and session state
  pages/                  Application screens and page styles
  utils/                  Permissions and report exports
backend/
  config/                 Database and authentication configuration
  controllers/            API request handling and business logic
  middleware/             Authentication, authorization, and uploads
  routes/                 API routes
  scripts/                Setup, accounts, audits, and verification
  tests/                  Regression and opt-in integration tests
  uploads/                Uploaded images
  server.js               Express entry point
ai-service/
  main.py                 FastAPI application and compatibility endpoints
  operational.py          Live-sales model training and inference
  operational_api.py      Operational model API and job handling
  replenishment.py        Reorder policy calculations
  benchmark/              Dataset experiments, evaluation, and persistence
  preprocess.py           Legacy feature engineering
  train_model.py          Legacy XGBoost training and evaluation
  predict.py              Legacy inference
  test_*.py               Python regression tests
database/                 Schema, additive upgrades, and demo seeds
dataset/                  Dataset profiling and inspection reports
docs/                     Methodology, results, and workflow documentation
```

Legacy database-sales XGBoost endpoints and the original `model.pkl` remain for compatibility. Legacy retraining writes versioned artifacts under `ai-service/legacy-runs/`; the operational UI uses the evaluated three-model service.

## Troubleshooting

- **AI service unavailable:** check `/health` and wait for `Application startup complete` and `Uvicorn running`. A reload supervisor alone does not indicate readiness. Then use **Reload models and products** in Forecasting.
- **Missing Python interpreter:** recreate `.venv-forecast` with an installed Python 3.12+ interpreter and reinstall the locked requirements. Virtual environments are tied to their original interpreter.
- **Port 8000 already in use:** stop the previous AI-service terminal with Ctrl+C before restarting.
- **Database connection failure:** check the Session pooler URI, encoded password, and CA certificate paths in both service environments.

For further detail, see the [workflow review and verification report](docs/system-workflow-review.md), [workflow changes](docs/workflow-feedback.md), [forecasting validation](docs/forecasting-validation.md), and [forecasting file guide](docs/forecasting-files.md).



## Personal reference: PowerShell startup commands
**Terminal 1 — Backend**

```powershell
cd D:\AI_retail_forecasting\backend
node server.js
```

**Terminal 2 — AI service**

```powershell
cd D:\AI_retail_forecasting\ai-service
..\.venv-forecast\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

**Terminal 3 — Frontend**

```powershell
cd D:\AI_retail_forecasting\frontend
npm.cmd run dev
```