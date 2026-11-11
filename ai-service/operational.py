"""Versioned three-model forecasting on operational daily sales; inference never fits."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import uuid

import joblib
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer

from benchmark.features import FEATURES, NUMERIC, FEATURE_VERSION, calendar, training_features
from benchmark.models import MODELS, CANDIDATES, fit as fit_tree
from benchmark.evaluation import metrics
from benchmark.experiment import write_json
from benchmark.persistence import persist_report
from train_model import save_artifact
from replenishment import recommendation

ROOT = Path(__file__).resolve().parent / 'operational-models'
STORE = 'operational'


def daily_sales(data):
    """Transactions are additive; absent days remain unknown, never fabricated zeros."""
    required = {'product_id', 'sale_date', 'quantity_sold', 'category'}
    if required - set(data) or data.empty:
        raise ValueError('No operational sales history available')
    frame = data.copy()
    frame['date'] = pd.to_datetime(frame.sale_date, errors='raise').dt.normalize()
    frame['units_sold'] = pd.to_numeric(frame.quantity_sold, errors='raise').astype(float)
    if not np.isfinite(frame.units_sold).all() or (frame.units_sold < 0).any():
        raise ValueError('Sales quantities must be finite and nonnegative')
    frame['product_id'] = frame.product_id.astype(str)
    frame['category'] = frame.category.fillna('Unknown').astype(str)
    frame = frame.groupby(['product_id', 'date'], as_index=False).agg(units_sold=('units_sold', 'sum'), category=('category', 'last'))
    frame['store_id'] = STORE
    return frame.sort_values(['date', 'product_id']).reset_index(drop=True)


def fit_model(name, history, parameters, keys):
    if name != 'prophet':
        return fit_tree(name, history, parameters, keys)[0]
    # Prophet receives the same past-only numeric regressors as both tree models.
    # Product/category identity is represented by a separate per-product model.
    from prophet import Prophet
    from prophet.serialize import model_to_json
    frame = training_features(history)
    imputer = SimpleImputer(strategy='median', keep_empty_features=True).fit(frame[NUMERIC])
    frame[NUMERIC] = imputer.transform(frame[NUMERIC])
    models = {}
    for product, store in keys:
        group = frame[(frame.product_id == product) & (frame.store_id == store)]
        model = Prophet(yearly_seasonality=False, weekly_seasonality=False,
                        daily_seasonality=False, uncertainty_samples=0, **parameters)
        for feature in NUMERIC:
            model.add_regressor(feature)
        model.fit(group[['date', 'units_sold', *NUMERIC]].rename(columns={'date': 'ds', 'units_sold': 'y'}), seed=42)
        models[product] = model_to_json(model)
    return dict(models=models, imputer=imputer)


def recursive(name, trained, history, origin, keys, horizon):
    from prophet.serialize import model_from_json
    prophet = {p: model_from_json(trained['models'][p]) for p, _ in keys} if name == 'prophet' else {}
    series, categories = {}, {}
    for product, store in keys:
        group = history[(history.product_id == product) & (history.store_id == store) & (history.date < origin)]
        if group.empty:
            raise ValueError(f'No prior sales for product {product}')
        series[product] = group.set_index('date').units_sold.copy()
        categories[product] = group.category.iloc[-1]
    output = []
    for date in pd.date_range(origin, periods=horizon):
        frame = calendar([date] * len(keys))
        for lag in (1, 7, 14, 28):
            frame[f'lag_{lag}'] = [series[p].get(date - pd.Timedelta(days=lag), np.nan) for p, _ in keys]
        for window in (7, 14, 28):
            values = [series[p].reindex(pd.date_range(date - pd.Timedelta(days=window), periods=window)).to_numpy() for p, _ in keys]
            frame[f'rolling_mean_{window}'] = [np.mean(v) for v in values]
            if window != 28:
                frame[f'rolling_std_{window}'] = [np.std(v) for v in values]
        frame['product_id'] = [p for p, _ in keys]
        frame['store_id'] = STORE
        frame['category'] = [categories[p] for p, _ in keys]
        if name == 'prophet':
            regressors = pd.DataFrame(trained['imputer'].transform(frame[NUMERIC]), columns=NUMERIC)
            regressors['ds'] = date
            values = [prophet[p].predict(regressors.iloc[[i]]).yhat.iloc[0] for i, (p, _) in enumerate(keys)]
        else:
            values = trained.predict(frame[FEATURES])
        if not np.isfinite(values).all():
            raise ValueError('Model produced nonfinite demand')
        for (product, _), value in zip(keys, values):
            value = max(float(value), 0.)
            series[product].loc[date] = value
            output.append(dict(product_id=product, date=date, predicted=value))
    return pd.DataFrame(output)


def read_run(run_id):
    directory = (ROOT / 'runs' / run_id).resolve()
    if directory.parent != (ROOT / 'runs').resolve():
        raise ValueError('Invalid model version')
    report = json.loads((directory / 'report.json').read_text(encoding='utf-8'))
    if report['feature_version'] != FEATURE_VERSION or report['features'] != FEATURES:
        raise ValueError('Model feature definitions changed; retrain before use')
    return directory, report


def active_run():
    pointer = ROOT / 'active.json'
    if not pointer.exists():
        raise FileNotFoundError('No operational models trained. An Admin must train on Supabase sales first.')
    return read_run(json.loads(pointer.read_text(encoding='utf-8'))['run_id'])


def activate(run_id):
    directory, report = read_run(run_id)
    if set(report['models']) != set(MODELS) or report.get('database_sync') != 'completed':
        raise ValueError('Only a completed, database-synchronized three-model run can be activated')
    for name in MODELS:
        if not (directory / f'{name}.joblib').exists():
            raise ValueError('Candidate model artifacts are incomplete')
    write_json(ROOT / 'active.json', {'run_id': run_id})
    return report


def train(data, get_db=None, progress=None, candidates=None):
    notify = progress or (lambda message: None)
    frame = daily_sales(data)
    dates = pd.DatetimeIndex(sorted(frame.date.unique()))
    if len(dates) < 100:
        raise ValueError('At least 100 distinct operational sales dates are required for shared 7-day validation and testing')
    a, b = int(len(dates) * .7), int(len(dates) * .85)
    validation_origin, testing_origin = dates[a], dates[b]
    keys, skipped = [], []
    for product, group in frame.groupby('product_id'):
        observed = set(group.date)
        required = set(pd.date_range(validation_origin, periods=7)) | set(pd.date_range(testing_origin, periods=7))
        if len(group[group.date < validation_origin]) >= 28 and required.issubset(observed):
            keys.append((product, STORE))
        else:
            skipped.append(dict(product_id=product, reason='Needs 28 training observations and complete common validation/test targets'))
    if not keys:
        raise ValueError('No products have enough common chronological training/validation/test observations')
    frame = frame[frame.product_id.isin([p for p, _ in keys])].copy()
    run_id = 'op-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8]
    directory = ROOT / 'runs' / run_id
    directory.mkdir(parents=True)
    fingerprint = hashlib.sha256(frame.to_csv(index=False).encode()).hexdigest()
    metadata, evaluations, observations = {}, [], []
    for name in MODELS:
        trials = []
        for parameters in (candidates or CANDIDATES)[name]:
            notify(f'{name}: chronological validation')
            trained = fit_model(name, frame[frame.date < validation_origin], parameters, keys)
            scored = recursive(name, trained, frame, validation_origin, keys, 7).merge(
                frame[['product_id', 'date', 'units_sold']], on=['product_id', 'date'], validate='one_to_one')
            trials.append((metrics(scored.units_sold, scored.predicted)['mae'], parameters, scored))
        best = min(trials, key=lambda trial: trial[0])
        trained = fit_model(name, frame[frame.date < testing_origin], best[1], keys)
        testing = recursive(name, trained, frame, testing_origin, keys, 7).merge(
            frame[['product_id', 'date', 'units_sold']], on=['product_id', 'date'], validate='one_to_one')
        for partition, scored in [('validation', best[2]), ('testing', testing)]:
            if len(scored) != len(keys) * 7:
                raise ValueError('Evaluation targets differ between models')
            evaluations.append(dict(model=name, partition=partition, level='overall', horizon=7, **metrics(scored.units_sold, scored.predicted)))
            observations.append(scored.assign(model=name, partition=partition))
        notify(f'{name}: saving deployment model')
        deployed = fit_model(name, frame, best[1], keys)
        path = directory / f'{name}.joblib'
        save_artifact(dict(feature_version=FEATURE_VERSION, features=FEATURES, model=deployed), path)
        metadata[name] = dict(parameters=best[1], validation_mae=best[0], artifact_path=str(path.relative_to(ROOT.parent)))
    frame.to_csv(directory / 'history.csv', index=False)
    pd.concat(observations).to_csv(directory / 'evaluation-predictions.csv', index=False)
    report = dict(run_id=run_id, source='operational', trained_at=datetime.now(timezone.utc).isoformat(),
                  dataset=dict(source='Supabase sales_history daily totals', fingerprint=fingerprint, records=len(frame)),
                  feature_version=FEATURE_VERSION, features=FEATURES, target='Daily product units sold',
                  models=metadata, evaluations=evaluations, skipped_series=skipped,
                  product_ids=[p for p, _ in keys], best_model=min(metadata, key=lambda name: metadata[name]['validation_mae']),
                  split=dict(training=[str(dates[0].date()), str(dates[a-1].date())], validation=str(validation_origin.date()), testing=str(testing_origin.date())),
                  evaluation_horizon_days=7, selection='Minimum shared recursive 7-day validation MAE; test scores never select the active model',
                  missing_days='Unknown; numeric imputation fitted on training data only', database_sync='pending')
    write_json(directory / 'report.json', report)
    if get_db is not None:
        report['database_sync'] = 'completed'
        persist_report(report, get_db)
        write_json(directory / 'report.json', report)
        # First deployment only. Later candidates require explicit Admin activation.
        if not (ROOT / 'active.json').exists():
            activate(run_id)
    write_json(ROOT / 'latest.json', {'run_id': run_id})
    return report


def forecast(data, product_id, stock, horizon=30, model='auto', compare=False, start_date=None, policy=None, run_id=None):
    directory, report = active_run()
    if run_id and report['run_id'] != run_id:
        raise ValueError('Active model version changed. Reload models and retry.')
    product = str(product_id)
    if product not in report['product_ids']:
        raise ValueError('Product was not eligible in this trained version. Add sales history and ask an Admin to retrain.')
    if not 1 <= horizon <= 90 or model not in (*MODELS, 'auto'):
        raise ValueError('Invalid horizon or model')
    frame = daily_sales(data)
    start = pd.Timestamp(start_date or pd.Timestamp.now(tz='Asia/Kuala_Lumpur').date()).normalize()
    frame = frame[(frame.product_id == product) & (frame.date < start)]
    if frame.empty:
        raise ValueError('Product needs observed sales history before the forecast date')
    origin = frame.date.max() + pd.Timedelta(days=1)
    gap = (start - origin).days
    if gap > 28:
        raise ValueError('Sales history is over 28 days stale. Import recent actual daily sales before forecasting.')
    selected = report['best_model'] if model == 'auto' else model
    results = []
    for name in (MODELS if compare else (selected,)):
        artifact = joblib.load(directory / f'{name}.joblib')
        if artifact['feature_version'] != FEATURE_VERSION or artifact['features'] != FEATURES:
            raise ValueError('Incompatible saved preprocessing artifact')
        output = recursive(name, artifact['model'], frame, origin, [(product, STORE)], horizon + gap)
        output = output[output.date >= start]
        days = [dict(date=str(row.date.date()), predicted_demand=round(row.predicted, 4), ci_lower=None, ci_upper=None) for row in output.itertuples()]
        stock_policy = policy or dict(lead_time_days=0, review_period_days=horizon)
        advice = recommendation(days, **{**stock_policy, 'current_stock': float(stock)})
        results.append(dict(model=name, selected_model=name, model_version=report['run_id'], product_id=int(product_id), source='operational',
                            predictions=days, horizon_days=horizon, current_stock=stock,
                            total_predicted_demand=round(sum(row['predicted_demand'] for row in days), 4),
                            suggested_reorder=advice['recommended_reorder'], recommended_reorder=advice['recommended_reorder'], replenishment=advice,
                            warnings=[f'{gap} unrecorded days bridged with predictions; missing days are not treated as zero sales.'] if gap else [],
                            evaluation_horizon_days=7, interval_method='No calibrated prediction intervals'))
    return dict(source='operational', model_version=report['run_id'], comparisons=results) if compare else results[0]
