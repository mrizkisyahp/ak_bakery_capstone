import unittest

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app

class TestValidationExceptionHandler(unittest.TestCase):
  def setUp(self):
    settings = get_settings()
    self.client = TestClient(app)
    self.headers = {
      "X-API-Key": settings.ai_service_api_key.get_secret_value()
    }
    
  def test_empty_message(self):
    response = self.client.post(
      "api/v1/chat",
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


if __name__ == "__main__":
    unittest.main()