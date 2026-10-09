# Retail AI forecasting — Supabase setup

The React frontend talks to the existing Express API. Express and the Python AI service now connect to Supabase's PostgreSQL database using server-only connection strings, replacing MySQL. Existing bcrypt passwords, JWT login, role checks, and local image uploads are retained; Supabase Auth and Storage are separate future migrations.

## 1. Configure the Supabase database

In your Supabase project, open **Connect → Session pooler** and copy the PostgreSQL connection URI. Session pooling works on IPv4 networks. Replace the password placeholder, percent-encoding reserved characters. See [Supabase connection documentation](https://supabase.com/docs/guides/database/connecting-to-postgres).

Run [database/schema.sql](database/schema.sql) in the Supabase SQL Editor. On a **fresh demo database only**, run [database/seed.sql](database/seed.sql), then [database/seed_sales.sql](database/seed_sales.sql), once each. The seeds expect the initial product IDs 1–14 and do not create login accounts.

The schema enables RLS and blocks Data API access for anon/authenticated roles. Database access goes through the servers and their existing API authorization, using a privileged database connection. Do not put database credentials in frontend variables.

## 2. Configure both services

Copy backend/.env.example to backend/.env and ai-service/.env.example to ai-service/.env. If .env files already exist, preserve their other settings and add SUPABASE_DB_URL to each. Old DB_HOST, DB_USER, DB_PASS, and DB_NAME settings are no longer used.

Use the same database URI for both services. Set a strong JWT_SECRET in backend/.env. Download your database CA certificate from **Supabase Dashboard → Database Settings → SSL Configuration**, save it as certs/prod-supabase.crt in the project root, and set SUPABASE_DB_CA_CERT in both .env files (relative paths resolve from each service's folder, so ../certs/prod-supabase.crt works for both). The certificate is required: Supabase signs database certificates with its own CA, which neither Node nor libpq trusts by default.

## 3. Install, verify, and start

From backend:

```powershell
npm ci
node scripts/verify-db.js
node server.js
```

From ai-service:

```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

A virtual environment only works on the machine that created it. If venv was copied from another computer, delete it and recreate it as above.

From frontend:

```powershell
npm ci
npm run dev
```

Create an initial account from backend after roles are seeded:

```powershell
$env:RETAIL_USER_PASSWORD = 'choose-a-strong-password'
node scripts/create-user.js admin@example.com Admin
Remove-Item Env:RETAIL_USER_PASSWORD
```

To create a manager, pass the quoted role "Store Manager" instead of Admin.

## Existing MySQL data

The schema and demo seeds do not migrate existing records. Export your MySQL tables as CSV, and import them into Supabase in foreign-key order: roles, users, products, inventory, sales_history, forecast_results. Preserve IDs and password_hash values so existing logins and relationships continue working. Ensure inventory contains at most one row per product. Supply defaults for promotion_flag and suggested_reorder if those columns were missing in the source.

After importing explicit IDs, reset each identity sequence in SQL Editor, replacing TABLE_NAME with each of the six table names:

```sql
SELECT setval(pg_get_serial_sequence('public.TABLE_NAME', 'id'),
              COALESCE((SELECT MAX(id) FROM public.TABLE_NAME), 1),
              EXISTS (SELECT 1 FROM public.TABLE_NAME));
```

Run node scripts/verify-db.js to check the live connection and schema. Retrain the forecasting model using the app's Train action after importing your sales history.

## Validation performed

The schema and both demo seeds were executed against a local PostgreSQL engine (PGlite). Product filters/pagination, create/update/delete, transaction rollback, cascading inventory deletion, forecast persistence/readback, monthly sales aggregation, and blocked anonymous table access passed. JavaScript and Python syntax checks passed. A live Supabase connection and full Python model execution still require your database configuration and installed Python dependencies.


## Run Frontend
cd D:\AI_retail_forecasting\frontend
npm run dev
