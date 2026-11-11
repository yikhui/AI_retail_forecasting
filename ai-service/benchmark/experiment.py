"""Reproducible expanding-origin validation, untouched testing, deployment refit."""
import argparse
from datetime import datetime, timezone
from importlib.metadata import version
import json
import os
from pathlib import Path
import uuid

import joblib
import pandas as pd
from prophet.serialize import model_to_json, model_from_json

from train_model import save_artifact
from .dataset import BASE, load_dataset, chronological_split, origins, eligibility
from .features import FEATURES, FEATURE_VERSION
from .models import MODELS, CANDIDATES, fit, predict
from .evaluation import metrics, summarize

EXPERIMENTS = BASE / 'experiments'


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2, allow_nan=False), encoding='utf-8')
    os.replace(temporary, path)


def score_origin(name, trained, df, origin, keys, partition):
    predicted, duration = predict(name, trained, df[df.date < origin], origin, keys)
    actual = df[['product_id', 'store_id', 'date', 'units_sold']]
    joined = predicted.merge(actual, on=['product_id', 'store_id', 'date'], validate='one_to_one').rename(columns={'units_sold': 'actual'})
    if len(joined) != 30 * len(keys):
        raise ValueError('Incomplete common evaluation observations')
    joined['origin'], joined['model'], joined['partition'] = origin, name, partition
    observations = []
    for horizon in (7, 30):
        part = joined[joined.date < origin + pd.Timedelta(days=horizon)].copy()
        part['horizon'] = horizon
        observations.append(part)
    return pd.concat(observations, ignore_index=True), duration


def train_experiment(selected=None, progress=None, dataset=None):
    selected = selected or list(MODELS)
    if len(set(selected)) != len(selected) or not selected or set(selected) - set(MODELS):
        raise ValueError('Select unique models from xgboost, random_forest, prophet')
    notify = progress or (lambda message: print(message, flush=True))
    df, profile = load_dataset(dataset)
    split = chronological_split(df)
    validation_origins, test_origins = origins(split['validation']), origins(split['testing'])
    keys, skipped = eligibility(df, validation_origins + test_origins)
    eligible_index = pd.MultiIndex.from_tuples(keys)
    df = df[pd.MultiIndex.from_frame(df[['product_id', 'store_id']]).isin(eligible_index)].copy()
    run_id = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8]
    directory = EXPERIMENTS / 'runs' / run_id
    directory.mkdir(parents=True)
    observations, tuning, metadata = [], {}, {}
    for name in selected:
        trials = []
        total_training, total_prediction = 0., 0.
        for number, parameters in enumerate(CANDIDATES[name]):
            notify(f'{name}: validation candidate {number + 1}/{len(CANDIDATES[name])}')
            trial = []
            for origin in validation_origins:
                trained, duration = fit(name, df[df.date < origin], parameters, keys)
                total_training += duration
                scored, elapsed = score_origin(name, trained, df, origin, keys, 'validation')
                total_prediction += elapsed
                trial.append(scored)
            trial = pd.concat(trial, ignore_index=True)
            trials.append((metrics(trial.actual, trial.predicted)['mae'], parameters, trial))
        best = min(trials, key=lambda result: result[0])
        tuning[name] = [dict(parameters=t[1], validation_mae=t[0]) for t in trials]
        observations.append(best[2])
        notify(f'{name}: final test windows (parameters locked by validation MAE)')
        for origin in test_origins:
            trained, duration = fit(name, df[df.date < origin], best[1], keys)
            total_training += duration
            scored, elapsed = score_origin(name, trained, df, origin, keys, 'testing')
            observations.append(scored); total_prediction += elapsed
        notify(f'{name}: refit deployment artifact on available history')
        trained, deployed_duration = fit(name, df, best[1], keys)
        model_path = directory / 'models' / name
        model_path.mkdir(parents=True)
        if name == 'prophet':
            for (product, store), model in trained.items():
                # Raw IDs are metadata; safe filenames use a hash, never user input paths.
                (model_path / f'{series_filename(product, store)}.json').write_text(model_to_json(model), encoding='utf-8')
        else:
            save_artifact(dict(feature_version=FEATURE_VERSION, features=FEATURES,
                               fingerprint=profile['fingerprint'], pipeline=trained), model_path / 'pipeline.joblib')
        metadata[name] = dict(parameters=best[1], validation_mae=best[0],
                              training_duration=total_training + deployed_duration,
                              deployment_training_duration=deployed_duration,
                              prediction_duration=total_prediction,
                              eligible_series=len(keys), successful_series=len(keys),
                              failed_series=0, skipped_series=len(skipped),
                              artifact_path=str(model_path.relative_to(BASE)))
    for partition, starts in [('validation', validation_origins), ('testing', test_origins)]:
        for origin in starts:
            scored, _ = score_origin('seasonal_naive', None, df, origin, keys, partition)
            observations.append(scored)
    all_observations = pd.concat(observations, ignore_index=True)
    all_observations.to_csv(directory / 'predictions.csv', index=False)
    df.to_csv(directory / 'history.csv', index=False)
    report = dict(run_id=run_id, trained_at=datetime.now(timezone.utc).isoformat(),
                  dataset=profile, feature_version=FEATURE_VERSION, features=FEATURES,
                  category_filter=['Electronics', 'Furniture'],
                  eligibility_config={'minimum_history': int(os.getenv('FORECAST_MIN_HISTORY', '90')),
                                      'minimum_coverage': float(os.getenv('FORECAST_MIN_COVERAGE', '.95'))},
                  split={k: [str(v[0].date()), str(v[-1].date())] for k, v in split.items()},
                  origins={k: [str(d.date()) for d in v] for k, v in [('validation', validation_origins), ('testing', test_origins)]},
                  protocol='Expanding origin; two windows per partition; recursive clipped unit demand; identical observations; 7-day observations also included in 30-day metrics',
                  selection='Lowest validation MAE; pooled horizons weight the first 7 days twice. Test metrics never select models.',
                  r2_policy='Null for constant actual demand or fewer than two observations',
                  wape_policy='Percent; null when sum of actual demand is zero',
                  software={name: version(name) for name in ['pandas', 'numpy', 'scikit-learn', 'xgboost', 'prophet', 'joblib']},
                  random_seed=42, models=metadata, tuning=tuning,
                  best_model=min(metadata, key=lambda name: metadata[name]['validation_mae']),
                  eligible_series=[dict(product_id=k[0], store_id=k[1], category=df[(df.product_id == k[0]) & (df.store_id == k[1])].category.iloc[0]) for k in keys],
                  skipped_series=skipped, evaluations=summarize(all_observations))
    write_json(directory / 'report.json', report)
    # Publish only a complete fair comparison; failure leaves the previous run intact.
    write_json(EXPERIMENTS / 'latest.json', {'run_id': run_id})
    notify(f'Completed {run_id}')
    return report


def series_filename(product, store):
    import hashlib
    return hashlib.sha256(json.dumps([product, store]).encode()).hexdigest()[:24]


def latest():
    pointer = EXPERIMENTS / 'latest.json'
    if not pointer.exists():
        raise FileNotFoundError('No benchmark experiment trained yet')
    run_id = json.loads(pointer.read_text(encoding='utf-8'))['run_id']
    # Pointer is internal, still ensure it cannot escape the runs directory.
    directory = (EXPERIMENTS / 'runs' / run_id).resolve()
    if directory.parent != (EXPERIMENTS / 'runs').resolve():
        raise ValueError('Invalid experiment pointer')
    return directory, json.loads((directory / 'report.json').read_text(encoding='utf-8'))


def series_context(product, store, run_id=None):
    """Read chart history from the trained run, never operational product IDs."""
    directory, report = latest()
    if run_id is not None and run_id != report['run_id']:
        raise ValueError('The trained run has changed. Reload the page and select a trained model again.')
    matches = [s for s in report['eligible_series'] if s['product_id'] == product and s['store_id'] == store]
    if not matches:
        raise ValueError('Product/store not eligible in the trained dataset')
    history = pd.read_csv(directory / 'history.csv', parse_dates=['date'], dtype={'product_id': str, 'store_id': str})
    group = history[(history.product_id == product) & (history.store_id == store)].sort_values('date')
    last_date = group.date.max()
    recent = group[group.date > last_date - pd.Timedelta(days=182)]
    return dict(source='benchmark', run_id=report['run_id'], product_id=product, store_id=store,
                category=matches[0]['category'], last_observation=str(last_date.date()),
                forecast_origin=str((last_date + pd.Timedelta(days=1)).date()),
                stock_source='User-entered scenario; not operational inventory',
                history=[dict(date=str(row.date.date()), units_sold=float(row.units_sold)) for row in recent.itertuples()])


def forecast_product(product, store, name, horizon, run_id=None):
    if horizon not in (7, 30) or name not in (*MODELS, 'auto'):
        raise ValueError('Supported horizons: 7, 30; models: xgboost, random_forest, prophet, auto')
    directory, report = latest()
    if run_id is not None and run_id != report['run_id']:
        raise ValueError('The trained run has changed. Reload the page and select a trained model again.')
    if report['feature_version'] != FEATURE_VERSION or report['features'] != FEATURES:
        raise ValueError('Incompatible experiment preprocessing; retrain')
    matches = [s for s in report['eligible_series'] if s['product_id'] == product and s['store_id'] == store]
    if not matches:
        raise ValueError('Product/store not eligible in the trained benchmark; check series and minimum history')
    available = [dict(model=model, eligible=model in report['models'],
                      reason=None if model in report['models'] else 'Not trained in this experiment') for model in MODELS]
    if name == 'auto':
        scores = [e for e in report['evaluations'] if e['level'] == 'sku_store' and e['partition'] == 'validation'
                  and e['product_id'] == product and e['store_id'] == store and e['horizon'] == horizon and e['model'] in report['models']]
        if not scores:
            raise ValueError('No eligible validation scores for automatic selection')
        name = min(scores, key=lambda e: e['mae'])['model']
    if name not in report['models']:
        raise ValueError(f'{name} is not trained in this experiment')
    history = pd.read_csv(directory / 'history.csv', parse_dates=['date'], dtype={'product_id': str, 'store_id': str})
    group = history[(history.product_id == product) & (history.store_id == store)]
    origin = group.date.max() + pd.Timedelta(days=1)
    model_path = directory / 'models' / name
    if name == 'prophet':
        trained = {(product, store): model_from_json((model_path / f'{series_filename(product, store)}.json').read_text(encoding='utf-8'))}
    else:
        artifact = joblib.load(model_path / 'pipeline.joblib')
        if (artifact['feature_version'] != FEATURE_VERSION or artifact['features'] != FEATURES
                or artifact['fingerprint'] != report['dataset']['fingerprint']):
            raise ValueError('Incompatible preprocessing or dataset artifact; retrain')
        trained = artifact['pipeline']
    predictions, duration = predict(name, trained, group, origin, [(product, store)], horizon)
    daily = [dict(date=str(row.date.date()), predicted_demand=round(row.predicted, 4)) for row in predictions.itertuples()]
    result = dict(source='benchmark', product_id=product, store_id=store, selected_model=name,
                model=name, model_version=report['run_id'], dataset_fingerprint=report['dataset']['fingerprint'],
                horizon_days=horizon, predictions=daily, total_predicted_demand=round(sum(d['predicted_demand'] for d in daily), 4),
                generated_at=datetime.now(timezone.utc).isoformat(), forecast_origin=str(origin.date()),
                trained_at=report['trained_at'], prediction_duration=duration, eligibility=available,
                model_metadata=report['models'][name],
                warnings=['Historical benchmark continuation from the last dataset date; not a present-day operational forecast.',
                          'Store-local product identity is an approved assumption; source synthetic status is unverified.',
                          'Unit demand is clipped at zero; no calibrated multi-step prediction intervals are provided.'])
    write_json(directory / 'forecasts' / f'{uuid.uuid4().hex}.json', result)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--models', nargs='+', choices=MODELS, default=list(MODELS))
    args = parser.parse_args()
    result = train_experiment(args.models)
    print(json.dumps({k: result[k] for k in ('run_id', 'best_model', 'split')}, indent=2))
