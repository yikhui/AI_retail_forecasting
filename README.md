# Retail AI Forecasting

A retail inventory and demand forecasting application built with React/Vite, an Express API, a Python FastAPI/XGBoost service, and Supabase PostgreSQL.

## Current project progress

Last reviewed: **14 October 2026**. This summary reflects the current working-tree implementation, including uncommitted changes. Implemented features still need validation against the configured live services.

| Area | Status | Current implementation |
| --- | --- | --- |
| Authentication and authorization | Implemented | Bcrypt password verification, one-day JWTs, PostgreSQL-backed sessions, session restoration, logout/revocation, cross-tab logout, and current database role checks. Admin and Store Manager routes are protected in both the frontend and API. |
| Inventory management | Implemented; automated validation passed, live validation pending | Product creation, editing, Admin-only deletion, product image uploads, stock/minimum-stock/restock fields, search, category/price/supplier filters, pagination, and CSV export of the currently displayed products. Product and inventory writes use database transactions. |
| Module 3: Sales management | Implemented; live validation pending | CSV upload, validation without saving, atomic historical imports, row-level errors, duplicate protection, and paginated sales records with product/date filters. Accessible to Admin and Store Manager. Automated checks pass; configured database connection timed out. |
| Dashboard | Partially implemented | Product count and low-stock items load from the API. Sales trend and forecast-versus-actual charts use sample data; inventory value, today's sales, and monthly revenue remain placeholders. |
| Demand forecasting | Implemented; live validation pending | Admin-only XGBoost training, saved model/encoders, MAE/RMSE/R2 metrics, product selection, 7/30/90-day UI horizons, demand charts, reorder suggestions, saved daily forecasts, monthly sales history, and AI service status. The prediction API accepts horizons from 1 to 90 days. |
| Database migration | Implemented in code | Both servers use Supabase PostgreSQL instead of MySQL. Schema, demo products/inventory/sales seeds, session migration, TLS configuration, database verification, and account creation scripts are present. |
| Profile images | Implemented | Authenticated profile image upload and local backend file serving. Product images also use local uploads. |
| Additional modules | Pending | Separate Products, Recommendations, Reports, Users, and Settings navigation entries are disabled placeholders. Product management is currently available through Inventory; reorder suggestions are available through Forecasting. |

### Current architecture

- `frontend/`: React 19, React Router, Vite, Tailwind CSS, and Recharts; login, dashboard, inventory, sales, and forecasting pages.
- `backend/`: Express APIs for authentication, products/inventory, sales, and forecasting; PostgreSQL access, JWT/session validation, and Multer uploads. Default port: `5000`.
- `ai-service/`: FastAPI, pandas, scikit-learn, and XGBoost; training and prediction with authentication delegated to the backend. Default port: `8000`.
- `database/`: PostgreSQL schema, demo seeds, and an additive authentication-session setup script.

### Remaining work and known limitations

- Verify the complete login, inventory, training, prediction, and logout flows with the live Supabase database and all three services running. A deployed, production-ready system has not been established by this documentation review.
- Replace dashboard sample charts and placeholder statistics with database-backed analytics; implement the report and date-filter controls.
- Validate the new sales upload/import flow with the live database and browser, then implement the remaining navigation modules.
- Improve forecasting validation before relying on reported accuracy: training currently uses a random train/test split, and its rolling mean includes the current target quantity. Use chronological evaluation and features derived only from prior sales. Displayed prediction bounds are a fixed +/-15% heuristic rather than calibrated confidence intervals.
- Inventory CSV export covers the currently displayed page; the forecasting product selector loads at most 100 products.
- Prepare deployment configuration: frontend API URLs and uploaded-image URLs currently reference localhost, uploads and model artifacts are stored locally, and Supabase Auth/Storage migrations remain future work.

### Verification status

On **14 October 2026**, `node --test tests/auth.test.js tests/sales.test.js` passed **10 tests**, covering authentication and the new Sales module with a simulated database and local HTTP requests. The frontend production build and Sales page ESLint check passed. The build reports a large JavaScript chunk warning. A read-only live sales-schema query failed with a connection timeout; no live records were imported. Browser interaction and Python model execution were not performed.

## Setup and implementation notes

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

Reviewed and corrected on **14 October 2026**. All seven requested features are implemented: create, update, delete, view (inventory table), search, filter, and pagination. All ten requested fields are stored and displayed: Product ID (generated automatically), Product Name, Brand, Category, Unit Price, Current Stock, Minimum Stock, Supplier, and Last Restock Date. Admin and Store Manager can view/create/update; deletion is Admin-only.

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
