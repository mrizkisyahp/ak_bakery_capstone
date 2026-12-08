import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.security import verify_api_key


class TestApiKeySecurity(unittest.TestCase):

  def setUp(self):
    self.app = FastAPI()

    @self.app.get("/protected", dependencies=[Depends(verify_api_key)])
    def protected_route():
      return {"status": "ok"}

    self.client = TestClient(self.app)

  def test_valid_api_key_returns_200(self):
    with patch(
      "app.core.security.get_settings",
      return_value=SimpleNamespace(ai_service_api_key=SecretStr("secret-123")),
    ):
      response = self.client.get(
        "/protected",
        headers={"X-API-Key": "secret-123"},
      )

    self.assertEqual(response.status_code, 200)
    self.assertEqual(response.json(), {"status": "ok"})

  def test_missing_api_key_returns_401(self):
    with patch(
      "app.core.security.get_settings",
      return_value=SimpleNamespace(ai_service_api_key=SecretStr("secret-123")),
    ):
      response = self.client.get("/protected")

    self.assertEqual(response.status_code, 401)

  def test_invalid_api_key_returns_401(self):
    with patch(
      "app.core.security.get_settings",
      return_value=SimpleNamespace(ai_service_api_key=SecretStr("secret-123")),
    ):
      response = self.client.get(
        "/protected",
        headers={"X-API-Key": "wrong-key"},
      )

    self.assertEqual(response.status_code, 401)

  def test_unconfigured_server_api_key_returns_500(self):
    with patch(
      "app.core.security.get_settings",
      return_value=SimpleNamespace(ai_service_api_key=SecretStr("")),
    ):
      response = self.client.get(
        "/protected",
        headers={"X-API-Key": "secret-123"},
      )

    self.assertEqual(response.status_code, 500)


if __name__ == "__main__":
  unittest.main()