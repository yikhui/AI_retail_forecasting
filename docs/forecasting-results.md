# Actual benchmark results

Run: `20261111T130638Z-1b9f3f7d`. Trained at 2026-11-11T13:09:15.826257+00:00.

Dataset fingerprint: `96f107b42042d5b21fcae88c7dfc98aab036788aaae73fb3605546cfc06135ff`.

22,800 Electronics/Furniture records; 16 raw Product IDs; 5 stores; 30 eligible store-local identities. 0 skipped series. All selected models completed the same observations.

Identity policy: the user approved Store ID × Product ID as the identity on 11 November 2026. Category is stable within each pair. Global category conflicts remain reported; no majority reassignment was used.

- Training: 2022-01-01 through 2023-06-16.
- Validation: 2023-06-17 through 2023-10-08.
- Testing: 2023-10-09 through 2024-01-30.

Validation origins: 2023-06-17, 2023-07-29.
Test origins: 2023-10-09, 2023-11-20.

Only two complete, nonoverlapping windows per partition were evaluated; these metrics do not summarize every day in the test partition.

## 7-day held-out test comparison

| Model | MAE | RMSE | WAPE (%) | R² | Observations |
| --- | ---: | ---: | ---: | ---: | ---: |
| prophet | 29.5472 | 34.8242 | 49.0430 | -0.0638 | 420 |
| random_forest | 31.8224 | 36.6628 | 52.8193 | -0.1791 | 420 |
| seasonal_naive | 35.4952 | 45.3070 | 58.9156 | -0.8007 | 420 |
| xgboost | 30.9325 | 35.8142 | 51.3422 | -0.1252 | 420 |

## 30-day held-out test comparison

| Model | MAE | RMSE | WAPE (%) | R² | Observations |
| --- | ---: | ---: | ---: | ---: | ---: |
| prophet | 26.9320 | 33.6212 | 38.9736 | 0.0642 | 1800 |
| random_forest | 28.2348 | 34.3881 | 40.8588 | 0.0210 | 1800 |
| seasonal_naive | 36.1756 | 46.0808 | 52.3499 | -0.7580 | 1800 |
| xgboost | 27.9994 | 34.1728 | 40.5182 | 0.0332 | 1800 |

## Selection and computational performance

Global default: **random_forest**, selected using lowest pooled validation MAE. Per-series automatic selection independently minimizes that series/horizon validation MAE among trained models. The first seven days contribute to both horizons in pooled metrics, so they receive double weight. The model with the lowest test error is not used to override validation-based selection.

| Model | Validation MAE | Training seconds | Prediction seconds | Successful series | Failed series |
| --- | ---: | ---: | ---: | ---: | ---: |
| xgboost | 26.5448 | 8.711 | 4.253 | 30 | 0 |
| random_forest | 26.4334 | 84.880 | 11.573 | 30 | 0 |
| prophet | 27.5170 | 42.559 | 3.270 | 30 | 0 |

Training time includes both validation candidates, final test-origin fits and deployment refit. Prediction time includes candidate validation and final testing predictions. Hardware load affects durations; they are not a strict estimator-only speed ranking.

Metrics are actual measured local results, not proof of real-world performance. Some R² scores are negative and explained variation is weak. Source synthetic status is unverified. The seasonal-naive baseline is included on the same observations. No supplier-outcome validation was performed.

The complete machine-readable report, with per-category, horizon, validation and SKU/store metrics, is in `ai-service/experiments/metrics/20261111T130638Z-1b9f3f7d.json`. Versioned fitted artifacts, source-filtered history, backtest observations and generated forecasts are stored locally under `ai-service/experiments/runs/20261111T130638Z-1b9f3f7d/` (ignored by Git).
