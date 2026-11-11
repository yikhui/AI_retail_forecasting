"""Metrics are computed only from matched, genuine out-of-sample observations."""
import numpy as np


def metrics(actual, predicted):
    actual, predicted = np.asarray(actual, dtype=float), np.asarray(predicted, dtype=float)
    if not len(actual) or not np.isfinite(actual).all() or not np.isfinite(predicted).all():
        raise ValueError('Evaluation requires finite matched observations')
    error = actual - predicted
    denominator = float(actual.sum())
    variation = float(np.sum((actual - actual.mean()) ** 2))
    return dict(mae=float(np.mean(np.abs(error))), rmse=float(np.sqrt(np.mean(error ** 2))),
                wape=float(np.sum(np.abs(error)) / denominator * 100) if denominator else None,
                r2=float(1 - np.sum(error ** 2) / variation) if len(actual) > 1 and variation > 0 else None,
                observations=len(actual))


def summarize(observations):
    results = []
    levels = [('overall', []), ('horizon', ['horizon']), ('category', ['category', 'horizon']),
              ('sku_store', ['product_id', 'store_id', 'category', 'horizon'])]
    for level, extra in levels:
        columns = ['model', 'partition'] + extra
        for key, group in observations.groupby(columns, dropna=False):
            entry = dict(zip(columns, key))
            if 'horizon' in entry:
                entry['horizon'] = int(entry['horizon'])
            entry.update(level=level, **metrics(group.actual, group.predicted))
            results.append(entry)
    return results
