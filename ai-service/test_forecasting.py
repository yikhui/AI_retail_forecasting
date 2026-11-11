"""Run: python -m unittest discover -s ai-service -v"""
import math
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

from predict import forecast, load_model
from preprocess import clean_sales, engineer_features
from train_model import dummy_data, train


class ForecastTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.path = Path(cls.temp.name) / 'model.pkl'
        cls.data = dummy_data(days=90, products=3)
        cls.metrics = train(cls.data, cls.path, source='test synthetic')
        cls.artifact = load_model(cls.path)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_no_target_or_future_leakage(self):
        cleaned = clean_sales(self.data)
        original = engineer_features(cleaned)
        date = cleaned.sale_date.iloc[100]
        changed = cleaned.copy()
        changed.loc[changed.sale_date >= date, 'quantity_sold'] = 99999
        rebuilt = engineer_features(changed)
        pd.testing.assert_frame_equal(original.loc[cleaned.sale_date <= date],
                                      rebuilt.loc[cleaned.sale_date <= date])

    def test_calendar_lags_and_missing_dates(self):
        cleaned = clean_sales(self.data[self.data.product_id == 1])
        cleaned = cleaned.drop(index=6).reset_index(drop=True)
        features = engineer_features(cleaned)
        index = cleaned.index[cleaned.sale_date == pd.Timestamp('2025-01-14')][0]
        self.assertTrue(np.isnan(features.loc[index, 'lag_7']))
        self.assertTrue(np.isnan(features.iloc[0].rolling_mean_7))

    def test_invalid_and_missing_values(self):
        bad = self.data.copy()
        bad.loc[0, 'quantity_sold'] = -1
        with self.assertRaises(ValueError):
            clean_sales(bad)
        missing = self.data.copy()
        missing.loc[0, 'quantity_sold'] = np.nan
        self.assertEqual(len(clean_sales(missing)), len(missing) - 1)
        duplicate = pd.concat([self.data, self.data.iloc[[0]].assign(quantity_sold=999)])
        with self.assertRaises(ValueError):
            clean_sales(duplicate)

    def test_metrics_and_artifact(self):
        for key in ['mae', 'rmse', 'r2', 'interval_coverage']:
            self.assertTrue(math.isfinite(self.metrics[key]))
        self.assertEqual(sum(self.metrics[k] for k in ['train_samples', 'test_samples',
                                                     'calibration_samples']), len(self.data))
        self.assertEqual(self.artifact['metrics'], self.metrics)
        before = self.path.read_bytes()
        with self.assertRaisesRegex(ValueError, 'already exists'):
            train(self.data, self.path)
        self.assertEqual(before, self.path.read_bytes())

    def test_forecast_unseen_categories_and_reorder(self):
        result = forecast(self.artifact, self.data, 1, 'New category', 'New brand',
                          10, 30, '2025-04-01', {'2025-04-01': 1})
        self.assertEqual(len(result['predictions']), 30)
        self.assertEqual(result['predictions'][0]['promotion_flag'], 1)
        for day in result['predictions']:
            self.assertLessEqual(0, day['ci_lower'])
            self.assertLessEqual(day['ci_lower'], day['predicted_demand'])
            self.assertLessEqual(day['predicted_demand'], day['ci_upper'])
        total = sum(day['predicted_demand'] for day in result['predictions'])
        self.assertEqual(result['suggested_reorder'], round(max(0, round(total, 2) - 10), 2))
        plenty = forecast(self.artifact, self.data, 1, 'Grocery', 'Brand 1', 100000, 7, '2025-04-01')
        self.assertEqual(plenty['suggested_reorder'], 0)

    def test_cold_start_and_validation(self):
        result = forecast(self.artifact, pd.DataFrame(), 999, None, None, 0, 7, '2025-04-01')
        self.assertTrue(result['cold_start'])
        with self.assertRaises(ValueError):
            forecast(self.artifact, self.data, 1, 'A', 'B', 0, 91)
        with self.assertRaises(ValueError):
            train(self.data.head(10), self.path)

    def test_recommendation_exact_shortfall_and_boundaries(self):
        class ConstantDemand:
            def predict(self, frame):
                return [10.25]

        artifact = {**self.artifact, 'pipeline': ConstantDemand()}
        for stock, expected in [(0, 20.5), (5, 15.5), (20, 0.5), (20.5, 0), (21, 0)]:
            with self.subTest(stock=stock):
                result = forecast(artifact, pd.DataFrame(), 1, 'A', 'B', stock,
                                  2, '2026-10-18')
                self.assertEqual(result['total_predicted_demand'], 20.5)
                self.assertEqual(result['recommended_reorder'], expected)
                self.assertEqual(result['suggested_reorder'], expected)

    def test_recursive_lags_use_exact_dates(self):
        class Capture:
            def __init__(self):
                self.rows = []

            def predict(self, frame):
                self.rows.append(frame.iloc[0].to_dict())
                return [100 + len(self.rows)]

        capture = Capture()
        artifact = {**self.artifact, 'pipeline': capture}
        forecast(artifact, self.data, 1, 'A', 'B', 1000, 15, '2025-04-01')
        self.assertEqual(capture.rows[1]['lag_1'], 101)
        self.assertEqual(capture.rows[7]['lag_7'], 101)
        self.assertEqual(capture.rows[14]['lag_14'], 101)
        self.assertEqual(capture.rows[1]['current_stock'], 899)

    def test_gap_after_last_sale_is_bridged(self):
        class Capture:
            def __init__(self):
                self.rows = []

            def predict(self, frame):
                self.rows.append(frame.iloc[0].to_dict())
                return [5]

        capture = Capture()
        artifact = {**self.artifact, 'pipeline': capture}
        # Dummy history ends 2025-03-31; start a week later.
        result = forecast(artifact, self.data, 1, 'A', 'B', 1000, 3, '2025-04-08')
        self.assertEqual(len(result['predictions']), 3)
        self.assertEqual(result['predictions'][0]['date'], '2025-04-08')
        self.assertEqual(len(capture.rows), 7 + 3)
        self.assertEqual(capture.rows[7]['lag_1'], 5)
        self.assertFalse(np.isnan(capture.rows[7]['rolling_mean_7']))

    def test_api_integration_and_access_guards(self):
        import main
        from fastapi import HTTPException

        class Database:
            def __init__(self):
                self.queries = []

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def cursor(self):
                return self

            def execute(self, sql, params):
                self.queries.append((sql, params))

            def fetchone(self):
                if len(self.queries) == 1:
                    return {'category': 'Grocery', 'brand': 'Brand 1'}
                return {'stock': 100}

            def fetchall(self):
                return []

        database = Database()
        with patch.object(main, 'MODEL_PATH', self.path), patch.object(main, 'get_db', return_value=database):
            result = main.predict(main.PredictRequest(product_id=1, horizon_days=7))
            self.assertEqual(result['current_stock'], 100)
            self.assertEqual(len(result['predictions']), 7)
            self.assertEqual(main.get_metrics(), self.metrics)
            self.assertTrue(main.health()['model_exists'])
            self.assertEqual(len(database.queries), 3)
        with self.assertRaises(HTTPException) as unauthorized:
            main.require_user(None)
        self.assertEqual(unauthorized.exception.status_code, 401)
        with self.assertRaises(HTTPException) as forbidden:
            main.require_admin({'role': 'Store Manager'})
        self.assertEqual(forbidden.exception.status_code, 403)


if __name__ == '__main__':
    unittest.main()
