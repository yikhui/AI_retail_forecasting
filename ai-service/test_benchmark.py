"""Unit fixtures are for tests only; the actual experiment always reads the configured CSV."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from benchmark.dataset import load_dataset, dataset_path, chronological_split, origins, eligibility
from benchmark.features import training_features, FEATURES, recursive
from benchmark.evaluation import metrics
from benchmark.models import fit, predict, MODELS
from benchmark.experiment import latest, forecast_product, series_context
from replenishment import recommendation


class DatasetTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.path = Path(self.temporary.name) / 'fixture.csv'
        self.rows = pd.DataFrame({'Date': ['2022-01-01'] * 3, 'Product ID': ['A', 'B', 'C'],
                                 'Store ID': ['S1'] * 3, 'Category': [' electronics ', 'FURNITURE', 'Toys'],
                                 'Units Sold': [0, 4, 2]})

    def load(self, rows):
        rows.to_csv(self.path, index=False)
        with patch.dict(os.environ, {'FORECAST_IDENTITY_POLICY': 'store_local'}):
            return load_dataset(self.path, export=False)

    def test_file_required_no_dummy_fallback(self):
        with self.assertRaisesRegex(ValueError, 'not found'):
            dataset_path(self.path)

    def test_columns_categories_and_zero_sales(self):
        clean, report = self.load(self.rows)
        self.assertEqual(set(clean.category), {'Electronics', 'Furniture'})
        self.assertEqual(report['cleaned_records'], 2)
        self.assertEqual(clean.units_sold.iloc[0], 0)
        with self.assertRaisesRegex(ValueError, 'column'):
            self.load(self.rows.drop(columns='Units Sold'))

    def test_store_local_identity_and_conflicts(self):
        other = self.rows.iloc[[0]].assign(**{'Store ID': 'S2', 'Category': 'Furniture'})
        clean, report = self.load(pd.concat([self.rows, other]))
        self.assertEqual(report['cross_store_category_conflicts'], 1)
        self.assertEqual(len(clean), 3)
        with self.assertRaisesRegex(ValueError, 'Category changes'):
            self.load(pd.concat([self.rows, other.assign(**{'Store ID': 'S1', 'Date': '2022-01-02'})]))

    def test_invalid_dates_sales_and_missing_values(self):
        for col, value in [('Date', '2022-02-30'), ('Units Sold', '-1'), ('Units Sold', 'inf'),
                           ('Units Sold', '1.5'), ('Product ID', None), ('Category', ' '), ('Units Sold', '')]:
            with self.subTest(col=col, value=value):
                bad = self.rows.astype(object).copy(); bad.loc[0, col] = value
                with self.assertRaises(ValueError):
                    self.load(bad)

    def test_identical_duplicates_removed_conflicts_fail(self):
        _, report = self.load(pd.concat([self.rows, self.rows.iloc[[0]]]))
        self.assertEqual(report['exact_duplicates_removed'], 1)
        with self.assertRaisesRegex(ValueError, 'duplicates'):
            self.load(pd.concat([self.rows, self.rows.iloc[[0]].assign(**{'Units Sold': 99})]))


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Small deterministic test fixture, never used as a benchmark replacement.
        cls.data = pd.DataFrame([dict(date=date, product_id='A', store_id=store, category='Electronics',
                                     units_sold=float((i % 7) + offset))
                                 for store, offset in [('S1', 2), ('S2', 20)]
                                 for i, date in enumerate(pd.date_range('2022-01-01', periods=240))])

    def test_chronological_split_and_complete_origins(self):
        split = chronological_split(self.data)
        self.assertLess(split['training'][-1], split['validation'][0])
        self.assertLess(split['validation'][-1], split['testing'][0])
        self.assertEqual([len(v) for v in split.values()], [168, 36, 36])
        for part in ('validation', 'testing'):
            for origin in origins(split[part]):
                self.assertGreaterEqual(origin, split[part][0])
                self.assertLessEqual(origin + pd.Timedelta(days=29), split[part][-1])

    def test_rolling_past_only_and_store_separation(self):
        before = training_features(self.data)
        cutoff = pd.Timestamp('2022-03-01')
        changed = self.data.copy(); changed.loc[changed.date >= cutoff, 'units_sold'] = 9999
        after = training_features(changed)
        pd.testing.assert_frame_equal(before.loc[before.date <= cutoff, FEATURES].reset_index(drop=True),
                                      after.loc[after.date <= cutoff, FEATURES].reset_index(drop=True))
        row = before[(before.date == pd.Timestamp('2022-02-01')) & (before.store_id == 'S1')].iloc[0]
        history = self.data[(self.data.store_id == 'S1') & (self.data.date < row.date)].tail(7).units_sold
        self.assertAlmostEqual(row.rolling_mean_7, history.mean())
        self.assertAlmostEqual(row.rolling_std_7, history.std(ddof=0))
        self.assertFalse(any(x in FEATURES for x in ['Demand Forecast', 'Demand', 'Inventory Level', 'Units Ordered', 'units_sold', 'Price', 'Promotion']))

    def test_missing_dates_remain_unknown_and_series_ineligible(self):
        missing = self.data[self.data.date != pd.Timestamp('2022-06-15')]
        frame = training_features(missing)
        self.assertTrue(frame.loc[frame.date == pd.Timestamp('2022-06-16'), 'lag_1'].isna().all())
        with self.assertRaisesRegex(ValueError, 'No eligible'):
            eligibility(missing, [pd.Timestamp('2022-06-20')])

    def test_recursive_future_actuals_not_used(self):
        class Capture:
            def __init__(self): self.frames = []
            def predict(self, frame):
                self.frames.append(frame.copy())
                return np.full(len(frame), 11.)
        origin = pd.Timestamp('2022-06-01')
        model = Capture(); first = recursive(model, self.data, origin, [('A', 'S1')], 30)
        changed = self.data.copy(); changed.loc[changed.date >= origin, 'units_sold'] = 1e6
        second = recursive(Capture(), changed, origin, [('A', 'S1')], 30)
        pd.testing.assert_frame_equal(first, second)
        self.assertEqual(model.frames[1].lag_1.iloc[0], 11.)
        self.assertEqual(model.frames[7].lag_7.iloc[0], 11.)
        self.assertEqual(model.frames[28].lag_28.iloc[0], 11.)

    def test_all_models_train_forecast_and_keep_identifiers(self):
        origin = pd.Timestamp('2022-06-01')
        history = self.data[self.data.date < origin]
        for name, parameters in [('xgboost', {'n_estimators': 5}),
                                 ('random_forest', {'n_estimators': 5}),
                                 ('prophet', {'changepoint_prior_scale': .01})]:
            with self.subTest(model=name):
                trained, duration = fit(name, history, parameters, [('A', 'S1'), ('A', 'S2')])
                for horizon in (7, 30):
                    forecast, _ = predict(name, trained, history, origin, [('A', 'S1'), ('A', 'S2')], horizon)
                    self.assertEqual(len(forecast), 2 * horizon)
                    self.assertTrue(np.isfinite(forecast.predicted).all())
                    self.assertTrue((forecast.predicted >= 0).all())
                    self.assertEqual(set(forecast.store_id), {'S1', 'S2'})
                    self.assertEqual(set(forecast.product_id), {'A'})
                self.assertGreaterEqual(duration, 0)

    def test_metric_undefined_cases(self):
        self.assertIsNone(metrics([0, 0], [1, 1])['wape'])
        self.assertIsNone(metrics([2, 2], [1, 1])['r2'])
        self.assertEqual(metrics([1, 3], [1, 3])['r2'], 1)

    def test_replenishment_covers_lead_and_review(self):
        predictions = [{'predicted_demand': 10.} for _ in range(30)]
        result = recommendation(predictions, 20, 10, 7, 5, 30, 2)
        self.assertEqual(result['target_stock'], 175)
        self.assertEqual(result['inventory_position'], 48)
        self.assertEqual(result['recommended_reorder'], 127)
        self.assertEqual(result['reorder_point'], 105)
        with self.assertRaises(ValueError): recommendation(predictions[:7], 0, 10, 7)
        with self.assertRaises(ValueError): recommendation(predictions, float('inf'), 7, 0)


class SeriesContextTests(unittest.TestCase):
    def test_history_uses_trained_snapshot_and_store_identity(self):
        from benchmark import experiment
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            pd.DataFrame([
                dict(date='2023-01-01', product_id='P1', store_id='S1', units_sold=99),
                dict(date='2024-01-29', product_id='P1', store_id='S1', units_sold=4),
                dict(date='2024-01-30', product_id='P1', store_id='S1', units_sold=6),
                dict(date='2024-01-30', product_id='P1', store_id='S2', units_sold=999),
            ]).to_csv(directory / 'history.csv', index=False)
            report = dict(run_id='run-1', eligible_series=[dict(product_id='P1', store_id='S1', category='Electronics')])
            with patch.object(experiment, 'latest', return_value=(directory, report)):
                result = series_context('P1', 'S1', 'run-1')
                self.assertEqual(result['history'], [dict(date='2024-01-29', units_sold=4.), dict(date='2024-01-30', units_sold=6.)])
                self.assertEqual(result['forecast_origin'], '2024-01-31')
                self.assertNotIn('current_stock', result)
                with self.assertRaisesRegex(ValueError, 'not eligible'):
                    series_context('P1', 'S2', 'run-1')
                with self.assertRaisesRegex(ValueError, 'run has changed'):
                    series_context('P1', 'S1', 'old-run')
                with self.assertRaisesRegex(ValueError, 'run has changed'):
                    forecast_product('P1', 'S1', 'xgboost', 7, 'old-run')


class ActualExperimentIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.directory, cls.report = latest()
        except FileNotFoundError:
            raise unittest.SkipTest('Train the real benchmark to run artifact/API integration checks')
        import main
        cls.main = main
        cls.client = TestClient(main.app)

    def setUp(self):
        self.main.app.dependency_overrides[self.main.require_user] = lambda: {'role': 'Admin'}
        self.addCleanup(self.main.app.dependency_overrides.clear)

    def test_actual_dataset_file_and_cleaned_export(self):
        clean, report = load_dataset(export=False)
        self.assertTrue(dataset_path().is_file())
        self.assertEqual(report['fingerprint'], self.report['dataset']['fingerprint'])
        self.assertEqual(len(clean), 22800)
        self.assertEqual(report['series'], 30)

    def test_identical_observations_across_models_and_baseline(self):
        frame = pd.read_csv(self.directory / 'predictions.csv')
        keys = ['product_id', 'store_id', 'date', 'origin', 'horizon', 'partition', 'actual']
        reference = None
        for _, group in frame.groupby('model'):
            observed = set(map(tuple, group[keys].to_numpy()))
            if reference is None: reference = observed
            else: self.assertEqual(observed, reference)
        for partition, bounds in self.report['split'].items():
            if partition == 'training': continue
            dates = pd.to_datetime(frame.loc[frame.partition == partition, 'date'])
            self.assertGreaterEqual(dates.min(), pd.Timestamp(bounds[0]))
            self.assertLessEqual(dates.max(), pd.Timestamp(bounds[1]))

    def test_selection_uses_only_validation_scores(self):
        expected = min(self.report['models'], key=lambda m: self.report['models'][m]['validation_mae'])
        self.assertEqual(self.report['best_model'], expected)
        for name, trials in self.report['tuning'].items():
            best = min(trials, key=lambda t: t['validation_mae'])
            self.assertEqual(best['parameters'], self.report['models'][name]['parameters'])
        series = self.report['eligible_series'][0]
        scores = [e for e in self.report['evaluations'] if e['level'] == 'sku_store' and e['partition'] == 'validation'
                  and e['product_id'] == series['product_id'] and e['store_id'] == series['store_id'] and e['horizon'] == 7 and e['model'] in self.report['models']]
        result = forecast_product(series['product_id'], series['store_id'], 'auto', 7)
        self.assertEqual(result['selected_model'], min(scores, key=lambda e: e['mae'])['model'])

    def test_all_saved_models_predict_via_api_and_replenish(self):
        series = self.report['eligible_series'][0]
        for name in MODELS:
            for horizon in (7, 30):
                response = self.client.post('/predict', json={**{k: series[k] for k in ('product_id', 'store_id')},
                    'source': 'benchmark', 'model': name, 'horizon': horizon,
                    'replenishment': dict(current_stock=20, lead_time_days=7, review_period_days=0)})
                self.assertEqual(response.status_code, 200, response.text)
                result = response.json()
                self.assertEqual(len(result['predictions']), horizon)
                self.assertEqual(result['product_id'], series['product_id'])
                self.assertGreaterEqual(result['replenishment']['recommended_reorder'], 0)
                self.assertTrue(all(np.isfinite(p['predicted_demand']) and p['predicted_demand'] >= 0 for p in result['predictions']))

    def test_api_metrics_compare_and_validation(self):
        response = self.client.get('/models/metrics')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['run_id'], self.report['run_id'])
        series = self.report['eligible_series'][0]
        response = self.client.get('/models/compare', params={**series, 'horizon': 30})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['comparisons']), 4)
        for body in [dict(product_id='unknown', store_id='S001', model='auto', horizon=7),
                     dict(product_id='1', store_id='S001', model='invalid', horizon=7),
                     dict(product_id='P0001', store_id='S001', model='xgboost', horizon=90)]:
            response = self.client.post('/predict', json=body)
            self.assertIn(response.status_code, (400, 422))
        self.assertEqual(self.client.get('/models/jobs/../../report').status_code, 404)
        self.assertEqual(self.client.get('/models/jobs/' + 'a' * 32).status_code, 404)

    def test_forecasting_history_and_run_pinning_via_api(self):
        series = self.report['eligible_series'][0]
        response = self.client.get('/models/series', params={
            'product_id': series['product_id'], 'store_id': series['store_id'], 'run_id': self.report['run_id']})
        self.assertEqual(response.status_code, 200)
        context = response.json()
        self.assertEqual(context['run_id'], self.report['run_id'])
        self.assertGreater(len(context['history']), 0)
        response = self.client.post('/predict', json={
            'source': 'benchmark', 'run_id': self.report['run_id'],
            'product_id': series['product_id'], 'store_id': series['store_id'],
            'model': next(iter(self.report['models'])), 'horizon': 7,
            'replenishment': dict(current_stock=20, lead_time_days=7, review_period_days=0)})
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result['forecast_origin'], context['forecast_origin'])
        self.assertAlmostEqual(result['replenishment']['recommended_reorder'], max(result['total_predicted_demand'] - 20, 0), places=3)
        stale = self.client.get('/models/series', params={'product_id': series['product_id'], 'store_id': series['store_id'], 'run_id': 'old-run'})
        self.assertEqual(stale.status_code, 400)
        self.assertIn('run has changed', stale.json()['detail'])

    def test_auth_and_admin_training_guards(self):
        self.main.app.dependency_overrides.clear()
        self.assertEqual(self.client.get('/models/metrics').status_code, 401)
        self.assertEqual(self.client.get('/models/series', params={'product_id': 'P1', 'store_id': 'S1'}).status_code, 401)
        self.main.app.dependency_overrides[self.main.require_user] = lambda: {'role': 'Store Manager'}
        self.assertEqual(self.client.post('/train', json={'source': 'benchmark'}).status_code, 403)
        self.main.app.dependency_overrides[self.main.require_user] = lambda: {'role': 'Admin'}
        with patch.object(self.main, 'start_training', return_value={'job_id': 'test', 'status': 'queued'}):
            response = self.client.post('/train', json={'source': 'benchmark', 'models': ['prophet']})
        self.assertEqual(response.status_code, 202)
        with patch.object(self.main, 'load_training_data', return_value=pd.DataFrame()), \
                patch.object(self.main, 'train_pipeline', return_value={'mae': 1.0}), \
                patch('benchmark.experiment.write_json'):
            legacy = self.client.post('/train', json={})
        self.assertEqual(legacy.status_code, 200)
        self.assertEqual(legacy.json()['metrics']['mae'], 1.0)

    def test_incompatible_experiment_is_rejected_before_loading(self):
        from benchmark import experiment
        broken = {**self.report, 'feature_version': -1}
        series = self.report['eligible_series'][0]
        with patch.object(experiment, 'latest', return_value=(self.directory, broken)):
            with self.assertRaisesRegex(ValueError, 'Incompatible'):
                forecast_product(series['product_id'], series['store_id'], 'prophet', 7)

    def test_background_job_failure_and_concurrent_guard(self):
        from benchmark import api
        from fastapi import HTTPException
        pending = []
        with tempfile.TemporaryDirectory() as temporary, \
                patch.object(api, 'EXPERIMENTS', Path(temporary)), \
                patch.object(api, 'jobs', {}), \
                patch.object(api.executor, 'submit', side_effect=lambda fn: pending.append(fn)), \
                patch.object(api, 'train_experiment', side_effect=ValueError('intentional test failure')):
            job = api.start_training(api.TrainRequest(source='benchmark'))
            self.assertEqual(job['status'], 'queued')
            with self.assertRaises(HTTPException) as error:
                api.start_training(api.TrainRequest(source='benchmark'))
            self.assertEqual(error.exception.status_code, 409)
            pending[0]()
            self.assertEqual(api.jobs[job['job_id']]['status'], 'failed')
            saved = json.loads((Path(temporary) / 'jobs' / f'{job["job_id"]}.json').read_text())
            self.assertEqual(saved['message'], 'intentional test failure')


if __name__ == '__main__':
    unittest.main()
