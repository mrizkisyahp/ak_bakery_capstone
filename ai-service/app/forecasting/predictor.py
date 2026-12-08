from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from app.core.config import BASE_DIR
from app.core.exceptions import InvalidInputError

DEFAULT_FORECAST_BUNDLE_PATH = (
  BASE_DIR
  / "models"
  / "sales_forecasting"
  / "adiskirani_forecast_bundle.joblib"
)

REQUIRED_BUNDLE_KEYS = {
  "model_version",
  "model_name",
  "sklearn_pipeline",
  "num_cols",
  "prod_base",
  "global_base",
  "group_med",
  "global_med",
  "log_resid_q10",
  "log_resid_q90",
  "resid_clip_bounds",
  "eligible_products",
  "non_eligible_fallback"
}

class SalesForecastPredictor:
  
  def __init__(
    self,
    bundle_path: Path | None = None,
    bundle: dict[str, Any] | None = None
  ):
    if bundle is not None:
      self.bundle_path = bundle_path
      self.bundle = bundle
    else:
      self.bundle_path = bundle_path or DEFAULT_FORECAST_BUNDLE_PATH
      if not self.bundle_path.exists():
        raise FileNotFoundError(
          f"Model forecasting tidak ditemukan: {self.bundle_path}"
        )
      self.bundle = joblib.load(self.bundle_path)
    
    self._validate_bundle(self.bundle)
    self.eligible_products = set(self.bundle["eligible_products"])
    self.fallback_map = self.bundle.get("non_eligible_fallback", {})
    self.num_cols: list[str] = self.bundle["num_cols"]
    self.q10: float = float(self.bundle["log_resid_q10"])
    self.q90: float = float(self.bundle["log_resid_q90"])

  @property
  def model_version(self) -> str:
    return str(self.bundle["model_version"])

  @property
  def model_name(self) -> str:
    return str(self.bundle["model_name"])
  
  def predict(
    self,
    records: list[dict[str, Any]]
  ) -> list[dict[str, Any]]:
    if not records:
      raise InvalidInputError("Records tidak boleh kosong.")
    
    responses: list[dict[str, Any] | None] = []
    eligible_indices: list[int] = []
    eligible_rows: list[dict[str, Any]] = []
    
    for index, record in enumerate(records):
      product_id = str(record.get("product_id", "")).strip()
      
      if product_id in self.eligible_products:
        eligible_indices.append(index)
        eligible_rows.append(
          self._extract_feature_row(product_id, record)
        )
        responses.append(None)
      elif product_id in self.fallback_map:
        responses.append(
          self._build_fallback_prediction(product_id)
        )
      else:
        responses.append(
          self._build_unknown_sku_prediction(product_id)
        )
        
    if eligible_rows:
      batch_predictions = self._predict_eligible_batch(eligible_rows)
      for position, prediction in zip(eligible_indices, batch_predictions):
        responses[position] = prediction
    
    return [item for item in responses if item is not None]
  
  def _extract_feature_row(
    self,
    product_id: str,
    record: dict[str, Any]
  ) -> dict[str, Any]:
    row: dict[str, Any] = {"product_id": product_id}
    for col in self.num_cols:
      row[col] = record.get(col, np.nan)
    return row

  def _predict_eligible_batch(
    self,
    eligible_rows: list[dict[str, Any]],
  ) -> list[dict[str, Any]]:
    df_in = pd.DataFrame(eligible_rows)
    
    for col in self.num_cols:
      values = pd.to_numeric(
        df_in[col],
        errors="coerce"
      ).to_numpy(dtype="float")
      df_in[col] = np.where(
        np.isfinite(values),
        np.maximum(values, 0.0),
        np.nan
      )
      
    features_df = df_in[["product_id"] + self.num_cols].copy()
    for col in self.num_cols:
      features_df[col] = (
        features_df[col]
        .fillna(features_df["product_id"].map(self.bundle["group_med"][col]))
        .fillna(self.bundle["global_med"][col])
      )
    
    prod_base = (
      df_in["product_id"]
      .map(self.bundle["prod_base"])
      .fillna(self.bundle["global_base"])
      .to_numpy(dtype=float)
    )
    local_col = self.bundle.get("local_col")
    local_weight = float(self.bundle.get("local_weight", 0.0))
    
    if local_col:
      local_raw = df_in[local_col].to_numpy(dtype="float")
    else:
      local_raw = np.full(len(df_in), np.nan)
      
    local_log = np.where(
      np.isnan(local_raw),
      prod_base,
      np.log1p(np.maximum(np.nan_to_num(local_raw, nan=0.0), 0.0))
    )
    anchor = local_weight * local_log + (1.0 - local_weight) * prod_base
    
    resid_low, resid_high = self.bundle["resid_clip_bounds"]
    raw_residual = self.bundle["sklearn_pipeline"].predict(features_df)
    clipped_residual = np.clip(raw_residual, resid_low, resid_high)
    z_hat = np.clip(anchor + clipped_residual, 0.0, np.log1p(10000.0))
    
    preds = np.expm1(z_hat)
    lowers = np.expm1(np.maximum(z_hat + self.q10, 0.0))
    uppers = np.expm1(np.maximum(z_hat + self.q90, 0.0))
    
    results: list[dict[str, Any]] = []
    for product_id, pred, lower, upper in zip(
      df_in["product_id"],
      preds,
      lowers,
      uppers
    ):
      results.append(
        {
          "product_id": product_id,
          "eligible": True,
          "prediction_mode": "ml_adaptive_ridge_fs02",
          "predicted_weekly_qty_w4": round(float(pred), 2),
          "lower_bound_p10": round(float(min(lower, pred)), 2),
          "upper_bound_p90": round(float(max(upper, pred)), 2),
          "note": (
            "Estimasi penjualan tercatat pekan W4 (lead time 6 hari), "
            "bukan rekomendasi produksi langsung."
          )
        }
      )
      
    return results
  
  def _build_fallback_prediction(self, product_id: str) -> dict[str, Any]:
    fallback_info = self.fallback_map[product_id]
    median_qty = float(fallback_info["historical_weekly_median"])
    observed_weeks = int(fallback_info["observed_weeks"])
    
    z_median = np.log1p(max(0.0, median_qty))
    lower = float(np.expm1(max(0.0, z_median + self.q10)))
    upper = float(np.expm1(max(0.0, z_median + self.q90)))
    
    return {
      "product_id": product_id,
      "eligible": False,
      "prediction_mode": "historical_median_fallback",
      "predicted_weekly_qty_w4": round(median_qty, 2),
      "lower_bound_p10": round(min(lower, median_qty), 2),
      "upper_bound_p90": round(max(upper, median_qty), 2),
      "note": (
        f"SKU di luar cakupan ML ({observed_weeks} pekan histori); "
        "memakai median historis."
      )
    }
  
  @staticmethod
  def _build_unknown_sku_prediction(product_id: str) -> dict[str, Any]:
    return {
      "product_id": product_id,
      "eligible": False,
      "prediction_mode": "not_supported_unknown_sku",
      "predicted_weekly_qty_w4": None,
      "lower_bound_p10": None,
      "upper_bound_p90": None,
      "note": "Produk belum memiliki histori Transmart yang memadai."
    }
  
  @staticmethod
  def _validate_bundle(bundle: Any) -> None:
    if not isinstance(bundle, dict):
      raise ValueError("Format bundle model forecasting tidak valid.")
    
    missing_keys = REQUIRED_BUNDLE_KEYS - set(bundle.keys())
    if missing_keys:
      raise ValueError(
        f"Key wajib pada bundle forecasting tidak lengkap: {sorted(missing_keys)}"
      )