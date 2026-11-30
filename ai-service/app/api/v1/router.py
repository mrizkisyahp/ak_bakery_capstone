from fastapi import APIRouter

from app.api.endpoints import chat, faq

router = APIRouter()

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