from fastapi import APIRouter, Request

from app.schemas.forecast import ForecastRequest, ForecastResponse

router = APIRouter()

@router.post(
  "/forecast",
  response_model=ForecastResponse,
)

def forecast_sales(
  payload: ForecastRequest,
  request: Request
) -> ForecastResponse:
  forecast_service = request.app.state.forecast_service
  
  return forecast_service.predict_sales(
    records=payload.records
  )