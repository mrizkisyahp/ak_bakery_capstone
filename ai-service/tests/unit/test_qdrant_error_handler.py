import unittest
import httpx

from qdrant_client.http.exceptions import (
  ApiException,
  ResponseHandlingException,
  UnexpectedResponse
)

from app.core.exceptions import (
  ExternalServiceError,
  ExternalServiceUnavailableError,
  ExternalServiceTimeoutError,
  InvalidExternalResponseError
)

from app.integrations.qdrant.error_handler import raise_qdrant_error

class TestQdrantErrorHandler(unittest.TestCase):
  def test_timeout_error(self):
    error = httpx.TimeoutException("timeout")
    
    with self.assertRaises(ExternalServiceTimeoutError):
      raise_qdrant_error(error)
      
  def test_network_error(self):
    error = httpx.ConnectError("connection failed")
    
    with self.assertRaises(ExternalServiceUnavailableError):
      raise_qdrant_error(error)
      
  def test_qdrant_429_error(self):
    error = UnexpectedResponse(
      status_code=429,
      reason_phrase="Too Many Requests",
      content=b"rate limit",
      headers=httpx.Headers()
    )
    
    with self.assertRaises(ExternalServiceUnavailableError):
      raise_qdrant_error(error)
      
  def test_qdrant_500_error(self):
    error = UnexpectedResponse(
      status_code=500,
      reason_phrase="Internal Server Error",
      content=b"server error",
      headers=httpx.Headers(),
    )
    
    with self.assertRaises(ExternalServiceUnavailableError):
      raise_qdrant_error(error)
      
  def test_qdrant_400_error(self):
    error = UnexpectedResponse(
      status_code=400,
      reason_phrase="Bad Request",
      content=b"bad request",
      headers=httpx.Headers()
    )
    
    with self.assertRaises(ExternalServiceError):
      raise_qdrant_error(error)
      
  def test_response_handling_timeout(self):
    source = httpx.TimeoutException("timeout")
    error = ResponseHandlingException(source)
    
    with self.assertRaises(ExternalServiceTimeoutError):
      raise_qdrant_error(error)
      
  def test_response_handling_network_error(self):
    source = httpx.ConnectError("connection failed")
    error = ResponseHandlingException(source)
    
    with self.assertRaises(ExternalServiceUnavailableError):
      raise_qdrant_error(error)
      
  def test_response_handling_unknown_error(self):
    source = ValueError("invalid response")
    error = ResponseHandlingException(source)
    
    with self.assertRaises(InvalidExternalResponseError):
      raise_qdrant_error(error)
      
  def test_generic_api_exception(self):
    error = ApiException()
    
    with self.assertRaises(ExternalServiceError):
      raise_qdrant_error(error)
      
  def test_unknown_exception_is_reraised(self):
    error = ValueError("unexpected error")
    
    with self.assertRaises(ValueError):
      raise_qdrant_error(error)
      
if __name__ == "__main__":
  unittest.main()