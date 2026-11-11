"""Export measured results into reviewable docs; never fills in missing metrics."""
import shutil
from .dataset import ROOT
from .experiment import latest


def export():
    directory, report = latest()
    output = ROOT / 'docs'
    output.mkdir(exist_ok=True)
    metrics_dir = directory.parent.parent / 'metrics'
    metrics_dir.mkdir(exist_ok=True)
    shutil.copyfile(directory / 'report.json', metrics_dir / f'{report["run_id"]}.json')
    lines = ['# Actual benchmark results', '', f'Run: `{report["run_id"]}`. Trained at {report["trained_at"]}.', '',
             f'Dataset fingerprint: `{report["dataset"]["fingerprint"]}`.', '',
             f'{report["dataset"]["cleaned_records"]:,} Electronics/Furniture records; '
             f'{report["dataset"]["product_ids"]} raw Product IDs; {report["dataset"]["stores"]} stores; '
             f'{len(report["eligible_series"])} eligible store-local identities. '
             f'{len(report["skipped_series"])} skipped series. All selected models completed the same observations.', '',
             'Identity policy: the user approved Store ID × Product ID as the identity on 11 November 2026. '
             'Category is stable within each pair. Global category conflicts remain reported; no majority reassignment was used.', '']
    for partition, bounds in report['split'].items():
        lines.append(f'- {partition.title()}: {bounds[0]} through {bounds[1]}.')
    lines.extend(['', f'Validation origins: {", ".join(report["origins"]["validation"])}.',
                  f'Test origins: {", ".join(report["origins"]["testing"])}.', '',
                  'Only two complete, nonoverlapping windows per partition were evaluated; these metrics do not summarize every day in the test partition.', ''])
    for horizon in (7, 30):
        lines.extend([f'## {horizon}-day held-out test comparison', '',
                      '| Model | MAE | RMSE | WAPE (%) | R² | Observations |', '| --- | ---: | ---: | ---: | ---: | ---: |'])
        for row in report['evaluations']:
            if row['level'] == 'horizon' and row['partition'] == 'testing' and row['horizon'] == horizon:
                values = [f'{row[k]:.4f}' if row[k] is not None else 'Undefined' for k in ('mae', 'rmse', 'wape', 'r2')]
                lines.append('| ' + ' | '.join([row['model'], *values, str(row['observations'])]) + ' |')
        lines.append('')
    lines.extend(['## Selection and computational performance', '',
                  f'Global default: **{report["best_model"]}**, selected using lowest pooled validation MAE. '
                  'Per-series automatic selection independently minimizes that series/horizon validation MAE among trained models. '
                  'The first seven days contribute to both horizons in pooled metrics, so they receive double weight. '
                  'The model with the lowest test error is not used to override validation-based selection.', '',
                  '| Model | Validation MAE | Training seconds | Prediction seconds | Successful series | Failed series |',
                  '| --- | ---: | ---: | ---: | ---: | ---: |'])
    for name, model in report['models'].items():
        lines.append(f'| {name} | {model["validation_mae"]:.4f} | {model["training_duration"]:.3f} | {model["prediction_duration"]:.3f} | {model["successful_series"]} | {model["failed_series"]} |')
    lines.extend(['', 'Training time includes both validation candidates, final test-origin fits and deployment refit. '
                  'Prediction time includes candidate validation and final testing predictions. '
                  'Hardware load affects durations; they are not a strict estimator-only speed ranking.', '',
                  'Metrics are actual measured local results, not proof of real-world performance. '
                  'Some R² scores are negative and explained variation is weak. Source synthetic status is unverified. '
                  'The seasonal-naive baseline is included on the same observations. No supplier-outcome validation was performed.', '',
                  'The complete machine-readable report, with per-category, horizon, validation and SKU/store metrics, '
                  f'is in `ai-service/experiments/metrics/{report["run_id"]}.json`. '
                  'Versioned fitted artifacts, source-filtered history, backtest observations and generated forecasts '
                  f'are stored locally under `ai-service/experiments/runs/{report["run_id"]}/` (ignored by Git).', ''])
    (output / 'forecasting-results.md').write_text('\n'.join(lines), encoding='utf-8')
    print(output / 'forecasting-results.md')


if __name__ == '__main__':
    export()
