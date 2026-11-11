"""The same past-only features and recursive protocol for both tree models."""
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import OneHotEncoder

NUMERIC = ['day_of_week', 'day_of_month', 'month', 'week_of_year', 'weekend'] + [
    f'lag_{n}' for n in (1, 7, 14, 28)] + [f'rolling_mean_{n}' for n in (7, 14, 28)] + [
    f'rolling_std_{n}' for n in (7, 14)]
CATEGORICAL = ['product_id', 'store_id', 'category']
FEATURES = NUMERIC + CATEGORICAL
FEATURE_VERSION = 1


def calendar(dates):
    index = pd.DatetimeIndex(dates)
    return pd.DataFrame(dict(day_of_week=index.dayofweek, day_of_month=index.day,
                             month=index.month, week_of_year=index.isocalendar().week.to_numpy(dtype=int),
                             weekend=(index.dayofweek >= 5).astype(int)))


def training_features(df):
    parts = []
    for _, group in df.groupby(['product_id', 'store_id'], sort=False):
        group = group.sort_values('date').set_index('date')
        # Calendar reindex leaves unknown days missing. Never fill them with zeros.
        history = group.units_sold.reindex(pd.date_range(group.index.min(), group.index.max()))
        x = calendar(history.index)
        x.index = history.index
        for lag in (1, 7, 14, 28):
            x[f'lag_{lag}'] = history.shift(lag)
        for n in (7, 14, 28):
            x[f'rolling_mean_{n}'] = history.shift(1).rolling(n, min_periods=n).mean()
        for n in (7, 14):
            x[f'rolling_std_{n}'] = history.shift(1).rolling(n, min_periods=n).std(ddof=0)
        for col in CATEGORICAL:
            x[col] = group[col].iloc[0]
        x = x.loc[group.index]
        x['units_sold'] = group.units_sold
        x['date'] = x.index
        parts.append(x.reset_index(drop=True))
    return pd.concat(parts, ignore_index=True).sort_values(['date', 'store_id', 'product_id'])


def preprocessor():
    return ColumnTransformer([
        ('numeric', SimpleImputer(strategy='median', keep_empty_features=True), NUMERIC),
        ('categorical', OneHotEncoder(handle_unknown='ignore', sparse_output=False), CATEGORICAL),
    ])


def recursive(model, df, origin, keys, horizon=30):
    histories, categories = [], []
    for product, store in keys:
        group = df[(df.product_id == product) & (df.store_id == store) & (df.date < origin)]
        series = group.set_index('date').units_sold
        values = series.reindex(pd.date_range(origin - pd.Timedelta(days=28), periods=28)).to_numpy(dtype=float)
        if not np.isfinite(values).all():
            raise ValueError(f'Incomplete lag history for {product}/{store}')
        histories.append(list(values)); categories.append(group.category.iloc[-1])
    output = []
    for day in pd.date_range(origin, periods=horizon):
        frame = calendar([day] * len(keys))
        for lag in (1, 7, 14, 28):
            frame[f'lag_{lag}'] = [h[-lag] for h in histories]
        for n in (7, 14, 28):
            frame[f'rolling_mean_{n}'] = [np.mean(h[-n:]) for h in histories]
        for n in (7, 14):
            frame[f'rolling_std_{n}'] = [np.std(h[-n:]) for h in histories]
        frame['product_id'] = [k[0] for k in keys]
        frame['store_id'] = [k[1] for k in keys]
        frame['category'] = categories
        predicted = np.maximum(0, model.predict(frame[FEATURES]))
        if not np.isfinite(predicted).all():
            raise ValueError('Nonfinite model predictions')
        for i, value in enumerate(predicted):
            histories[i].append(float(value))
            output.append(dict(product_id=keys[i][0], store_id=keys[i][1], category=categories[i],
                               date=day, predicted=float(value)))
    return pd.DataFrame(output)
