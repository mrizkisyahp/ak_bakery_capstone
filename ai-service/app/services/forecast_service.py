from app.forecasting.predictor import SalesForecastPredictor
from app.schemas.forecast import (
  ForecastPredictionItem,
  ForecastRecordInput,
  ForecastResponse
)

class ForecastService:
  
  def __init__(
    self, 
    predictor: SalesForecastPredictor | None = None
  ):
    self.predictor = (
      predictor
      if predictor is not None
      else SalesForecastPredictor()
    )
    
  def predict_sales(
    self,
    records: list[ForecastRecordInput],
  ) -> ForecastResponse:
    raw_records = [record.model_dump() for record in records]
    raw_predictions = self.predictor.predict(raw_records)
    
    predictions = [
      ForecastPredictionItem.model_validate(item)
      for item in raw_predictions
    ]
    
    return ForecastResponse(
      success=True,
      model_version=self.predictor.model_version,
      model_name=self.predictor.model_name,
      predictions=predictions
    )