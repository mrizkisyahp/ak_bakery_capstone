from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

PredictionMode = Literal[
  "ml_adaptive_ridge_fs02",
  "historical_median_fallback",
  "not_supported_unknown_sku"
]

class ForecastRecordInput(BaseModel):
  
  model_config = ConfigDict(str_strip_whitespace=True)
  
  product_id: str = Field(
    min_length=1,
    description="Kode SKU produk Transmart, misalnya 015"
  )
  
  lag_2: float | None = Field(
    default=None,
    ge=0.0,
    allow_inf_nan=False,
    description="Total qty terjual 2 pekan sebelum target W4"
  )
  
  lag_3: float | None = Field(
    default=None,
    ge=0.0,
    allow_inf_nan=False,
    description="Total qty terjual 3 pekan sebelum target W4"
  )
  
  rolling_mean_4: float | None = Field(
    default=None,
    ge=0.0,
    allow_inf_nan=False,
    description="Rata-rata qty 4 pekan histori terakhir sebelum origin"
  )
  
class ForecastRequest(BaseModel):
  records: list[ForecastRecordInput] = Field(
    min_length=1,
    max_length=100,
    description="Daftar produk yang akan diprediksi (1-100 item)"
  )
  
class ForecastPredictionItem(BaseModel):
  product_id: str
  eligible: bool
  prediction_mode: PredictionMode
  predicted_weekly_qty_w4: float | None
  lower_bound_p10: float | None
  upper_bound_p90: float | None
  note: str

class ForecastResponse(BaseModel):
  success: bool
  model_version: str
  model_name: str
  predictions: list[ForecastPredictionItem]