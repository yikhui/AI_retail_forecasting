# Validation record — 11 November 2026

The actual CSV was profiled with the existing strict Node CSV parser and independently checked with PowerShell Import-Csv. Category totals and series observations match the source's 76,000 rows. Under the approved store-local policy the Python gate exported 22,800 Electronics/Furniture records. The source fingerprint is recorded in the reports.

All three models trained, validated, tested and persisted successfully on the real filtered CSV. Each completed all 30 common eligible series; no series were skipped. Their complete test observation keys and actuals are identical to each other and the seasonal-naive baseline. Metrics were exported from the actual completed run rather than typed into the UI.

| Check | Result |
| --- | --- |
| Python unittest suite | 30 passed, including original 10 forecasting tests |
| Backend Node tests | 55 passed; 1 optional live test skipped; 0 failed |
| Frontend ESLint | Passed, exit 0 |
| Frontend Vite production build | Passed, exit 0 |
| Dataset audit consistency and independent category counts | Passed |
| Supabase schema/RLS setup | Applied; 3 benchmark tables have RLS enabled and no PUBLIC/anon/authenticated grants |
| Supabase experiment sync | Verified 3 models, 536 evaluation rows and matching dataset fingerprint |
| Desktop browser | Five real-result charts, filters, auto forecast, explicit Prophet forecast and all-model reorder comparison passed |
| Mobile browser | 390px viewport, no page overflow after responsive layout settles, no page errors |
| Screenshots | 1440 × 3261 desktop; 390 × 6081 mobile |

The browser harness used preview authentication stubs with the actual local AI-service results. Production authentication was not bypassed or modified. API and backend tests separately verified session forwarding, missing-auth rejection, Store Manager training rejection and Admin access. This does not constitute a real signed-in browser session test against the live backend.

The new analytics bundle is loaded only on its route. Vite still reports a warning for the existing main bundle exceeding 500 kB; the build succeeds. Prophet's optional interactive Plotly integration is not installed; the application uses Chart.js and does not depend on that plotting integration. The legacy virtual environment remains broken; `.venv-forecast` is the tested working environment.

No evidence here establishes real-world forecast accuracy, source provenance/synthetic status, or supplier-outcome validity. Test R² values are weak, including negative values. Only two complete origins per partition were evaluated. See the methodology and measured result tables for their exact scope.
