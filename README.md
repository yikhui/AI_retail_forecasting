# Retail AI Forecasting

A retail management application for tracking inventory, importing sales history, forecasting product demand, and planning replenishment. The system supports **Admin** and **Store Manager** roles, with prices and sales values displayed in Malaysian Ringgit (RM).

## Modules

| Module | Purpose |
| --- | --- |
| Authentication | Sign in, restore sessions, sign out, and enforce role-based access using bcrypt passwords, JWTs, and database-backed sessions. |
| Inventory | Manage products, images, suppliers, stock levels, minimum stock, and restock dates; search, filter, paginate, and export the displayed products. |
| Sales | Validate and import historical sales CSV files, reject invalid or duplicate records, and browse sales by product and date. Imports are transactional and do not change inventory. |
| Demand Forecasting | Train an XGBoost model, review MAE/RMSE/R² metrics, and generate daily demand forecasts with prediction bounds for 1–90 days. |
| Inventory Recommendations | Compare forecast demand with current stock and calculate suggested reorder quantities. |
| Dashboard | View sales, inventory, low-stock alerts, saved forecasts, and trend charts with 7/30/90-day filters. |
| Reports | Preview and export forecast and current-inventory reports as CSV, with SKU, date, and stock filters. |
| User Management | Manage accounts, roles, passwords, activation status, and activity logs, with protection against removing the last active Admin. |

Both roles can use the operational modules. **Only Admins** can delete products, train the forecasting model, and manage users. Product management is part of Inventory; separate Products and Settings modules are pending.

## Architecture

The application uses three services and a shared PostgreSQL database hosted on Supabase:

```text
React frontend
    |
    | HTTP / JSON + bearer token
    v
Express API (:5000) ---------> FastAPI AI service (:8000)
    |                              |
    |                              | Session validation via Express
    v                              v
Supabase PostgreSQL <--------- Sales data for training/prediction
```

- **Frontend:** React 19, React Router, Vite, Tailwind CSS, and Recharts provide the interface, protected routes, forms, tables, and charts.
- **Backend:** Express handles authentication, authorization, application APIs, database transactions, and image uploads. It forwards forecasting requests to the AI service and stores generated predictions.
- **AI service:** FastAPI uses pandas, scikit-learn, and XGBoost for preprocessing, training, evaluation, and recursive forecasting. Protected requests validate the user's session through the backend.
- **Database:** PostgreSQL stores roles, users, sessions, products, inventory, sales history, forecasts, inventory snapshots, and user activity logs. Both server services connect using server-side credentials and TLS.

Authentication is implemented by the application rather than Supabase Auth. Profile and product images are stored locally in `backend/uploads/`.

## Project Structure

```text
AI_retail_forecasting/
├── frontend/
│   └── src/
│       ├── components/      # Shared layout and product components
│       ├── context/         # Authentication state and session handling
│       ├── pages/           # Login and application modules
│       └── utils/           # Permission definitions and export helpers
├── backend/
│   ├── config/              # Database and authentication configuration
│   ├── controllers/         # Request handling and business logic
│   ├── middleware/          # Authentication and authorization checks
│   ├── routes/              # API endpoint definitions
│   ├── scripts/             # Database setup, verification, and account tools
│   ├── tests/               # Backend regression tests
│   ├── uploads/             # Uploaded images
│   └── server.js            # Express entry point
├── ai-service/
│   ├── main.py              # FastAPI endpoints
│   ├── preprocess.py        # Data validation and feature engineering
│   ├── train_model.py       # Model tuning, calibration, and evaluation
│   ├── predict.py           # Forecasting and reorder calculations
│   ├── model.pkl            # Saved model pipeline and metadata
│   └── test_forecasting.py  # Forecasting tests
└── database/                # PostgreSQL schema, migrations, and demo seeds
```

## Setup

Use Node.js compatible with Vite 8, npm, Python 3.12 or newer, and a Supabase PostgreSQL database. The commands below use Windows PowerShell and assume the repository is at `D:\AI_retail_forecasting`.

### Install dependencies

Run from the project root:

```powershell
npm ci --prefix frontend
npm ci --prefix backend
python -m venv ai-service\venv
.\ai-service\venv\Scripts\python.exe -m pip install -r ai-service/requirements-lock.txt
```

### Configure environment variables

Copy `backend/.env.example` to `backend/.env` and `ai-service/.env.example` to `ai-service/.env`, then replace the placeholders:

| Variable | Location | Purpose |
| --- | --- | --- |
| `SUPABASE_DB_URL` | Backend and AI service | Supabase PostgreSQL Session pooler connection string. |
| `SUPABASE_DB_CA_CERT` | Backend and AI service | Path to the database CA certificate; required by the backend. Relative paths resolve from the respective service folder. |
| `JWT_SECRET` | Backend | Random signing secret of at least 32 characters; placeholder secrets are rejected. |
| `PORT` | Backend | API port; defaults to `5000`. |
| `AI_SERVICE_URL` | Backend | AI service URL; defaults to `http://localhost:8000`. |
| `AUTH_API_URL` | AI service | Session validation endpoint; defaults to `http://localhost:5000/api/auth/me`. |

Keep credentials and `.env` files out of version control. The frontend currently targets `http://localhost:5000/api`; changing the API address also requires updating the frontend configuration in source.

### Initialize the database

Apply `database/schema.sql` to a new PostgreSQL database. It creates the current tables, including the roles table. For a minimal installation, insert the application roles before creating an account:

```sql
INSERT INTO roles (name) VALUES ('Admin'), ('Store Manager')
ON CONFLICT (name) DO NOTHING;
```

Alternatively, `database/seed.sql` provides roles and a demo catalog, and `database/seed_sales.sql` provides sample sales. Apply demo seeds only to a fresh database and avoid inserting the same roles twice.

For an existing installation, use the applicable setup scripts from `backend/`:

```powershell
node scripts/setup-auth.js
node scripts/setup-users.js
node scripts/setup-product-skus.js
node scripts/setup-dashboard.js
node scripts/setup-recommendations.js
node scripts/verify-db.js
```

These update sessions, account status/activity logging, product SKUs, inventory snapshot tracking, and decimal forecast quantities. Existing databases need `setup-users.js` before sign-in can read account activation status.

Create an initial Admin from `backend/` after the schema and roles exist:

```powershell
$env:RETAIL_USER_PASSWORD = 'replace-with-a-strong-password'
node scripts/create-user.js admin@example.com Admin Retail Admin
Remove-Item Env:RETAIL_USER_PASSWORD
```

Start each service in a separate terminal after setup.

## Run Frontend

```powershell
cd D:\AI_retail_forecasting\frontend
npm run dev
```

Open the local URL printed by Vite.

## Run Backend

```powershell
cd D:\AI_retail_forecasting\backend
node server.js
```

API: `http://localhost:5000`.

## Run Ai Service

```powershell
cd D:\AI_retail_forecasting\ai-service
.\venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

AI service: `http://localhost:8000`. Interactive API documentation: `http://localhost:8000/docs`.

## Sales Data and Forecasting

The Sales page accepts UTF-8 CSV files up to 2 MB and 10,000 data rows:

```csv
date,product_id,brand,category,units_sold,promotion_flag
2026-10-01,1,Acme,Grocery,12,0
```

Replace the example product details with existing catalog values. Dates must be valid and not in the future, units must be nonnegative whole numbers, and promotion flags must be `0` or `1`. Duplicate product/date pairs reject the entire import. Historical revenue is estimated using the product price at import time.

Train the model from the Forecasting page as an Admin, then generate forecasts for individual products. Training uses chronological splits for tuning, interval calibration, and evaluation, and requires at least 60 distinct sales dates. The saved pipeline includes preprocessing, the estimator, and evaluation metadata.

Reorder recommendations use `max(0, total forecast demand - current stock)`, rounded to two decimal places. They do not include safety stock or supplier lead times.

The bundled model uses **synthetic demo data**. Retrain on actual sales before operational use. Reported metrics measure one-day-ahead performance; they do not establish accuracy over a recursive 90-day horizon. Prediction bounds are empirical estimates and do not guarantee future coverage. Reports and dashboard forecasts depend on previously saved predictions.

## Development Checks

Run backend regression tests from `backend/`:

```powershell
node --test tests/*.test.js
```

Run forecasting tests from the project root:

```powershell
.\ai-service\venv\Scripts\python.exe -m unittest discover -s ai-service -v
```

Run frontend checks from `frontend/`:

```powershell
npm run lint
npm run build
```

Backend tests use a simulated database. Live database integration, browser workflows, and model performance on real sales require separate validation.

