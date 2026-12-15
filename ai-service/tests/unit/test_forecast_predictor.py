import unittest
from unittest.mock import Mock

import numpy as np

from app.core.exceptions import InvalidInputError
from app.forecasting.predictor import SalesForecastPredictor


def create_mock_bundle() -> dict:
  mock_pipeline = Mock()
  mock_pipeline.predict.side_effect = lambda df: np.zeros(len(df))

  return {
    "model_version": "1.1.0",
    "model_name": "Adaptive50+Ridge(a=50.0) log1p",
    "sklearn_pipeline": mock_pipeline,
    "num_cols": ["lag_2", "lag_3", "rolling_mean_4"],
    "local_col": "rolling_mean_4",
    "local_weight": 0.5,
    "prod_base": {"P015": float(np.log1p(10.0))},
    "global_base": float(np.log1p(10.0)),
    "group_med": {
      "lag_2": {"P015": 10.0},
      "lag_3": {"P015": 10.0},
      "rolling_mean_4": {"P015": 10.0},
    },
    "global_med": {
      "lag_2": 10.0,
      "lag_3": 10.0,
      "rolling_mean_4": 10.0,
    },
    "log_resid_q10": -0.5,
    "log_resid_q90": 0.5,
    "resid_clip_bounds": [-1.0, 1.0],
    "eligible_products": ["P015"],
    "non_eligible_fallback": {
      "P001": {
        "historical_weekly_median": 6.0,
        "observed_weeks": 5,
      }
    },
  }


class TestSalesForecastPredictor(unittest.TestCase):

  def setUp(self):
    self.predictor = SalesForecastPredictor(bundle=create_mock_bundle())

  def test_predict_mixed_batch_preserves_order(self):
    records = [
      {"product_id": "P999", "lag_2": 5.0, "lag_3": 4.0, "rolling_mean_4": 4.5},
      {"product_id": "P015", "lag_2": 10.0, "lag_3": 10.0, "rolling_mean_4": 10.0},
      {"product_id": "P001", "lag_2": None, "lag_3": None, "rolling_mean_4": None},
    ]

    results = self.predictor.predict(records)

    self.assertEqual(len(results), 3)
    self.assertEqual(
      [item["product_id"] for item in results],
      ["P999", "P015", "P001"],
    )

    # 1. Unknown SKU
    self.assertFalse(results[0]["eligible"])
    self.assertEqual(results[0]["prediction_mode"], "not_supported_unknown_sku")
    self.assertIsNone(results[0]["predicted_weekly_qty_w4"])

    # 2. Eligible SKU (ML)
    self.assertTrue(results[1]["eligible"])
    self.assertEqual(results[1]["prediction_mode"], "ml_adaptive_ridge_fs02")
    self.assertEqual(results[1]["predicted_weekly_qty_w4"], 10.0)
    self.assertLessEqual(results[1]["lower_bound_p10"], 10.0)
    self.assertGreaterEqual(results[1]["upper_bound_p90"], 10.0)

    # 3. Non-eligible fallback
    self.assertFalse(results[2]["eligible"])
    self.assertEqual(results[2]["prediction_mode"], "historical_median_fallback")
    self.assertEqual(results[2]["predicted_weekly_qty_w4"], 6.0)
    self.assertLessEqual(results[2]["lower_bound_p10"], 6.0)
    self.assertGreaterEqual(results[2]["upper_bound_p90"], 6.0)

  def test_predict_eligible_with_none_features_uses_imputation(self):
    results = self.predictor.predict(
      [{"product_id": "P015", "lag_2": None, "lag_3": None, "rolling_mean_4": None}]
    )

    self.assertEqual(len(results), 1)
    self.assertTrue(results[0]["eligible"])
    self.assertEqual(results[0]["predicted_weekly_qty_w4"], 10.0)

  def test_predict_empty_records_raises_error(self):
    with self.assertRaises(InvalidInputError):
      self.predictor.predict([])

  def test_invalid_bundle_raises_value_error(self):
    with self.assertRaises(ValueError):
      SalesForecastPredictor(bundle={"model_version": "1.0.0"})

  def test_real_bundle_parity_for_p015(self):
    real_predictor = SalesForecastPredictor()
    results = real_predictor.predict(
      [{"product_id": "P015", "lag_2": 11.0, "lag_3": 7.0, "rolling_mean_4": 12.5}]
    )

    self.assertEqual(results[0]["predicted_weekly_qty_w4"], 12.17)
    self.assertEqual(results[0]["lower_bound_p10"], 5.48)
    self.assertEqual(results[0]["upper_bound_p90"], 18.27)


if __name__ == "__main__":
  unittest.main()