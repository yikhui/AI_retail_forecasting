# AI Retail Forecasting System: reference for report-writing AI

Prepared on 18 November 2026 (Asia/Kuala_Lumpur), from repository source code, stored benchmark results, test logs and existing project documentation.

This is a project handoff and evidence guide. It describes the implementation and provides material for a technical or academic report. It is not a new experimental run or a certification of the currently deployed system. No live database inspection, retraining, browser verification or test execution was performed while preparing this document. Historical measurements below retain their original scope.

## 1. Instructions for the AI writing the report

Use this document as a self-contained project reference. The report-writing AI is not expected to have access to the source code, internal files or development environment. Use the descriptions and measurements included here. Separate implemented functionality, historical results, limitations and proposed improvements. Do not describe proposals as completed features.

The current Forecasting page provides live operational forecasting. Dataset experiments remain separate in AI Model Analytics. Sales are imported through validated CSV files; there is no current manual sales-entry form. Successful imports save sales and deduct stock together in one database transaction. These descriptions supersede earlier workflow descriptions.

Historical measurements do not establish the currently active model or present production performance. State missing evidence explicitly instead of directing the reader to internal files.
Do not invent the project author's name, institution, supervisor, research questions, development dates, project methodology, survey findings, hardware specifications, dataset source URL, participant counts or business outcomes. Request those details if the report requires them. The implementation described here does not establish which formal development methodology the author followed.

## 2. Project summary and purpose

The project is a web-based retail management and demand forecasting application. It combines product and inventory management, historical sales CSV imports, machine learning model evaluation, saved demand forecasts, advisory replenishment calculations, operational reporting and role-based account administration.

Its implemented purpose is to help retail personnel view current stock and sales, estimate future daily product demand and identify potential replenishment quantities. Monetary values are displayed in Malaysian Ringgit (RM), and business date calculations use Asia/Kuala_Lumpur in relevant operational queries and forecasting.

A suitable report title is **AI-Based Retail Demand Forecasting and Inventory Management System**. This is a suggested descriptive title, not a confirmed institutional project title.

The business motivation can be framed as the difficulty of coordinating sales history, stock balances and future demand when making inventory decisions. Forecasting may support better decisions, but the project has not demonstrated a measured reduction in stockouts, carrying costs, waste or procurement expense. Describe these as intended benefits, not achieved results.

### Suggested objectives grounded in the implementation

- Centralize product, inventory and sales information in a protected application.
- Validate sales imports and maintain consistent stock changes through database transactions.
- Train and compare XGBoost, Random Forest and Prophet using chronological evaluation.
- Produce versioned daily demand forecasts from operational sales history.
- Calculate transparent, advisory reorder quantities using current stock and forecast demand.
- Provide dashboards and CSV reports for operational review.
- Restrict sensitive actions through Admin and Store Manager roles.

These objectives summarize the implementation. They should be reconciled with the author's approved proposal before being presented as original research objectives.

## 3. Users, permissions and system scope

| Capability | Admin | Store Manager |
| --- | --- | --- |
| View Dashboard, Inventory and Sales | Yes | Yes |
| Create, edit and import products | Yes | Yes |
| Receive stock and import sales | Yes | Yes |
| Delete products | Yes | No |
| Generate/save forecasts and view reorder advice | Yes | Yes |
| View AI Model Analytics | Yes | No |
| Train models and activate operational versions | Yes | No |
| Preview/export reports | Yes | Yes |
| Manage users, account status, passwords and activity logs | Yes | No |

The application protects the last active Admin from removal. User management also includes safeguards against self-deletion. Permission visibility in the frontend is backed by route authorization in the Express API; hiding a button is not the only enforcement mechanism.

The current operational inventory is a product catalog with product-level balances. Do not describe it as a fully implemented multi-branch stock management system. Store identifiers in the separate dataset benchmark do not establish branch-level operational inventory support.

## 4. Architecture and technology

```text
Browser: React application
    |
    | HTTP requests with bearer token
    v
Express backend :5000
    |                         |
    | SQL over TLS            | authenticated forecasting requests
    v                         v
Supabase PostgreSQL       FastAPI AI service :8000
                              |
                              | operational sales reads / metadata writes
                              v
                          PostgreSQL

FastAPI also reads/writes trusted local model artifacts,
training snapshots, evaluation records and dataset benchmark files.
```

FastAPI validates application sessions through the Express authentication endpoint. Both server services use database credentials; the browser is not a direct privileged database client.

| Layer | Technologies and responsibilities |
| --- | --- |
| Frontend | React 19, React Router, Vite, Axios, Tailwind CSS, page/component CSS, Recharts and Chart.js integration |
| Backend | Node.js, Express 5, `pg`, bcryptjs, jsonwebtoken, Multer, dotenv and CORS |
| AI service | Python, FastAPI, Uvicorn, pandas, NumPy, scikit-learn, XGBoost, Prophet, Joblib, psycopg and Pydantic |
| Database | Supabase-hosted PostgreSQL, relational constraints, SQL transactions, triggers, views, JSONB metadata and server-controlled access |
| Server storage | Product and profile images, versioned trained models, training snapshots and experiment records |

The technologies listed describe the documented implementation. Exact installed dependency versions have not been independently verified in production.

Authentication is custom application authentication, not Supabase Auth. Supabase is used as the PostgreSQL host. Image uploads use the backend filesystem, not Supabase Storage. The AI models are forecasting estimators, not an LLM or generative chatbot.

## 5. Functional modules

### Dashboard

The dashboard summarizes products, current inventory, low-stock products, month-to-date sales/revenue and saved forecast demand. It offers 7-, 30- and 90-day trend windows, top products, inventory history where tracking is installed, forecast-versus-actual views and current replenishment information.

The controller uses a repeatable-read, read-only transaction for a consistent database snapshot. Missing inventory rows are represented with default balances for relevant views. Aggregate sales charts can fill absent dates for display; the forecasting pipeline separately treats missing product-day observations as unknown. Do not assume chart zero-filling is model-training imputation.

### Inventory

Inventory supports product creation/editing, SKU identification, brand/category/price/supplier information, images, stock balances, minimum thresholds, search/filtering, CSV import/export and Admin-only product deletion. The receipt component offers searchable SKU/product selection and shows current and resulting stock.

Receipts increment stock in a transaction. Product creation/import saves product and starting inventory records transactionally. An inventory movement trigger captures balance changes; daily snapshots provide a separate history suitable for trends. The ledger begins when installed and does not reconstruct undocumented earlier movements.

### Sales

Users validate and import historical sales CSV files and browse sales records. There is no current manual sales-entry form.

The sales CSV contract is:

```csv
date,product_id,brand,category,units_sold,promotion_flag
2026-10-01,1,Acme,Grocery,12,0
```

The example requires a matching existing catalog product; it is illustrative input, not a dataset result. Files are UTF-8, limited to 2 MB and 10,000 data rows. Validation includes valid nonfuture dates, known product identifiers, matching product metadata, nonnegative integer sales quantities, binary promotion flags and duplicate protection.

Validation does not write sales or change stock. Import sums units per product across all uploaded dates, locks/checks available stock, deducts stock and inserts sales in one transaction. Invalid input, duplicate product/date records, insufficient stock or an insertion failure rejects/rolls back the import. Ledger entries identify the import and actor. Previously imported historical sales are not retrospectively deducted again.

Revenue is estimated from the product price at import time. It is not a verified reconstruction of historical transaction prices, discounts, taxes or accounting revenue.

### Forecasting

The current page uses operational sales and inventory. Users select a trained product, a supported model or automatic selection, and a horizon. Comparison previews all three models. An explicit generate/save action persists a forecast batch. Model inference loads saved artifacts and does not retrain.

Saved forecasts feed operational Dashboard and Reports. Reorder recommendations refresh every 30 seconds and support manual refresh. Forecasts and advice do not modify inventory or place purchase orders. Replenishment advice is accessed through the Forecasting page.

### AI Model Analytics

This module provides operational model training, evaluations, candidate review and activation controls. It also provides a separate dataset benchmark workflow with dataset inspection, training/backtests, comparisons and category/product/store/horizon filters. The AI Model Analytics page, model training and operational model activation are restricted to Admins.

### Reports

Reports preview and export forecast and current-inventory CSV data. Forecast reports support date and SKU filtering and expose forecast/model version metadata. Inventory reports expose stock balances, thresholds, stock status, product prices, stock value and suppliers, with SKU/stock filters. Inventory reporting describes current balances, not arbitrary historical stock reconstruction.

### Users and activity logs

Admins can create/update accounts, assign roles, reset passwords, activate/deactivate accounts, delete allowed accounts and review activity records. User management records actor, target, action and details. Account/profile image functionality is also present.

## 6. Database model

The database stores retail records, user accounts, sessions, inventory movements, saved forecasts and model evaluation metadata.

| Object | Purpose and principal relationships |
| --- | --- |
| `roles` | Unique role names; one role has many users |
| `users` | Names, unique email, password hash, role, image and active status |
| `auth_sessions` | UUID sessions linked to users, with creation and expiry timestamps |
| `user_activity_log` | Administrative actor/target/action/details; copied emails preserve readable history after account deletion |
| `products` | Unique SKU, name, brand, category, description, price, supplier and image |
| `inventory` | At most one balance per product, minimum threshold and restock/update dates |
| `sales_history` | Product/date quantities, monetary amount and promotion flag; many records belong to a product |
| `forecast_results` | Daily predicted demand, compatibility interval fields and upgraded run/model/version/policy metadata |
| `current_forecast_results` | View exposing each product's newest saved forecast batch |
| `inventory_snapshots` | Daily inventory history used for trend reporting |
| `inventory_movements` | Before/after/delta records with reason, actor and timestamp |
| `forecasting_experiments` | Run ID, fingerprint, timestamp and JSON report |
| `forecasting_models` | Model metadata/artifact references per experiment run |
| `model_evaluations` | Validation/testing metrics with optional product/store/category/horizon dimensions |

Model/evaluation tables are reused for operational experiment metadata; their benchmark-oriented names do not mean operational predictions are dataset predictions. External dataset identifiers never become foreign keys to operational products implicitly.

Forecast saving appends a UUID batch instead of deleting earlier forecasts. The current view selects the latest batch per product, so a shorter new forecast does not expose leftover future days from an older longer batch. Distinguish the forecast batch UUID from the trained model version/run ID.

Products have cascade relationships to inventory, sales and forecasts in the base schema. Therefore, retained forecast history should not be described as an immutable audit archive surviving all product deletion. The movement ledger has a separate structure.

## 7. Three distinct forecasting paths

| Dimension | Operational three-model service | Dataset benchmark | Legacy compatibility |
| --- | --- | --- | --- |
| Main purpose | Live product demand and inventory advice | Controlled external-CSV comparison | Preserve original XGBoost contracts |
| Data | Database sales daily totals | Configured local CSV | Database sales |
| Identity | Operational product ID; internal store label `operational` | Store ID plus Product ID | Original product-based pipeline |
| Algorithms | XGBoost, Random Forest, Prophet | Same three plus seasonal-naive evaluation baseline | XGBoost |
| Evaluation | Shared recursive 7-day validation/test windows | Shared 7/30-day historical backtests | Separate original methodology |
| Forecast persistence | Operational saved batches | Separate experiment artifacts | Compatibility behavior |
| Saved models | Separate versioned operational models | Separate benchmark models and results | Original compatibility models |

Never combine metrics from these paths into one undifferentiated accuracy claim. Dataset continuation forecasts are tied to the dataset's historical endpoint, while operational forecasts use the current business date and recent operational history.

## 8. Operational machine learning methodology

### Target, aggregation and features

The target is **daily units sold for a product**. Multiple same-day records are summed. Absent product-days remain unknown; explicitly recorded zero sales are valid observations.

Tree-model predictors are five calendar variables (weekday, day of month, month, ISO week and weekend), sales lags at 1/7/14/28 days, shifted rolling means over 7/14/28 days, shifted population standard deviations over 7/14 days, and categorical product/store/category identifiers. This is 14 numeric and three categorical input columns before encoding. Trees use training-fitted median imputation and one-hot encoding with unknown-category handling.

Operational Prophet is fitted separately per product and receives the same numeric calendar/lag/rolling regressors. Its native yearly, weekly and daily seasonality switches are disabled in this implementation; calendar regressors encode time effects. Do not copy the benchmark Prophet seasonality settings into the operational methodology.

Promotions are stored in sales records but are not predictors in this three-model feature set. Future prices, holidays and promotions are not supplied as known forecasting covariates. Do not claim promotion-aware forecasting merely because a promotion column exists.

### Splitting, tuning and selection

Training requires at least 100 distinct operational sales dates. Chronological boundaries are selected at 70% and 85% of sorted observed dates. Eligible products need at least 28 pre-validation observations and complete targets for both common seven-day evaluation windows. Ineligible products are reported with reasons.

For each algorithm, candidate configurations are fitted using observations before the validation origin. The candidate with lowest recursive seven-day validation MAE is chosen. It is then fitted on history preceding the test origin and scored on seven unseen dates. Finally, a deployment model is refitted using available history. The deployment refit is not itself the held-out evaluation model.

The active automatic model is the algorithm with lowest overall validation MAE for the operational run. This is not the benchmark's per-series/horizon automatic selector. Test results never choose the active model.

The candidate search currently includes:

| Algorithm | Candidate settings |
| --- | --- |
| XGBoost | 200 trees/depth 5 or 100 trees/depth 3; learning rate 0.05, row and column subsampling 0.8 |
| Random Forest | 200 trees/depth 20/minimum leaf 2/max features 1.0 or 100 trees/depth 10/minimum leaf 5/max features 0.7 |
| Prophet | Changepoint prior scale 0.05 or 0.01 |

Tree models use seed 42 and two estimator threads. This is a limited candidate search, not exhaustive optimization.

### Recursive inference and model lifecycle

Future daily predictions update the history used for subsequent lag/rolling features. Actual labels inside the forecast horizon are not supplied to recursive predictions. Outputs are clipped at zero and checked for finite values. Units can remain fractional expected demand, even though imported sales and physical stock use whole units.

The operational API permits horizons from 1 to 90 days. Measured operational evaluation currently covers seven days; supporting a longer API horizon does not establish its accuracy.

Inference reads recent sales and current inventory, loads a saved model and returns predictions without fitting. Up to 28 intervening unrecorded days can be bridged using disclosed predictions; older history fails explicitly. This bridge is not observed sales data. Version-pinned requests reject an active-version change and require reload.

Runs preserve model artifacts, fitted preprocessing, history snapshots, feature version, parameters, fingerprint, evaluations and matched evaluation predictions. The first successful database-synchronized run activates automatically. Subsequent runs are candidates requiring Admin activation. A completed prior run may be activated for rollback. Activation requires all three artifacts and completed database synchronization.

## 9. Dataset benchmark methodology and provenance

The source CSV contains 76,000 records. Profiling found globally inconsistent categories for all 20 raw Product IDs. The approved identity policy uses the existing `(Store ID, Product ID)` pair, with stable category required within each pair. Matching raw IDs in different stores are not asserted to represent the same item. No majority-category reassignment is performed.

Filtering retains 22,800 Electronics/Furniture records, 16 raw Product IDs, five stores and 30 eligible store-local series. All 30 completed the recorded benchmark; none were skipped. The source URL and whether the data are synthetic remain unverified. Call it a user-supplied retail CSV unless provenance is supplied; a suggested Kaggle origin in older notes is not verified evidence.

The gate validates required columns, identifiers, dates, finite nonnegative integer units, duplicate keys and category stability. Exact duplicate rows may be removed with disclosure; conflicting daily records stop training. Nonessential columns can remain in the cleaned export without becoming model features. Inventory Level, Units Ordered, Demand and Demand Forecast are excluded from prediction inputs.

The benchmark requires at least 200 distinct dates. Defaults include at least 90 historical observations per series and 95% daily coverage. Tree models use the calendar, historical-sales and categorical features described for operational forecasting. Benchmark Prophet uses native weekly additive seasonality, enables yearly seasonality only for a span of at least 730 days, and does not use the operational lag-regressor setup. Its interval-width setting does not establish calibrated intervals because uncertainty simulation and interval evaluation are disabled.

The common split is:

| Partition | Dates | Days |
| --- | --- | ---: |
| Training | 2022-01-01 to 2023-06-16 | 532 |
| Validation | 2023-06-17 to 2023-10-08 | 114 |
| Testing | 2023-10-09 to 2024-01-30 | 114 |

Validation origins are 2023-06-17 and 2023-07-29. Test origins are 2023-10-09 and 2023-11-20. Each partition has only two nonoverlapping 30-day windows, also scored at seven days. Metrics do not cover every date in the held-out partitions. Expanding-origin fits use observations strictly before the origin; later origins may use observations that would have become available by then.

All algorithms and the seasonal-naive baseline share evaluation keys and actual targets. Seasonal naive repeats the previous week's weekday recursively. Failures prevent unequal partial model comparisons from becoming the published complete run.

Global selection minimizes pooled validation MAE. Benchmark automatic forecasting can select a model by the requested series/horizon's validation MAE. Pooled 7/30-day metrics count first-week observations in both horizons, giving that week double weight. Use horizon-specific tables when discussing horizon-specific performance.

## 10. Evaluation metrics

For observed values y and predictions p over n matched observations:

```text
MAE  = sum(abs(y - p)) / n
RMSE = sqrt(sum((y - p)^2) / n)
WAPE = 100 * sum(abs(y - p)) / sum(y)
R²   = 1 - sum((y - p)^2) / sum((y - mean(y))^2)
```

MAE/RMSE are in units sold; lower is better. WAPE is a percentage; lower is better. R² can be negative, indicating poorer squared-error performance than the evaluation mean reference. WAPE is unavailable when actual demand sums to zero. R² is unavailable for constant actuals or fewer than two observations.

Do not convert WAPE into a claimed universal “accuracy percentage” by subtracting it from 100. Report the metric name, forecast horizon, data source, run ID and observation count. Predictive metrics are not business-impact measurements.

## 11. Recorded results: keep the experiments separate

### Operational result recorded in the workflow review

Run `op-20261111T162345Z-31561dd8`, recorded on 12 November 2026 Malaysia time. The review reports 2,160 daily records across 12 eligible products and 180 dates, 1 May to 27 October 2026. Each validation/test evaluation contains 84 matched predictions: 12 products × seven days.

| Model | Validation MAE | Test MAE | Test RMSE | Test R² | Test WAPE |
| --- | ---: | ---: | ---: | ---: | ---: |
| XGBoost | 0.3991 | 1.2746 | 1.5718 | 0.7573 | 23.12% |
| Random Forest | **0.1491** | **1.2627** | 1.6121 | 0.7447 | **22.91%** |
| Prophet | 0.9524 | 1.4620 | 1.7467 | 0.7002 | 26.52% |

Random Forest was selected because of validation MAE. XGBoost has the best test RMSE and R² in this table; there is no single winner on every metric. The records include demo/sample product labels, so these results do not establish general retail performance. This is a historical recorded version, not a claim about which version is active today.

### External-CSV benchmark result

Run `20261111T130638Z-1b9f3f7d`, trained at `2026-11-11T13:09:15.826257+00:00`.

Dataset SHA-256 fingerprint: `96f107b42042d5b21fcae88c7dfc98aab036788aaae73fb3605546cfc06135ff`.

| Model | 7-day MAE | 7-day RMSE | 7-day WAPE | 7-day R² | Observations |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prophet | 29.5472 | 34.8242 | 49.0430% | -0.0638 | 420 |
| Random Forest | 31.8224 | 36.6628 | 52.8193% | -0.1791 | 420 |
| Seasonal naive | 35.4952 | 45.3070 | 58.9156% | -0.8007 | 420 |
| XGBoost | 30.9325 | 35.8142 | 51.3422% | -0.1252 | 420 |

| Model | 30-day MAE | 30-day RMSE | 30-day WAPE | 30-day R² | Observations |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prophet | 26.9320 | 33.6212 | 38.9736% | 0.0642 | 1,800 |
| Random Forest | 28.2348 | 34.3881 | 40.8588% | 0.0210 | 1,800 |
| Seasonal naive | 36.1756 | 46.0808 | 52.3499% | -0.7580 | 1,800 |
| XGBoost | 27.9994 | 34.1728 | 40.5182% | 0.0332 | 1,800 |

Prophet has the lowest reported test MAE in both horizons. The global default remains Random Forest because its pooled validation MAE, 26.4334, is below XGBoost's 26.5448 and Prophet's 27.5170. Choosing Prophet afterward solely because of test performance would violate the stated selection procedure.

Recorded training/prediction durations are XGBoost 8.711/4.253 seconds, Random Forest 84.880/11.573 seconds and Prophet 42.559/3.270 seconds. These timings include multiple evaluation fits and deployment work and depend on hardware/load. They are not universal latency or scalability guarantees.

Weak/negative R² values and substantial WAPE require a restrained conclusion: the system successfully implements comparative forecasting, but the benchmark does not demonstrate strong explained variation or production readiness.

## 12. Replenishment calculations

The shared policy is:

```text
Reorder point = forecast demand during lead time + safety stock
Target stock = forecast demand during lead time + review period + safety stock
Inventory position = current stock + incoming stock - backorders
Suggested order = max(target stock - inventory position, 0)
```

The forecast must cover the full lead-time plus review-period window. For example, ten lead-time days plus seven review days require at least 17 predictions; a seven-day forecast is insufficient. Safety stock, incoming stock and backorders are entered assumptions, not a completed supplier/order-management subsystem. Operational current stock comes from the database, overriding client stock assumptions; benchmark stock is an entered scenario.

Without an optional supplier policy, advice uses the remaining saved forecast demand minus current stock, floored at zero. Stored advice is recomputed against current balances. Insufficient remaining policy coverage requests a new forecast instead of presenting an unsupported order quantity.

Advice is advisory, may retain decimals and does not perform supplier pack-size rounding, submit purchase orders or change balances. There is no measured validation of supplier or stockout outcomes.

## 13. Authentication, authorization and integrity

Passwords use bcrypt hashes. JWTs use HS256 with configured issuer/audience and a one-day expiry. Tokens include a UUID session reference; protected requests verify the database session, user activation and current role. Logout/revocation can invalidate a session before token expiry. The backend rejects missing/expired/invalid tokens, denies unauthorized roles and reports verification outages separately.

FastAPI uses the backend session-validation endpoint, and the Express forecasting gateway forwards authorization. Training/activation require Admin authorization. Database access uses server-side TLS configuration. Schemas enable row-level security and revoke browser-role grants for protected objects while privileged server connections enforce application permissions.

Transactions and locking protect receipts and imports; foreign keys, uniqueness and indexes support integrity and queries. Training versions and saved forecast batches provide traceability. These mechanisms are implementation safeguards, not evidence of a completed independent security audit, penetration test or regulatory certification.

Environment credentials, JWT secrets, private connection strings and user passwords must not appear in a report. A public database CA certificate is not a database credential.

## 14. Interfaces and service responsibilities

The application provides Login, Dashboard, Inventory, Sales, Forecasting, AI Model Analytics, Reports and Users screens. AI Model Analytics and Users are restricted to Admins.

The web backend handles authentication, product and inventory management, sales validation and imports, dashboard information, reporting and account administration. It forwards authorized forecasting requests to the AI service. The AI service handles model training, evaluation, activation and prediction. Operational training, external-dataset experiments and older compatibility operations are separate workflows.
## 15. Testing and strength of evidence

The repository contains Node backend regression tests, Python forecasting tests, frontend lint/build commands and opt-in PostgreSQL integration tests. Coverage includes permissions, sessions, CSV validation, duplicate/stock handling, transaction rollback, user safeguards, reporting, forecasting features, recursive predictions, model versioning, selection and replenishment.

Historical evidence must be dated and kept separate:

| Record | Reported scope/result |
| --- | --- |
| Initial forecasting validation, 11 November 2026 | 30 Python tests; 55 backend passes and one optional skip; frontend lint/build passed |
| Workflow review, 12 November 2026 | 39 Python tests; 65 backend passes including optional integration tests; frontend lint/build passed |
| Subsequent workflow update | 68 backend passes including temporary-table PostgreSQL checks; frontend lint/build passed |
| Earlier backend test record | Earlier 55 passes, one skipped; not the latest documented count |
| Earlier Python test record | Earlier 30-test successful run |
| Original compatibility test record | Ten original forecasting tests; do not add this to the overlapping suite total |

Browser checks described in prior reviews used isolated authentication/API stubs with actual model outputs in relevant cases. Separate live inference and database publication checks were recorded. This is not evidence of a fully authenticated production browser workflow. Screenshots are not supplied by this text. Do not claim to have viewed them or use them as figures unless they are provided separately.

These results are historical and were not rerun for this handoff. Avoid stating that the current working tree has passed all checks based solely on older logs.

Software verification includes frontend code-quality and production-build checks, backend regression tests, Python forecasting tests and optional database integration checks. Temporary-table integration tests do not establish that every production configuration is correct.

## 16. Deployment and operational constraints

The documented development environment uses Windows PowerShell, Node.js and Python 3.12 or later. Deployment requires compatible dependencies, database connection settings, authentication secrets and communication between the web backend and AI service. Secret values must not appear in a report.

The backend and AI service run separately. Some frontend service addresses currently refer to the local development machine and require deployment configuration. Model-training coordination is held within one AI-service process; multiple workers are not an established scaling strategy.

Saved trained models, preprocessing and training snapshots are retained separately from application code. Application code and database metadata alone cannot restore the fitted forecasting service. Back up model artifacts and database metadata together.

Dataset training requires a valid explicitly configured source and does not silently substitute demonstration data. Benchmark results may remain locally available if database publication fails. Operational activation requires completed database synchronization.
## 17. Limitations and proposed future work

The following limitations are supported by implementation or recorded evidence:

- Operational evaluation is seven-day recursive evaluation; longer-horizon accuracy is unverified.
- Calibrated prediction intervals are not established. Compatibility interval columns do not prove interval validity.
- The dataset benchmark has only two origins per held-out partition and weak R² results.
- Dataset provenance and synthetic status remain unresolved.
- Operational measurements involve a limited demo/sample history and cannot establish broad generalization.
- Missing/stale observations constrain forecasting, and products without eligible training history cannot be forecast by the deployed version.
- The operational comparison does not report the seasonal-naive baseline used by the separate dataset benchmark.
- Price-at-import revenue estimates can differ from true historical revenue.
- Sales imports deduct historical uploaded quantities from current stock; this requires careful operating procedures when onboarding existing history.
- Supplier policy inputs are assumptions; ordering, supplier delivery performance, pack sizes and service-level optimization are outside the implemented workflow.
- Local model files, uploads, localhost API references and an in-process queue limit deployment portability and scaling.
- Historical verification includes stubbed browser tests, not a full production authenticated browser exercise.
- Existing build notes report a main-bundle size warning; a successful build does not remove that performance concern.

Potential future work includes verified business datasets, more rolling origins, operational seasonal-naive comparisons, 30/90-day operational validation, prediction-interval calibration, monitoring forecast drift, approved future promotion/holiday/price covariates, supplier/order integration, configurable frontend API addresses, durable job scheduling and real-user end-to-end tests. Present these as proposals, not existing features.

## 18. Recommended production model lifecycle

This section contains recommendations. It does not claim that all readiness checks or proposed improvements are already implemented.

### Research and daily operation

Keep operational forecasting as the everyday business feature. Retain operational model training, evaluation and approval for Admins. External-dataset experiments can remain a separate research feature for algorithm comparisons and academic reporting.

An algorithm is a learning method, such as Random Forest. A trained model is the saved result of that method learning from particular data. A benchmark-trained model can be saved, but its results do not establish suitability for another retailer. The current benchmark and operational workflows use separate product identities, saved models and some different model configurations. Automatic transfer of benchmark models into operational forecasting is not established.

Reuse the training approach and train operational models on genuine historical sales from the intended store. Historical store data can be used before launch; there is no need to collect all training history after deployment. Initial historical imports must be reconciled with current stock because the current import process deducts uploaded sales quantities.

### Prediction and retraining

Forecast requests load a saved trained model and use recent sales to predict future demand. They do not retrain the model. New sales change prediction inputs; retraining separately updates the learned model. Evaluate replacement candidates periodically or when monitoring shows sustained deterioration, rather than retraining for every forecast request.

### Readiness checks

1. Check sales quality, product identities, duplicate records and missing dates. Distinguish recorded zero sales from unknown observations. Sales during stockouts may understate customer demand.
2. Train on earlier dates, select settings using later validation dates and evaluate on unseen future dates. Repeat across several historical forecasting dates to assess consistency.
3. Compare with a simple baseline, such as repeating sales from the corresponding weekday of the previous week. Adding this baseline to operational evaluation is proposed work.
4. Evaluate the intended horizon and inspect errors per product, overall errors and persistent overprediction or underprediction. Seven-day evaluation does not establish 30- or 90-day accuracy.
5. Define acceptable errors according to replenishment needs. There is no universal accuracy percentage that certifies readiness. Passing software tests does not prove forecast quality.
6. Run a monitored pilot: save forecasts before actual sales arrive, compare them afterward and retain human review of replenishment advice.
7. Review a version before activation, retain its model, preprocessing and evaluation records, and preserve a previous version for rollback. Requiring review of the first version is a proposed improvement: the current implementation automatically activates the first successful database-synchronized operational run.

Minimum training-history requirements establish eligibility, not representative data or reliable accuracy. Recorded sample-data results must not be presented as proof of real-store performance.
