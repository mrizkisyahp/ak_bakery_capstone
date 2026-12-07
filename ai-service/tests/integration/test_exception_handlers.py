import json
import unittest

from unittest.mock import patch
from fastapi import Request
from fastapi.testclient import TestClient
from starlette.exceptions import HTTPException

from app.core.config import get_settings
from app.main import app
from app.api.exception_handlers import (
  http_exception_handler,
  app_error_handler,
  unhandled_exception_handler
)

from app.core.exceptions import (
  AppError,
  InvalidInputError,
  ResourceNotFoundError,
  ExternalServiceError,
  ExternalServiceUnavailableError,
  ExternalServiceTimeoutError,
  InvalidExternalResponseError
)

class TestValidationExceptionHandler(unittest.TestCase):
  def setUp(self):
    settings = get_settings()
    self.client = TestClient(app)
    self.headers = {
      "X-API-Key": settings.ai_service_api_key.get_secret_value()
    }


  def test_empty_message(self):
    response = self.client.post(
      "/api/v1/chat",
      json={"message": ""},
      headers=self.headers
    )
    
    self.assertEqual(response.status_code, 422)
    
    body = response.json()
    
    self.assertEqual(body["success"], False)
    self.assertEqual(
      body["error"]["code"],
      "VALIDATION_ERROR"
    )
    self.assertEqual(
      body["error"]["message"],
      "Data request tidak valid."
    )
    self.assertIn("details", body["error"])
  
  def test_missing_message(self):
    response = self.client.post(
        "/api/v1/chat",
        json={},
        headers=self.headers
        
    )

    self.assertEqual(response.status_code, 422)

    body = response.json()

    self.assertEqual(body["success"], False)
    self.assertEqual(
        body["error"]["code"],
        "VALIDATION_ERROR"
    )

  def test_message_exceeds_max_length(self):
    response = self.client.post(
        "/api/v1/chat",
        json={"message": "a" * 2001},
        headers=self.headers
    )

    self.assertEqual(response.status_code, 422)

    body = response.json()

    self.assertEqual(body["success"], False)
    self.assertEqual(
        body["error"]["code"],
        "VALIDATION_ERROR"
    )

class TestHTTPExceptionHandler(unittest.IsolatedAsyncioTestCase):

  def setUp(self):
    self.request = Request({
      "type": "http",
      "http_version": "1.1",
      "method": "GET",
      "scheme": "https",
      "path": "/test",
      "query_string": b"",
      "headers": [],
      "server": ("testserver", 80),
      "client": ("testclient", 12345)
    })

  async def test_http_exception_known_status_code(self):
    exc = HTTPException(
      status_code=401,
      detail="API key tidak valid."
    )

    response = await http_exception_handler(self.request, exc)

    self.assertEqual(response.status_code, 401)

    body = json.loads(response.body)
    self.assertEqual(body["success"], False)
    self.assertEqual(body["error"]["code"], "UNAUTHORIZED")
    self.assertEqual(body["error"]["message"], "API key tidak valid.")

  async def test_http_exception_unknown_status_code(self):
    exc = HTTPException(
      status_code=418,
      detail="I'm a teapot."
    )

    response = await http_exception_handler(self.request, exc)

    self.assertEqual(response.status_code, 418)

    body = json.loads(response.body)
    self.assertEqual(body["error"]["code"], "HTTP_ERROR")
    self.assertEqual(body["error"]["message"], "I'm a teapot.")

  async def test_http_exception_non_string_detail(self):
    exc = HTTPException(
      status_code=400,
      detail={"reason": "invalid"}
    )

    response = await http_exception_handler(self.request, exc)

    self.assertEqual(response.status_code, 400)

    body = json.loads(response.body)

    self.assertEqual(body["error"]["code"], "BAD_REQUEST")
    self.assertEqual(
      body["error"]["message"],
      "Terjadi kesalahan pada HTTP request."
    )

  async def test_http_exception_response_headers(self):
    exc = HTTPException(
      status_code=401,
      detail="API key tidak valid.",
      headers={"WWW-Authenticate": "Bearer"}
    )

    response = await http_exception_handler(self.request, exc)

    self.assertEqual(
      response.headers["www-authenticate"],
      "Bearer"
    )

class TestAppErrorHandler(unittest.IsolatedAsyncioTestCase):

  def setUp(self):
    self.request = Request({
      "type": "http",
      "http_version": "1.1",
      "method": "GET",
      "scheme": "http",
      "path": "/test",
      "query_string": b"",
      "headers": [],
      "server": ("testserver", 80),
      "client": ("testclient", 12345)
    })

  async def test_default_error_response(self):
    test_cases = [
      (
        AppError(),
        500,
        "INTERNAL_ERROR",
        "Terjadi kesalahan internal pada server."
      ),
      (
        InvalidInputError(),
        400,
        "INVALID_INPUT",
        "Input yang diberikan tidak valid."
      ),
      (
        ResourceNotFoundError(),
        404,
        "RESOURCE_NOT_FOUND",
        "Resource tidak ditemukan."
      ),
      (
        ExternalServiceError(),
        502,
        "EXTERNAL_SERVICE_ERROR",
        "Terjadi kesalahan pada layanan eksternal."
      ),
      (
        ExternalServiceUnavailableError(),
        503,
        "EXTERNAL_SERVICE_UNAVAILABLE",
        "Layanan eksternal sedang tidak tersedia."
      ),
      (
        ExternalServiceTimeoutError(),
        504,
        "EXTERNAL_SERVICE_TIMEOUT",
        "Layanan eksternal mengalami timeout."
      ),
      (
        InvalidExternalResponseError(),
        502,
        "INVALID_EXTERNAL_RESPONSE",
        "Layanan eksternal memberikan respons yang tidak valid."
      )
    ]

    for exc, expected_status, expected_code, expected_message in test_cases:
      with self.subTest(exception=type(exc).__name__):
        response = await app_error_handler(
          self.request,
          exc
        )

        self.assertEqual(
          response.status_code,
          expected_status
        )

        body = json.loads(response.body)

        self.assertFalse(body["success"])
        self.assertEqual(
          body["error"]["code"],
          expected_code
        )
        self.assertEqual(
          body["error"]["message"],
          expected_message
        )

  async def test_custom_error_message(self):
    exc = InvalidInputError(
      message="Format input tidak sesuai."
    )

    response = await app_error_handler(
      self.request,
      exc
    )

    self.assertEqual(response.status_code, 400)

    body = json.loads(response.body)

    self.assertFalse(body["success"])
    self.assertEqual(
      body["error"]["code"],
      "INVALID_INPUT"
    )
    self.assertEqual(
      body["error"]["message"],
      "Format input tidak sesuai."
    )

class TestUnhandledExceptionHandler(unittest.IsolatedAsyncioTestCase):

  def setUp(self):
    self.request = Request({
      "type": "http",
      "method": "POST",
      "path": "/api/v1/chat",
      "headers": [],
      "query_string": b"",
      "server": ("testserver", 80),
      "client": ("testclient", 12345),
      "scheme": "http"
    })

  async def test_internal_error_response(self):
    exc = ValueError("Sensitive internal information")

    response = await unhandled_exception_handler(
      self.request,
      exc
    )

    body = json.loads(response.body)

    self.assertEqual(response.status_code, 500)
    self.assertFalse(body["success"])
    self.assertEqual(
      body["error"]["code"],
      "INTERNAL_ERROR"
    )
    self.assertEqual(
      body["error"]["message"],
      "Terjadi kesalahan internal pada server."
    )
    self.assertNotIn(
      "Sensitive internal information",
      response.body.decode()
    )

  @patch("app.api.exception_handlers.logger.error")
  async def test_exception_is_logged(self, mock_logger):
    try:
      raise ValueError("Unexpected error")
    except ValueError as error:
      exc = error

      await unhandled_exception_handler(
        self.request,
        exc
      )

    mock_logger.assert_called_once()

    call_args = mock_logger.call_args

    self.assertEqual(
      call_args.args[1],
      "POST"
    )

    self.assertEqual(
      call_args.args[2],
      "/api/v1/chat"
    )

    exc_info = call_args.kwargs["exc_info"]

    self.assertIs(exc_info[0], ValueError)
    self.assertIs(exc_info[1], exc)
    self.assertIsNotNone(exc_info[2])

if __name__ == "__main__":
    unittest.main()