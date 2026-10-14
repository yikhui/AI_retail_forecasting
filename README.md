# Retail AI Forecasting

A retail inventory and demand forecasting application built with React/Vite, an Express API, a Python FastAPI/XGBoost service, and Supabase PostgreSQL.

## Current project progress

Last reviewed: **14 October 2026**. This summary reflects the current working-tree implementation, including uncommitted changes. Implemented features still need validation against the configured live services.

| Area | Status | Current implementation |
| --- | --- | --- |
| Authentication and authorization | Implemented | Bcrypt password verification, one-day JWTs, PostgreSQL-backed sessions, session restoration, logout/revocation, cross-tab logout, and current database role checks. Admin and Store Manager routes are protected in both the frontend and API. |
| Inventory management | Implemented | Product creation, editing, Admin-only deletion, product image uploads, stock/minimum-stock/restock fields, search, category/price/supplier filters, pagination, and CSV export of the currently displayed products. Product and inventory writes use database transactions. |
| Dashboard | Partially implemented | Product count and low-stock items load from the API. Sales trend and forecast-versus-actual charts use sample data; inventory value, today's sales, and monthly revenue remain placeholders. |
| Demand forecasting | Implemented; live validation pending | Admin-only XGBoost training, saved model/encoders, MAE/RMSE/R2 metrics, product selection, 7/30/90-day UI horizons, demand charts, reorder suggestions, saved daily forecasts, monthly sales history, and AI service status. The prediction API accepts horizons from 1 to 90 days. |
| Database migration | Implemented in code | Both servers use Supabase PostgreSQL instead of MySQL. Schema, demo products/inventory/sales seeds, session migration, TLS configuration, database verification, and account creation scripts are present. |
| Profile images | Implemented | Authenticated profile image upload and local backend file serving. Product images also use local uploads. |
| Additional modules | Pending | Separate Products, Sales, Recommendations, Reports, Users, and Settings navigation entries are disabled placeholders. Product management is currently available through Inventory; reorder suggestions are available through Forecasting. |

### Current architecture

- `frontend/`: React 19, React Router, Vite, Tailwind CSS, and Recharts; login, dashboard, inventory, and forecasting pages.
- `backend/`: Express APIs for authentication, products/inventory, and forecasting; PostgreSQL access, JWT/session validation, and Multer uploads. Default port: `5000`.
- `ai-service/`: FastAPI, pandas, scikit-learn, and XGBoost; training and prediction with authentication delegated to the backend. Default port: `8000`.
- `database/`: PostgreSQL schema, demo seeds, and an additive authentication-session setup script.

### Remaining work and known limitations

- Verify the complete login, inventory, training, prediction, and logout flows with the live Supabase database and all three services running. A deployed, production-ready system has not been established by this documentation review.
- Replace dashboard sample charts and placeholder statistics with database-backed analytics; implement the report and date-filter controls.
- Implement sales entry/import and the remaining navigation modules. Sales history currently comes from seeded or externally imported database records.
- Improve forecasting validation before relying on reported accuracy: training currently uses a random train/test split, and its rolling mean includes the current target quantity. Use chronological evaluation and features derived only from prior sales. Displayed prediction bounds are a fixed +/-15% heuristic rather than calibrated confidence intervals.
- Move stock-status filtering to the API so it applies before pagination. Currently stock filters and CSV export operate on the loaded inventory page; the forecasting product selector loads at most 100 products.
- Prepare deployment configuration: frontend API URLs and uploaded-image URLs currently reference localhost, uploads and model artifacts are stored locally, and Supabase Auth/Storage migrations remain future work.

### Verification status

On **14 October 2026**, `node --test tests/auth.test.js` passed **2 tests**, covering login, persisted sessions, current roles, logout/token replay, invalid credentials, and missing/forged/expired/wrong-audience tokens using a simulated database. No live database, browser, or Python model execution was performed for this README update. Earlier validation recorded in this README is preserved below.

## Setup and implementation notes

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
