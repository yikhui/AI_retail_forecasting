"""Train and serialize an XGBoost regression pipeline. No database required."""
import argparse
import json
import math
import os
import tempfile
from importlib.metadata import version
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit
from sklearn.pipeline import Pipeline
from xgboost import XGBRegressor

from preprocess import clean_sales, engineer_features, make_preprocessor

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / 'model.pkl'


def save_artifact(artifact, path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, suffix='.tmp')
    os.close(fd)
    try:
        joblib.dump(artifact, temporary)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def conformal_radius(residuals, confidence):
    rank = math.ceil((len(residuals) + 1) * confidence)
    if rank > len(residuals):
        raise ValueError('Not enough calibration rows for requested confidence')
    return float(np.sort(residuals)[rank - 1])


def train(data, model_path=MODEL_PATH, source='provided data', confidence=0.9):
    if Path(model_path).exists():
        raise ValueError('Model artifact already exists. Use a new versioned output path to preserve trained models.')
    if not 0 < confidence < 1:
        raise ValueError('confidence must be between 0 and 1')
    df = clean_sales(data)
    dates = np.sort(df.sale_date.unique())
    if len(dates) < 60:
        raise ValueError('At least 60 distinct sales dates are required')
    # Separate tuning, interval calibration, and final untouched evaluation dates.
    fit_end, calibration_end = int(len(dates) * .6), int(len(dates) * .8)
    fit_mask = df.sale_date < dates[fit_end]
    calibration_mask = (df.sale_date >= dates[fit_end]) & (df.sale_date < dates[calibration_end])
    test_mask = df.sale_date >= dates[calibration_end]
    X = engineer_features(df)
    y = df.quantity_sold
    # Split by dates, so a product on a given day never leaks into another fold.
    fit_dates = dates[:fit_end]
    fit_df = df.loc[fit_mask].reset_index(drop=True)
    folds = []
    for tr, va in TimeSeriesSplit(n_splits=3).split(fit_dates):
        folds.append((np.flatnonzero(fit_df.sale_date.isin(fit_dates[tr])),
                      np.flatnonzero(fit_df.sale_date.isin(fit_dates[va]))))
    pipeline = Pipeline([('preprocess', make_preprocessor()),
                         ('model', XGBRegressor(objective='reg:squarederror',
                          tree_method='hist', n_estimators=160, n_jobs=2,
                          random_state=42, verbosity=0))])
    search = GridSearchCV(pipeline, {'model__max_depth': [3, 5],
                                   'model__learning_rate': [.04, .1]},
                          scoring='neg_mean_absolute_error', cv=folds, n_jobs=1,
                          error_score='raise')
    search.fit(X.loc[fit_mask], y.loc[fit_mask])
    model = search.best_estimator_
    residuals = np.abs(y.loc[calibration_mask].to_numpy() - np.maximum(
        0, model.predict(X.loc[calibration_mask])))
    radius = conformal_radius(residuals, confidence)
    actual = y.loc[test_mask]
    predicted = np.maximum(0, model.predict(X.loc[test_mask]))
    # Seasonal naive baseline (same weekday last week) gives MAE a reference point.
    naive = X.loc[test_mask, 'lag_7']
    # Deploy a refit on every date with the tuned settings so forecasts reflect
    # the latest demand. Its intervals use residuals from both held-out periods;
    # reported coverage still uses only the calibration radius.
    deployed = clone(model).fit(X, y)
    deployed_radius = conformal_radius(
        np.concatenate([residuals, np.abs(actual - predicted)]), confidence)
    metrics = dict(mae=float(mean_absolute_error(actual, predicted)),
                   rmse=float(np.sqrt(mean_squared_error(actual, predicted))),
                   r2=float(r2_score(actual, predicted)),
                   naive_mae=float(np.nanmean(np.abs(actual - naive))) if naive.notna().any() else None,
                   interval_coverage=float(np.mean(np.abs(actual - predicted) <= radius)),
                   confidence_level=confidence, interval_radius=radius,
                   deployed_interval_radius=deployed_radius,
                   train_samples=int(fit_mask.sum()), calibration_samples=int(calibration_mask.sum()),
                   test_samples=int(test_mask.sum()), best_params=search.best_params_,
                   cv_mae=float(-search.best_score_),
                   trained_at=datetime.now(timezone.utc).isoformat(), data_source=source,
                   evaluation='Chronological one-day-ahead; observed previous-day sales available',
                   deployed_model='Refit on all dates after evaluation',
                   training_end=str(pd.Timestamp(dates[fit_end - 1]).date()),
                   calibration_start=str(pd.Timestamp(dates[fit_end]).date()),
                   calibration_end=str(pd.Timestamp(dates[calibration_end - 1]).date()),
                   test_start=str(pd.Timestamp(dates[calibration_end]).date()),
                   test_end=str(pd.Timestamp(dates[-1]).date()),
                   dependency_versions={name: version(name) for name in
                                        ['xgboost', 'scikit-learn', 'pandas', 'numpy', 'joblib']})
    artifact = dict(version=1, pipeline=deployed, interval_radius=deployed_radius,
                    confidence_level=confidence, metrics=metrics)
    save_artifact(artifact, model_path)
    Path(model_path).with_name('metrics.json').write_text(json.dumps(metrics, indent=2), encoding='utf-8')
    return metrics


def dummy_data(days=240, products=6):
    rng = np.random.default_rng(42)
    rows = []
    for product in range(1, products + 1):
        previous = 12 + product * 4
        for day in pd.date_range('2025-01-01', periods=days):
            promo = int(rng.random() < .15)
            demand = max(0, round(8 + product * 2 + .35 * previous +
                         5 * (day.dayofweek >= 5) + 9 * promo +
                         3 * np.sin(day.month * np.pi / 6) + rng.normal(0, 2)))
            rows.append(dict(product_id=product, sale_date=day, quantity_sold=demand,
                             category=['Grocery', 'Household'][product % 2],
                             brand=f'Brand {product % 3}', promotion_flag=promo,
                             current_stock=int(rng.integers(40, 200))))
            previous = demand
    return pd.DataFrame(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--csv', type=Path)
    source.add_argument('--dummy', action='store_true')
    parser.add_argument('--model', type=Path, help='New output path; existing trained artifacts cannot be overwritten')
    args = parser.parse_args()
    data = dummy_data() if args.dummy else pd.read_csv(args.csv)
    import uuid
    run_id = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8]
    target = args.model or BASE_DIR / 'legacy-runs' / run_id / 'model.pkl'
    result = train(data, target, 'synthetic demo' if args.dummy else str(args.csv))
    if args.model is None:
        pointer = BASE_DIR / 'legacy-runs' / 'active.json'
        temporary = pointer.with_suffix('.tmp')
        temporary.write_text(json.dumps({'run_id': run_id}), encoding='utf-8')
        os.replace(temporary, pointer)
    print(json.dumps(dict(model_path=str(target), metrics=result), indent=2))
