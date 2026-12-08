import unittest
from unittest.mock import Mock

from app.schemas.forecast import ForecastRecordInput, ForecastResponse
from app.services.forecast_service import ForecastService


class TestForecastService(unittest.TestCase):

  def setUp(self):
    self.mock_predictor = Mock()
    self.mock_predictor.model_version = "1.1.0"
    self.mock_predictor.model_name = "Adaptive50+Ridge(a=50.0) log1p"

    self.service = ForecastService(predictor=self.mock_predictor)

  def test_predict_sales_success(self):
    self.mock_predictor.predict.return_value = [
      {
        "product_id": "P015",
        "eligible": True,
        "prediction_mode": "ml_adaptive_ridge_fs02",
        "predicted_weekly_qty_w4": 12.91,
        "lower_bound_p10": 5.4,
        "upper_bound_p90": 19.35,
        "note": "Estimasi penjualan tercatat pekan W4 (lead time 6 hari), bukan rekomendasi produksi langsung.",
      }
    ]

    records = [
      ForecastRecordInput(
        product_id="P015",
        lag_2=11.0,
        lag_3=7.0,
        rolling_mean_4=12.5,
      )
    ]

    result = self.service.predict_sales(records=records)

    self.assertIsInstance(result, ForecastResponse)
    self.assertTrue(result.success)
    self.assertEqual(result.model_version, "1.1.0")
    self.assertEqual(len(result.predictions), 1)
    self.assertEqual(result.predictions[0].product_id, "P015")

    self.mock_predictor.predict.assert_called_once_with(
      [
        {
          "product_id": "P015",
          "lag_2": 11.0,
          "lag_3": 7.0,
          "rolling_mean_4": 12.5,
        }
      ]
    )

  def test_dependency_injection(self):
    self.assertIs(self.service.predictor, self.mock_predictor)


if __name__ == "__main__":
  unittest.main()