import unittest
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.endpoints.forecast import router
from app.schemas.forecast import ForecastPredictionItem, ForecastResponse


class TestForecastEndpoint(unittest.TestCase):

  def setUp(self):
    self.app = FastAPI()
    self.app.include_router(router)

    self.forecast_service = Mock()
    self.app.state.forecast_service = self.forecast_service

    self.client = TestClient(
      self.app,
      raise_server_exceptions=False,
    )

  def test_forecast_success(self):
    self.forecast_service.predict_sales.return_value = ForecastResponse(
      success=True,
      model_version="1.1.0",
      model_name="Adaptive50+Ridge(a=50.0) log1p",
      predictions=[
        ForecastPredictionItem(
          product_id="P015",
          eligible=True,
          prediction_mode="ml_adaptive_ridge_fs02",
          predicted_weekly_qty_w4=12.91,
          lower_bound_p10=5.4,
          upper_bound_p90=19.35,
          note="Estimasi penjualan tercatat pekan W4 (lead time 6 hari), bukan rekomendasi produksi langsung.",
        )
      ],
    )

    response = self.client.post(
      "/forecast",
      json={
        "records": [
          {
            "product_id": "P015",
            "lag_2": 11.0,
            "lag_3": 7.0,
            "rolling_mean_4": 12.5,
          }
        ]
      },
    )

    self.assertEqual(response.status_code, 200)
    self.assertTrue(response.json()["success"])
    self.assertEqual(response.json()["predictions"][0]["predicted_weekly_qty_w4"], 12.91)
    self.forecast_service.predict_sales.assert_called_once()

  def test_forecast_null_numeric_fields_allowed(self):
    self.forecast_service.predict_sales.return_value = ForecastResponse(
      success=True,
      model_version="1.1.0",
      model_name="Adaptive50+Ridge(a=50.0) log1p",
      predictions=[],
    )

    response = self.client.post(
      "/forecast",
      json={
        "records": [
          {
            "product_id": "P015",
            "lag_2": None,
            "lag_3": None,
            "rolling_mean_4": None,
          }
        ]
      },
    )

    self.assertEqual(response.status_code, 200)
    self.forecast_service.predict_sales.assert_called_once()

  def test_forecast_empty_records_returns_422(self):
    response = self.client.post("/forecast", json={"records": []})

    self.assertEqual(response.status_code, 422)
    self.forecast_service.predict_sales.assert_not_called()

  def test_forecast_blank_product_id_returns_422(self):
    response = self.client.post(
      "/forecast",
      json={"records": [{"product_id": "   ", "lag_2": 5.0}]},
    )

    self.assertEqual(response.status_code, 422)
    self.forecast_service.predict_sales.assert_not_called()

  def test_forecast_negative_value_returns_422(self):
    response = self.client.post(
      "/forecast",
      json={"records": [{"product_id": "P015", "lag_2": -5.0}]},
    )

    self.assertEqual(response.status_code, 422)
    self.forecast_service.predict_sales.assert_not_called()

  def test_forecast_non_numeric_value_returns_422(self):
    response = self.client.post(
      "/forecast",
      json={"records": [{"product_id": "P015", "lag_2": "N/A"}]},
    )

    self.assertEqual(response.status_code, 422)
    self.forecast_service.predict_sales.assert_not_called()

  def test_forecast_internal_error_returns_500(self):
    self.forecast_service.predict_sales.side_effect = RuntimeError("internal error")

    response = self.client.post(
      "/forecast",
      json={"records": [{"product_id": "P015", "lag_2": 10.0}]},
    )

    self.assertEqual(response.status_code, 500)


if __name__ == "__main__":
  unittest.main()