# Forecasting extension file manifest

Repository changes present at delivery. The `dataset/` audit files include the earlier inspection work from this conversation.

| File | Change |
| --- | --- |
| `.gitignore` | Modified |
| `ai-service/.env.example` | Modified |
| `ai-service/benchmark/__init__.py` | New |
| `ai-service/benchmark/api.py` | New |
| `ai-service/benchmark/dataset.py` | New |
| `ai-service/benchmark/evaluation.py` | New |
| `ai-service/benchmark/experiment.py` | New |
| `ai-service/benchmark/export_results.py` | New |
| `ai-service/benchmark/features.py` | New |
| `ai-service/benchmark/models.py` | New |
| `ai-service/benchmark/persistence.py` | New |
| `ai-service/experiments/latest.json` | New |
| `ai-service/experiments/metrics/20261111T130638Z-1b9f3f7d.json` | New |
| `ai-service/main.py` | Modified |
| `ai-service/replenishment.py` | New |
| `ai-service/requirements-lock.txt` | Modified |
| `ai-service/requirements.txt` | Modified |
| `ai-service/test_benchmark.py` | New |
| `backend/controllers/forecastController.js` | Modified |
| `backend/routes/forecastRoutes.js` | Modified |
| `backend/scripts/setup-forecasting-experiments.js` | New |
| `backend/tests/forecast-benchmark.test.js` | New |
| `database/forecasting_experiments.sql` | New |
| `dataset/profile_dataset.cjs` | New |
| `dataset/reports/cleaning_report.json` | New |
| `dataset/reports/inspection_and_plan.md` | New |
| `dataset/reports/product_category_conflicts.json` | New |
| `dataset/reports/profile.json` | New |
| `dataset/reports/sku_store_coverage.json` | New |
| `docs/forecasting-experiments.md` | New |
| `docs/forecasting-files.md` | New |
| `docs/forecasting-results.md` | New |
| `docs/forecasting-validation.md` | New |
| `docs/screenshots/model-analytics-desktop.png` | New |
| `docs/screenshots/model-analytics-mobile.png` | New |
| `frontend/package-lock.json` | Modified |
| `frontend/package.json` | Modified |
| `frontend/src/App.jsx` | Modified |
| `frontend/src/components/Layout.jsx` | Modified |
| `frontend/src/pages/ModelAnalytics.css` | New |
| `frontend/src/pages/ModelAnalytics.jsx` | New |
| `frontend/src/pages/Recommendations.jsx` | Modified |
| `frontend/src/utils/permissions.js` | Modified |
| `README.md` | Modified |

Generated local artifacts excluded from Git: the processed CSV, versioned fitted models, filtered history, daily evaluation predictions, generated forecast JSON and the working `.venv-forecast` environment. The original source CSV is unchanged. Local `ai-service/.env` has dataset/identity configuration and database synchronization enabled; credentials are not included in this manifest.
