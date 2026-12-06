import logging 

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.core.exceptions import AppError

logger = logging.getLogger(__name__)

async def app_error_handler(
  request: Request,
  exc: AppError
) -> JSONResponse:
  return JSONResponse(
    status_code=exc.status_code,
    content={
      "success": False,
      "error": {
        "code": exc.error_code,
        "message": exc.message
      }
    }
  )
  
async def http_exception_handler(
  request: Request,
  exc: HTTPException
) -> JSONResponse:
  status_codes = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    429: "TOO_MANY_REQUESTS"
  }
  
  code = status_codes.get(
    exc.status_code,
    "HTTP_ERROR"
  )
  
  message = (
    exc.detail
    if isinstance(exc.detail, str)
    else "Terjadi kesalahan pada HTTP request."
  )
  
  return JSONResponse(
    status_code=exc.status_code,
    content={
      "success": False,
      "error": {
        "code": code,
        "message": message
      }
    },
    headers=exc.headers
  )
  
async def validation_exception_handler(
  request: Request,
  exc: RequestValidationError
) -> JSONResponse:
  details = [
    {
      "location": list(item["loc"]),
      "message": item["msg"],
      "type": item["type"]
    }
    for item in exc.errors()
  ]
  
  return JSONResponse(
    status_code=422,
    content={
      "success": False,
      "error": {
        "code": "VALIDATION_ERROR",
        "message": "Data request tidak valid.",
        "details": details
      }
    }
  )

async def unhandled_exception_handler(
  request: Request,
  exc: Exception
) -> JSONResponse:
  logger.error(
    "Unhandled application exception on %s %s.",
    request.method,
    request.url.path,
    exc_info=(type(exc), exc, exc.__traceback__)
  )
  
  return JSONResponse(
    status_code=500,
    content={
      "success": False,
      "error": {
        "code": "INTERNAL_ERROR",
        "message": "Terjadi kesalahan internal pada server."
      }
    }
  )