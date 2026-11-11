"""Strict input gate and user-approved store-local product identity policy."""
import hashlib
import json
import os
import re
from pathlib import Path

import numpy as np
import pandas as pd
from dotenv import load_dotenv

BASE = Path(__file__).resolve().parents[1]
ROOT = BASE.parent
load_dotenv(BASE / '.env')
ALIASES = {
    'date': ('date', 'saledate'), 'product_id': ('productid',),
    'store_id': ('storeid',), 'category': ('category', 'productcategory'),
    'units_sold': ('unitssold', 'quantitysold'),
}


def dataset_path(value=None):
    value = value or os.getenv('FORECAST_DATASET_PATH')
    if not value:
        raise ValueError('FORECAST_DATASET_PATH is required; benchmark never falls back to dummy data')
    path = Path(value).expanduser()
    path = (BASE / path).resolve() if not path.is_absolute() else path.resolve()
    if not path.is_file():
        raise ValueError(f'Benchmark CSV not found: {path}')
    return path


def load_dataset(value=None, export=True):
    path = dataset_path(value)
    raw = path.read_bytes()
    df = pd.read_csv(path, dtype='string', keep_default_na=True)
    names = {re.sub('[^a-z0-9]', '', col.casefold()): col for col in df.columns}
    rename = {}
    for canonical, aliases in ALIASES.items():
        matches = [names[a] for a in aliases if a in names]
        if len(matches) != 1:
            raise ValueError(f'Missing or ambiguous essential column: {canonical}')
        rename[matches[0]] = canonical
    df = df.rename(columns=rename)
    essential = list(ALIASES)
    for col in ('product_id', 'store_id', 'category'):
        df[col] = df[col].str.strip()
    if df[essential].isna().any().any() or (df[['product_id', 'store_id', 'category']] == '').any().any():
        raise ValueError('Missing essential values; correct the source CSV')
    parsed = pd.to_datetime(df.date, format='%Y-%m-%d', errors='coerce')
    sales = pd.to_numeric(df.units_sold, errors='coerce')
    if parsed.isna().any():
        raise ValueError('Invalid dates in benchmark CSV')
    if sales.isna().any() or not np.isfinite(sales.astype(float)).all() or (sales < 0).any() or (sales % 1 != 0).any():
        raise ValueError('Units Sold must be finite nonnegative whole numbers')
    df['date'], df['units_sold'] = parsed, sales.astype(float)
    df['category'] = df.category.str.casefold()
    exact_duplicates = int(df.duplicated().sum())
    # Identical repeats carry no new information; conflicting daily records fail.
    df = df.drop_duplicates()
    if df.duplicated(['product_id', 'store_id', 'date']).any():
        raise ValueError('Conflicting product/store/date duplicates; correct the source')
    conflicts = df.groupby('product_id').category.nunique()
    if os.getenv('FORECAST_IDENTITY_POLICY') != 'store_local':
        raise ValueError('Set FORECAST_IDENTITY_POLICY=store_local to acknowledge the documented identity assumption')
    if (df.groupby(['product_id', 'store_id']).category.nunique() > 1).any():
        raise ValueError('Category changes within a store/product identity; training stopped')
    clean = df[df.category.isin(['electronics', 'furniture'])].copy()
    if clean.empty:
        raise ValueError('No Electronics/Furniture records after filtering')
    clean['category'] = clean.category.map({'electronics': 'Electronics', 'furniture': 'Furniture'})
    clean = clean.sort_values(['date', 'store_id', 'product_id']).reset_index(drop=True)
    report = dict(source=str(path), fingerprint=hashlib.sha256(raw).hexdigest(),
                  original_records=len(df) + exact_duplicates, cleaned_records=len(clean),
                  category_records={str(k): int(v) for k, v in clean.category.value_counts().items()},
                  product_ids=int(clean.product_id.nunique()), stores=int(clean.store_id.nunique()),
                  series=int(clean.groupby(['product_id', 'store_id']).ngroups),
                  cross_store_category_conflicts=int((conflicts > 1).sum()),
                  exact_duplicates_removed=exact_duplicates,
                  identity_policy='store_local; user authorized 2026-11-11; raw identifiers preserved',
                  provenance='Local user-supplied Kaggle CSV; synthetic status unverified',
                  columns=list(clean.columns), status='validated')
    if export:
        output = ROOT / 'dataset' / 'processed'
        output.mkdir(parents=True, exist_ok=True)
        clean.to_csv(output / 'electronics_furniture_sales.csv', index=False)
        (ROOT / 'dataset/reports/cleaning_report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    return clean, report


def chronological_split(df):
    dates = pd.DatetimeIndex(sorted(df.date.unique()))
    if len(dates) < 200:
        raise ValueError('At least 200 distinct dates required for train/validation/test with 30-day horizons')
    a, b = int(len(dates) * .7), int(len(dates) * .85)
    partitions = {'training': dates[:a], 'validation': dates[a:b], 'testing': dates[b:]}
    if any(len(v) < 30 for v in partitions.values()):
        raise ValueError('Each partition must support a complete 30-day horizon')
    return partitions


def origins(partition):
    # Two fixed, nonoverlapping 30-day windows, spread across each partition.
    starts = sorted(set([0, (len(partition) - 30) // 2]))
    return [pd.Timestamp(partition[i]) for i in starts]


def eligibility(df, all_origins, minimum=None, coverage=None):
    minimum = minimum or int(os.getenv('FORECAST_MIN_HISTORY', '90'))
    coverage = coverage or float(os.getenv('FORECAST_MIN_COVERAGE', '.95'))
    if minimum < 28 or not 0 < coverage <= 1:
        raise ValueError('Minimum history must be >=28 and coverage in (0,1]')
    eligible, skipped = [], []
    for key, group in df.groupby(['product_id', 'store_id']):
        observed = set(group.date)
        reason = None
        for origin in all_origins:
            prior = group[group.date < origin]
            if len(prior) < minimum:
                reason = f'Needs {minimum} historical observations'
                break
            span = (origin - prior.date.min()).days
            if len(prior) / span < coverage:
                reason = f'Historical daily coverage below {coverage:.0%}'
                break
            if not set(pd.date_range(origin - pd.Timedelta(days=28), periods=58)).issubset(observed):
                reason = 'Missing recent lag dates or complete forecast actuals'
                break
        if reason:
            skipped.append(dict(product_id=key[0], store_id=key[1], reason=reason))
        else:
            eligible.append(key)
    if not eligible:
        raise ValueError('No eligible SKU/store series for all common forecast origins')
    return eligible, skipped
