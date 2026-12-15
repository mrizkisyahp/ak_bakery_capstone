from contextlib import asynccontextmanager

from fastapi.responses import RedirectResponse
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException

from app.api.exception_handlers import (
  app_error_handler,
  http_exception_handler,
  validation_exception_handler,
  unhandled_exception_handler
)

from app.api.endpoints.health import router as health_router
from app.api.v1.router import router
from app.core.config import get_settings
from app.core.exceptions import AppError
from app.integrations.qdrant.client import get_qdrant_connection
from app.rag.pipeline import RAGPipeline
from app.services.chat_service import ChatService
from app.services.forecast_service import ForecastService

@asynccontextmanager
async def lifespan(app: FastAPI):
  # inisialisasi dependencies chatbot ketika startup
  rag_pipeline = RAGPipeline()
  chat_service = ChatService(
    rag_pipeline=rag_pipeline
  )
  forecast_service = ForecastService()
    
  app.state.chat_service = chat_service
  app.state.forecast_service = forecast_service
  
  try:
    yield
  finally:
    # menutup koneksi Qdrant ketika aplikasi berhenti
    get_qdrant_connection().close()

settings = get_settings()

app = FastAPI(
  title=settings.app_name,
  debug=settings.app_debug,
  lifespan=lifespan
)

# registrasi exception handlers
app.add_exception_handler(
  AppError,
  app_error_handler
)

app.add_exception_handler(
  HTTPException,
  http_exception_handler
)

app.add_exception_handler(
  RequestValidationError,
  validation_exception_handler
)

app.add_exception_handler(
  Exception,
  unhandled_exception_handler
)

app.include_router(router)

app.include_router(health_router)

@app.get("/", include_in_schema=False)
def root():
  return RedirectResponse(url="/docs")