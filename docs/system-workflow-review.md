# System workflow review and fixes

> Subsequent user feedback changed sales imports to deduct inventory, removed manual sale entry, and made Forecasting live-only. See [the current behavior and UI update](workflow-feedback.md). This report records the earlier review and its validation results.

Reviewed and verified on 12 November 2026 (Malaysia time). Existing uncommitted benchmark/frontend work was preserved. No existing sales, inventory balances, forecast rows or trained models were deleted or overwritten.

## Existing implementation

React calls an authenticated Express gateway. Express and FastAPI use server-side TLS connections to Supabase PostgreSQL; application JWTs and database sessions enforce Admin and Store Manager roles. This is not a browser Supabase client or Supabase Auth integration.

Product CRUD and CSV product imports already write products/inventory transactionally. Historical sales CSV validation already checks dates, identifiers, metadata, duplicates and quantity ranges, imports atomically, and leaves inventory unchanged. Daily inventory snapshots, dashboard queries, CSV reports, role checks, and protected training endpoints already existed.

There were two AI paths: an original database-sales XGBoost pipeline and an independent, versioned XGBoost/Random Forest/Prophet CSV benchmark. The benchmark already used chronological evaluation, shared targets, preserved artifacts and validation-based selection. Its forecasting UI used historical snapshots and entered stock scenarios, deliberately disconnected from operational forecasts. These valid benchmark features remain available.

The live inspection found 15 products, 13 inventory rows, and 2,160 sales rows covering 180 dates (1 May–27 October 2026) across 12 products. Existing product names include demo labels; results on these records do not establish production accuracy.

## Findings and corrections

| Area | Cause found in code or live schema | Correction |
| --- | --- | --- |
| New sales | Sales supported CSV imports/listing, with no transaction entry path | Added a protected current-sale endpoint and form; one transaction locks the product, conditionally deducts stock, records the sale, and rolls back on failure. Overselling is rejected. |
| Receipts | Editing an absolute stock balance was the available replenishment action | Added a protected receipt endpoint/form that increments the balance and records the local receipt date. |
| Inventory history | Snapshots retain one balance per product/date, losing intermediate movements | Added an RLS-protected movement ledger and trigger capturing initial balances, every quantity change and deletion. Sale/receipt records include the actor and reason. Historical movements are not fabricated. |
| Missing inventory | Two products had no inventory row; updates silently affected zero rows | Display zero/default thresholds consistently; product edits create the missing inventory row. Receipts can initialize it; sales require available stock. Dashboard alerts include missing balances. |
| Sales preprocessing | Raw sales rows were passed to the old prediction path; multiple transactions could be ambiguous | Aggregate by product/day for both old and new operational paths. Same-day transactions add to the target. Imports retain their existing duplicate-day protection. |
| Three-model integration | Only the CSV benchmark had all three models, while operational forecasting used the legacy model | Added a versioned operational service using the existing three algorithms, feature definitions, evaluation helpers, queue and metadata tables. CSV identifiers are never implicitly mapped to operational products. |
| Fair features | Existing benchmark Prophet used its native calendar representation while trees used lags | Operational Prophet explicitly receives the same numeric calendar/lag/rolling regressors as the trees; its separate per-product models represent series identity. Tree models encode product/category identity. All predict the same daily units target. |
| Training/selection | No three-model Admin training/activation workflow existed for Supabase sales | Added shared chronological validation/testing, validation-MAE selection, immutable artifact directories, database metadata sync, and explicit candidate activation after the first deployment. Failed sync/training preserves the active run. |
| Live inference | CSV models continued from dataset snapshots | Operational inference loads saved models and fetches latest daily Supabase sales and inventory on every request. It never trains or fits. Version-pinned requests reject changes to the active version. |
| Forecast history | The original save controller deleted current/future rows before saving | Replaced deletion with append-only forecast batches, model/version metadata and a current-run view. A shorter new run cannot expose leftover days from the earlier longer run. |
| Recommendations | Stored suggested reorder values captured stock at generation time | Recalculate advice against current inventory and the current saved forecast. Forecasting refreshes advice every 30 seconds and offers manual refresh; Dashboard refresh reads it in the same database snapshot. Incomplete optional supplier-policy coverage requests a new forecast. |
| Reporting | Active UI forecasts never reached operational dashboard/report tables | Live forecast saving now feeds the existing tables. Dashboard and Reports select the current batch; reports expose model/version metadata. Benchmark previews remain separate. |
| Legacy retraining | Training at the default path replaced the original model file | The legacy API now saves new version directories and a pointer, preserving the original `model.pkl`. |

## Final end-to-end workflow

1. Create/import products and starting balances. All subsequent balance changes are recorded by the inventory movement trigger, and existing daily snapshots continue to update.
2. Record receipts to increase stock. Record current sales to decrease stock and append sales history atomically. Historical CSV imports append validated history without touching stock.
3. An Admin starts three-model training from AI Model Analytics. The service reads daily Supabase sales totals, keeps missing days unknown, and uses common chronological observations for all algorithms. No stock/sale event automatically starts training.
4. All three models are tuned on validation MAE, tested on separate dates, then refit on available history for deployment. Save their fitted preprocessing, models, snapshot, parameters, MAE/RMSE/R²/WAPE and evaluation predictions in a new version directory. Synchronize metadata to the existing three experiment tables.
5. The first successful synchronized run activates its evaluated best model. Later runs are reviewable candidates; an Admin explicitly activates the candidate. Prior versions and metrics remain available. The activation API accepts a previous completed run ID for rollback.
6. Forecasting defaults to operational sales/inventory. Select the active best model or any of the other two, plus a product and horizon. Fetch current sales, load the saved model, and recursively predict daily units without retraining. The comparison action previews all three with identical stock/history assumptions.
7. Saving a forecast appends a batch to `forecast_results`. The current-run view displays that product's newest batch while retaining history. Predictions, model version and optional stock policy are stored together.
8. Calculate advisory reorder quantities from remaining predicted demand and current stock. Optional lead/review/safety/incoming/backorder policy is supported by the API. Do not create purchase orders or change stock from forecasts/advice.
9. Dashboard and Reports read operational data and current forecast batches. New sales are available for the next explicit training job.

## Model results actually measured

Version: `op-20261111T162345Z-31561dd8` (12 November 2026 MYT). All 12 series were eligible; 2,160 operational daily records were used. Each validation/test window contains 84 matched predictions (12 products × 7 days). The chronological split uses the first 70% of observed dates for training, validation origin at 70%, and a separate test origin at 85%. Each origin forecasts seven days recursively without observing the future actuals. Deployment refits happen only after evaluation.

| Model | Validation MAE | Test MAE | Test RMSE | Test R² | Test WAPE |
| --- | ---: | ---: | ---: | ---: | ---: |
| XGBoost | 0.3991 | 1.2746 | 1.5718 | 0.7573 | 23.12% |
| Random Forest | **0.1491** | 1.2627 | 1.6121 | 0.7447 | 22.91% |
| Prophet | 0.9524 | 1.4620 | 1.7467 | 0.7002 | 26.52% |

Random Forest is active because it has the lowest validation MAE. Test scores did not select the model. The separate CSV benchmark artifacts and original legacy model remain untouched.

Live inference was verified for all three models against actual Supabase reads. A genuine seven-day Random Forest forecast for operational product 10 was saved as batch `cb096bcc-625a-4451-ac28-5b8d6cc5d83a`. Dashboard, Reports, stored version metadata and dynamic recommendations were then verified against Supabase. Sales row count and total inventory were unchanged. This added seven forecast rows and new model/evaluation metadata; it did not replace existing records.

## Files changed for this review

| Layer | Files |
| --- | --- |
| AI | `ai-service/main.py`, `train_model.py`, new `operational.py`, `operational_api.py`, `test_operational.py`, `verify_operational.py`; test isolation/preservation adjustments in `test_benchmark.py` and `test_forecasting.py` |
| Database | New `database/workflow.sql` and `backend/scripts/setup-workflow.js`; applied and verified on the configured Supabase database |
| Backend | `controllers/forecastController.js`, `productController.js`, `dashboardController.js`, `reportController.js`; `routes/forecastRoutes.js`, `salesRoutes.js`, `productRoutes.js`; new `utils/stockTransaction.js`, `forecastAdvice.js` |
| Verification | New `backend/tests/workflow.test.js`, `workflow-live.test.js`, `operational-controller.test.js`; updated `inventory.test.js`, `recommendations.test.js`, `dashboard-live.test.js`; new scripts `audit-workflow.js`, `verify-operational-workflow.js` |
| Frontend | New `components/StockTransaction.jsx`, `OperationalModels.jsx`, `OperationalForecast.jsx`; updated `components/Layout.jsx`, pages `Sales.jsx`, `Inventory.jsx`, `Forecasting.jsx`, `Forecasting.css`, `ModelAnalytics.jsx`, `Dashboard.jsx`, `Reports.jsx` |
| Documentation/runtime | `README.md`, `.gitignore`, this report and desktop/mobile screenshots under `docs/screenshots/operational-forecast-*` |

The initial working tree already contained benchmark, dependency, routing and other frontend changes; those were not discarded. No commit, deployment, dependency upgrade or new AI algorithm was introduced.

## Verification and remaining limits

- Backend suite: **65 tests passed**, including both optional PostgreSQL integration tests. Live stock tests use temporary tables/triggers; no live stock or sales fixtures are inserted.
- Python suite: **39 tests passed**, covering existing benchmark/legacy behavior, all three operational models, shared targets, past-only recursion, stale/untrained/version errors, role guards, sync-failure preservation and inference without fitting.
- Frontend ESLint and production build passed. Vite retains a bundle-size warning; no redesign or unrelated bundling change was made.
- Browser checks passed for forecast save/comparison payloads, advice refresh, benchmark switching, sales/receipt forms and model controls. Forecasting was checked at 1440/900/390/320px with no page overflow or runtime errors; desktop/mobile screenshots were inspected. Browser API responses were isolated stubs populated with real saved-model results, not a full production browser session.
- Live inference and database publication/report verification passed separately. Application authentication remains covered by API tests; a real-user authenticated browser session was not exercised.
- Operational sales currently stop on 27 October. Live forecasts disclose the predicted bridge to today's date. Import actual recent sales to improve reliability. Histories older than 28 days fail explicitly rather than silently forecasting far beyond observed data.
- Three catalog products lack eligible sales histories. They need observed history and subsequent Admin training before model comparisons are available. Two still lack inventory rows; the review did not invent balances or backfill them.
- Operational evaluation is currently seven-day recursive evaluation. Thirty-day operational accuracy and calibrated confidence bounds remain unverified. Existing CSV benchmarks retain their own 7/30-day evaluation. Current demo/sample data is not evidence of real-world demand accuracy or supplier outcomes.
- Numeric preprocessing is fit separately on each training partition, then saved with deployment artifacts. Missing days are unknown, and quantities of zero must be recorded explicitly if they are known observations.
- Keep one FastAPI worker for the shared in-process queue. Server model directories and Supabase metadata must be backed up together; binaries are not stored in the database or Git.
- Existing activity/snapshot history is preserved. The new movement ledger begins at installation and cannot reconstruct earlier individual movements.
- The working `.venv-forecast` environment was used; the older virtual environments still refer to unavailable interpreters. Python emits existing optional Plotly and Starlette/httpx deprecation messages. These did not fail tests or inference.

Run `backend/scripts/setup-workflow.js` after the experiment/base schema on another installation before using the new controllers. Database objects keep the existing privileged-server access model, RLS and revoked browser grants; see [Supabase RLS documentation](https://supabase.com/docs/guides/database/postgres/row-level-security) for the underlying access mechanism.
