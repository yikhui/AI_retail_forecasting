"""Operational workflow checks use isolated artifacts and genuine model inference."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
import operational as op


def fixture():
    return pd.DataFrame([dict(product_id=1, sale_date=date, quantity_sold=5 + i % 7, category='Grocery')
                         for i, date in enumerate(pd.date_range('2026-01-01', periods=110))])


class OperationalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temp.name)
        with patch.object(op, 'ROOT', cls.root):
            cls.report = op.train(fixture(), candidates={
                'xgboost': [{'n_estimators': 3, 'max_depth': 2}],
                'random_forest': [{'n_estimators': 3, 'max_depth': 2}],
                'prophet': [{'changepoint_prior_scale': .01}]})
            directory, _ = op.read_run(cls.report['run_id'])
            cls.report['database_sync'] = 'completed'
            (directory / 'report.json').write_text(json.dumps(cls.report))
            op.activate(cls.report['run_id'])

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_transactions_are_aggregated_not_deduplicated(self):
        data = fixture()
        rows = op.daily_sales(pd.concat([data, data.iloc[[0]]]))
        self.assertEqual(rows.units_sold.iloc[0], 10)
        self.assertEqual(len(rows), 110)
        missing = op.daily_sales(data.drop(index=1))
        self.assertNotIn(pd.Timestamp('2026-01-02'), set(missing.date))

    def test_all_models_use_identical_features_targets_and_held_out_days(self):
        self.assertEqual(set(self.report['models']), set(op.MODELS))
        directory = self.root / 'runs' / self.report['run_id']
        scored = pd.read_csv(directory / 'evaluation-predictions.csv')
        reference = None
        for _, group in scored.groupby('model'):
            observed = set(map(tuple, group[['product_id', 'date', 'partition', 'units_sold']].to_numpy()))
            if reference is None: reference = observed
            else: self.assertEqual(reference, observed)
        for entry in self.report['evaluations']:
            self.assertTrue(np.isfinite(entry['mae']))
            self.assertTrue(np.isfinite(entry['rmse']))
        expected = min(self.report['models'], key=lambda name: self.report['models'][name]['validation_mae'])
        self.assertEqual(expected, self.report['best_model'])

    def test_live_history_updates_predictions_without_retraining_or_modifying_artifacts(self):
        before = {p: p.read_bytes() for p in self.root.rglob('*.joblib')}
        data = fixture()
        recent = data.iloc[[-1]].assign(sale_date=pd.Timestamp('2026-04-21'), quantity_sold=99)
        with patch.object(op, 'ROOT', self.root), patch.object(op, 'fit_model', side_effect=AssertionError('Inference retrained')):
            result = op.forecast(pd.concat([data, recent]), 1, 2, 7, compare=True, start_date='2026-04-22')
            self.assertEqual(len(result['comparisons']), 3)
            for row in result['comparisons']:
                self.assertEqual(len(row['predictions']), 7)
                self.assertEqual(row['predictions'][0]['date'], '2026-04-22')
                self.assertEqual(row['current_stock'], 2)
                self.assertTrue(all(np.isfinite(day['predicted_demand']) for day in row['predictions']))
                self.assertAlmostEqual(row['suggested_reorder'], max(0, row['total_predicted_demand']-2), places=3)
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.rglob('*.joblib')})

    def test_stale_untrained_and_changed_versions_are_explicit(self):
        with patch.object(op, 'ROOT', self.root):
            for kwargs in [dict(start_date='2026-06-30'), dict(run_id='old-run')]:
                with self.assertRaises(ValueError): op.forecast(fixture(), 1, 0, **kwargs)
            with self.assertRaisesRegex(ValueError, 'not eligible'):
                op.forecast(fixture(), 999, 0)
            with self.assertRaises(ValueError): op.read_run('../escape')

    def test_future_targets_do_not_enter_recursive_features(self):
        class Capture:
            def __init__(self): self.rows = []
            def predict(self, frame): self.rows.append(frame.copy()); return np.full(len(frame), 4.)
        history = op.daily_sales(fixture())
        origin = pd.Timestamp('2026-03-01')
        model = Capture()
        op.recursive('xgboost', model, history, origin, [('1', op.STORE)], 2)
        self.assertEqual(model.rows[1].lag_1.iloc[0], 4.)
        changed = history.copy(); changed.loc[changed.date >= origin, 'units_sold'] = 9999
        other = Capture(); op.recursive('xgboost', other, changed, origin, [('1', op.STORE)], 2)
        for a, b in zip(model.rows, other.rows): pd.testing.assert_frame_equal(a, b)

    def test_failed_database_sync_preserves_active_model_and_prior_artifacts(self):
        before = (self.root / 'active.json').read_bytes()
        files = {p: p.read_bytes() for p in (self.root / 'runs' / self.report['run_id']).rglob('*') if p.is_file()}
        def predictions(name, trained, history, origin, keys, horizon):
            return pd.DataFrame([dict(product_id=p, date=date, predicted=5.) for p, _ in keys for date in pd.date_range(origin, periods=horizon)])
        with patch.object(op, 'ROOT', self.root), patch.object(op, 'fit_model', return_value={}), \
                patch.object(op, 'recursive', side_effect=predictions), \
                patch.object(op, 'persist_report', side_effect=RuntimeError('Database unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'Database unavailable'):
                op.train(fixture(), get_db=lambda: None, candidates={name: [{}] for name in op.MODELS})
        self.assertEqual(before, (self.root / 'active.json').read_bytes())
        self.assertEqual(files, {p: p.read_bytes() for p in files})

    def test_operational_api_access_validation_and_live_database_history(self):
        from fastapi.testclient import TestClient
        import main
        client = TestClient(main.app)
        self.addCleanup(main.app.dependency_overrides.clear)
        self.assertEqual(client.get('/operational/models').status_code, 401)
        self.assertEqual(client.post('/operational/predict', json={'product_id': 1}).status_code, 401)
        main.app.dependency_overrides[main.require_user] = lambda: {'role': 'Store Manager'}
        self.assertEqual(client.post('/operational/train').status_code, 403)
        self.assertEqual(client.post('/operational/activate', json={'run_id': 'anything'}).status_code, 403)
        for body in [{'product_id': -1}, {'product_id': 1, 'model': 'extra_algorithm'}, {'product_id': 1, 'horizon_days': 0}]:
            self.assertEqual(client.post('/operational/predict', json=body).status_code, 422)
        class Database:
            def __init__(self): self.queries = []
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def cursor(self): return self
            def execute(self, sql, args): self.queries.append((sql, args))
            def fetchone(self): return {'id': 1} if len(self.queries) == 1 else {'stock': 15}
            def fetchall(self): return fixture().to_dict(orient='records')
        database = Database()
        with patch.object(main, 'get_db', return_value=database), patch('operational.forecast', return_value={'source': 'operational'}) as predict:
            response = client.post('/operational/predict', json={'product_id': 1, 'model': 'random_forest'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(predict.call_args.args[2], 15)
        self.assertIn('SUM(sh.quantity_sold)', database.queries[-1][0])
        self.assertEqual(len(predict.call_args.args[0]), 110)


if __name__ == '__main__': unittest.main()
