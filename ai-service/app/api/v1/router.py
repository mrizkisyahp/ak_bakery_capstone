from fastapi import APIRouter, Depends

from app.api.endpoints import chat, faq, forecast
from app.core.security import verify_api_key

router = APIRouter(
  dependencies=[Depends(verify_api_key)]
)

router.include_router(
  chat.router,
  prefix="/api/v1",
  tags=["chat"]
)

router.include_router(
  faq.router,
  prefix="/api/v1",
  tags=["FAQ"]
)

router.include_router(
  forecast.router,
  prefix="/api/v1",
  tags=["forecast"]
)