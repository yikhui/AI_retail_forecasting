"""Recursive daily demand forecasting using the saved training pipeline."""
import argparse
import json
import math
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from preprocess import FEATURES, clean_sales, feature_row
from train_model import MODEL_PATH

MAX_BRIDGE_DAYS = 28


def load_model(path=MODEL_PATH):
    # Only load trusted local artifacts: joblib/pickle can execute code.
    artifact = joblib.load(path)
    if not isinstance(artifact, dict) or artifact.get('version') != 1:
        raise ValueError('Incompatible model artifact. Retrain with train_model.py.')
    return artifact


def forecast(artifact, history, product_id, category, brand, current_stock,
             horizon_days=30, start_date=None, promotions=None):
    if not 1 <= horizon_days <= 90:
        raise ValueError('horizon_days must be between 1 and 90')
    if not np.isfinite(current_stock) or current_stock < 0:
        raise ValueError('Inventory must be finite and nonnegative')
    start = pd.Timestamp(start_date or pd.Timestamp.now(tz='Asia/Kuala_Lumpur').date()).normalize()
    if len(history):
        cleaned = clean_sales(history)
        cleaned = cleaned[(cleaned.product_id == product_id) & (cleaned.sale_date < start)]
        series = cleaned.set_index('sale_date').quantity_sold.copy()
    else:
        series = pd.Series(dtype=float, index=pd.DatetimeIndex([]))
    cold_start = series.empty
    promotions = promotions or {}
    if any(value not in (0, 1) for value in promotions.values()):
        raise ValueError('Future promotion flags must be 0 or 1')
    predictions = []
    stock = float(current_stock)
    model = artifact['pipeline']
    if not cold_start:
        # Fill unrecorded days between the last sale and the start date with
        # predictions, so lags are not left missing (and imputed as medians).
        gap = pd.date_range(max(series.index.max() + pd.Timedelta(days=1),
                                start - pd.Timedelta(days=MAX_BRIDGE_DAYS)),
                            start - pd.Timedelta(days=1))
        for date in gap:
            row = feature_row(date, category or 'Unknown', brand or 'Unknown', 0, stock, series)
            series.loc[date] = max(0., float(model.predict(pd.DataFrame([row])[FEATURES])[0]))
    for offset in range(horizon_days):
        date = start + pd.Timedelta(days=offset)
        promo = promotions.get(str(date.date()), 0)
        row = feature_row(date, category or 'Unknown', brand or 'Unknown', promo, stock, series)
        demand = max(0., float(model.predict(pd.DataFrame([row])[FEATURES])[0]))
        # Empirical one-step residual radius, widened with sqrt(h) for recursion.
        # This is an uncertainty estimate, not guaranteed multi-day coverage.
        radius = artifact['interval_radius'] * math.sqrt(offset + 1)
        predictions.append(dict(date=str(date.date()), predicted_demand=round(demand, 2),
                                ci_lower=round(max(0., demand - radius), 2),
                                ci_upper=round(demand + radius, 2), promotion_flag=promo))
        series.loc[date] = demand
        stock = max(0., stock - demand)
    total = sum(p['predicted_demand'] for p in predictions)
    return dict(product_id=product_id, horizon_days=horizon_days, current_stock=current_stock,
                total_predicted_demand=round(total, 2),
                recommended_reorder=round(max(0, round(total, 2) - current_stock), 2),
                suggested_reorder=round(max(0, round(total, 2) - current_stock), 2),
                confidence_level=artifact['confidence_level'], cold_start=cold_start,
                interval_method='Held-out absolute residuals; sqrt(horizon) widening is approximate',
                model_data_source=artifact['metrics']['data_source'], predictions=predictions)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--history', type=Path, required=True)
    parser.add_argument('--product-id', type=int, required=True)
    parser.add_argument('--category', required=True)
    parser.add_argument('--brand', required=True)
    parser.add_argument('--stock', type=float, required=True)
    parser.add_argument('--horizon', type=int, default=30)
    parser.add_argument('--start-date')
    parser.add_argument('--model', type=Path, default=MODEL_PATH)
    args = parser.parse_args()
    print(json.dumps(forecast(load_model(args.model), pd.read_csv(args.history),
                     args.product_id, args.category, args.brand, args.stock,
                     args.horizon, args.start_date), indent=2))
