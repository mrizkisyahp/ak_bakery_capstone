from fastapi import APIRouter, Request, status
from fastapi.responses import JSONResponse

router = APIRouter()

@router.get("/health", tags=["health"])
def health_check(request: Request) -> JSONResponse:
  has_chat_service = (
    getattr(request.app.state, "chat_service", None) is not None
  )
  
  has_forecast_service = (
    getattr(request.app.state, "forecast_service", None) is not None
  )
  
  if has_chat_service and has_forecast_service:
    return JSONResponse(
      status_code=status.HTTP_200_OK,
      content={"status": "ok"}
    )
    
  return JSONResponse(
    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
    content={"status": "unavailable"}
  )
  
  