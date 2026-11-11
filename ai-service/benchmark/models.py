"""Small chronological search space; Prophet models are scoped to SKU/store."""
import time
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.pipeline import Pipeline
from xgboost import XGBRegressor
from .features import FEATURES, preprocessor, training_features, recursive

MODELS = ('xgboost', 'random_forest', 'prophet')
CANDIDATES = {
    'xgboost': [dict(n_estimators=200, max_depth=5, learning_rate=.05, subsample=.8, colsample_bytree=.8),
                dict(n_estimators=100, max_depth=3, learning_rate=.05, subsample=.8, colsample_bytree=.8)],
    'random_forest': [dict(n_estimators=200, max_depth=20, min_samples_leaf=2, max_features=1.),
                      dict(n_estimators=100, max_depth=10, min_samples_leaf=5, max_features=.7)],
    'prophet': [dict(changepoint_prior_scale=.05), dict(changepoint_prior_scale=.01)],
}


def fit(name, history, parameters, keys):
    start = time.perf_counter()
    if name == 'prophet':
        from prophet import Prophet
        trained = {}
        for key in keys:
            series = history[(history.product_id == key[0]) & (history.store_id == key[1])]
            span = (series.date.max() - series.date.min()).days
            model = Prophet(yearly_seasonality=span >= 730, weekly_seasonality=True,
                            daily_seasonality=False, seasonality_mode='additive',
                            interval_width=.95, uncertainty_samples=0, **parameters)
            model.fit(series[['date', 'units_sold']].rename(columns={'date': 'ds', 'units_sold': 'y'}), seed=42)
            trained[key] = model
    else:
        estimator = XGBRegressor(objective='reg:squarederror', tree_method='hist',
                                 random_state=42, n_jobs=2, **parameters) if name == 'xgboost' else RandomForestRegressor(
                                     random_state=42, n_jobs=2, **parameters)
        trained = Pipeline([('preprocess', preprocessor()), ('model', estimator)])
        frame = training_features(history)
        trained.fit(frame[FEATURES], frame.units_sold)
    return trained, time.perf_counter() - start


def predict(name, trained, history, origin, keys, horizon=30):
    start = time.perf_counter()
    if name in ('xgboost', 'random_forest'):
        result = recursive(trained, history, origin, keys, horizon)
    else:
        rows = []
        for key in keys:
            group = history[(history.product_id == key[0]) & (history.store_id == key[1])]
            category = group.category.iloc[-1]
            dates = pd.date_range(origin, periods=horizon)
            if name == 'prophet':
                values = np.maximum(0, trained[key].predict(pd.DataFrame({'ds': dates})).yhat.to_numpy())
            else:
                series = group.set_index('date').units_sold.to_dict()
                values = []
                for date in dates:
                    value = series.get(date - pd.Timedelta(days=7))
                    if value is None:
                        raise ValueError('Seasonal naive requires the previous weekday')
                    values.append(value); series[date] = value
            if not np.isfinite(values).all():
                raise ValueError(f'Nonfinite {name} predictions')
            rows.extend(dict(product_id=key[0], store_id=key[1], category=category,
                             date=date, predicted=float(value)) for date, value in zip(dates, values))
        result = pd.DataFrame(rows)
    return result, time.perf_counter() - start
