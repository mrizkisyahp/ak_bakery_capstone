import secrets 

from fastapi import HTTPException, Security, status
from fastapi.security import APIKeyHeader

from app.core.config import get_settings

api_key_header = APIKeyHeader(
  name="X-API-Key",
  scheme_name="ApiKeyAuth",
  description="Masukkan AI Service API Key.",
  auto_error=False
)

def verify_api_key(api_key: str | None = Security(api_key_header)) -> None:
  settings = get_settings()
  expected_api_key = settings.ai_service_api_key.get_secret_value()
  
  if not expected_api_key:
    raise HTTPException(
      status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
      detail="AI Service API key belum dikonfigurasi."
    )
    
  if not api_key or not secrets.compare_digest(
    api_key,
    expected_api_key
  ):
    raise HTTPException(
      status_code=status.HTTP_401_UNAUTHORIZED,
      detail="API key tidak valid."
    )
  