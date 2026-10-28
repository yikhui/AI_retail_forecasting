"""Shared daily-sales cleaning and past-only forecasting features."""
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

NUMERIC = ['month', 'day_of_week', 'day_of_month', 'is_weekend',
           'promotion_flag', 'current_stock', 'lag_1', 'lag_7', 'lag_14',
           'rolling_mean_7', 'rolling_mean_28']
CATEGORICAL = ['category', 'brand']
FEATURES = NUMERIC + CATEGORICAL


def clean_sales(data):
    """Reject ambiguous observations; missing target rows cannot be trained on.

    Missing calendar days stay unknown (never silently treated as zero sales).
    current_stock must be inventory known at the start of the sale date.
    """
    df = data.rename(columns={'date': 'sale_date', 'units_sold': 'quantity_sold',
                              'current_inventory': 'current_stock',
                              'product_category': 'category', 'product_brand': 'brand'}).copy()
    required = {'product_id', 'sale_date', 'quantity_sold', 'category', 'brand'}
    if required - set(df):
        raise ValueError(f'Missing columns: {sorted(required - set(df))}')
    df['sale_date'] = pd.to_datetime(df['sale_date'], errors='coerce').dt.normalize()
    df['quantity_sold'] = pd.to_numeric(df['quantity_sold'], errors='coerce')
    df = df.dropna(subset=['product_id', 'sale_date', 'quantity_sold'])
    if df.empty:
        raise ValueError('No usable sales rows')
    for col in ['quantity_sold', 'current_stock', 'promotion_flag']:
        if col not in df:
            df[col] = np.nan if col == 'current_stock' else 0
        df[col] = pd.to_numeric(df[col], errors='coerce')
        if np.isinf(df[col]).any() or (df[col].dropna() < 0).any():
            raise ValueError(f'{col} must be finite and nonnegative')
    if not df['promotion_flag'].dropna().isin([0, 1]).all():
        raise ValueError('promotion_flag must be 0 or 1')
    for col in CATEGORICAL:
        df[col] = df[col].map(lambda x: str(x).strip() if pd.notna(x) and str(x).strip() else 'Unknown')
    df = df.drop_duplicates()
    if df.duplicated(['product_id', 'sale_date']).any():
        raise ValueError('Conflicting duplicate product/date rows')
    return df.sort_values(['sale_date', 'product_id']).reset_index(drop=True)


def feature_row(date, category, brand, promotion_flag, current_stock, history):
    """history is a date-indexed Series of observations strictly before date."""
    date = pd.Timestamp(date).normalize()
    prior = history[history.index < date]
    row = dict(month=date.month, day_of_week=date.dayofweek,
               day_of_month=date.day, is_weekend=int(date.dayofweek >= 5),
               category=category, brand=brand, promotion_flag=promotion_flag,
               current_stock=current_stock)
    for lag in (1, 7, 14):
        row[f'lag_{lag}'] = prior.get(date - pd.Timedelta(days=lag), np.nan)
    for window in (7, 28):
        row[f'rolling_mean_{window}'] = prior[prior.index >= date - pd.Timedelta(days=window)].mean()
    return row


def engineer_features(df):
    parts = []
    for _, group in df.groupby('product_id', sort=False):
        group = group.sort_values('sale_date')
        history = group.set_index('sale_date')['quantity_sold']
        for idx, row in group.iterrows():
            parts.append((idx, feature_row(row.sale_date, row.category, row.brand,
                                          row.promotion_flag, row.current_stock, history)))
    return pd.DataFrame(dict(parts)).T.reindex(df.index)[FEATURES].astype(
        {col: float for col in NUMERIC})


def make_preprocessor():
    return ColumnTransformer([
        ('numeric', SimpleImputer(strategy='median', keep_empty_features=True), NUMERIC),
        ('category', OneHotEncoder(handle_unknown='ignore', sparse_output=False), CATEGORICAL),
    ])
