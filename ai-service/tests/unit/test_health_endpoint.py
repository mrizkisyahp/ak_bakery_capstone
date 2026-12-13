import unittest
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.endpoints.health import router


class TestHealthEndpoint(unittest.TestCase):

  def setUp(self):
    self.app = FastAPI()
    self.app.include_router(router)
    self.client = TestClient(self.app)

  def test_health_returns_200_when_services_ready(self):
    self.app.state.chat_service = Mock()
    self.app.state.forecast_service = Mock()

    response = self.client.get("/health")

    self.assertEqual(response.status_code, 200)
    self.assertEqual(response.json(), {"status": "ok"})

  def test_health_returns_503_when_services_missing(self):
    response = self.client.get("/health")

    self.assertEqual(response.status_code, 503)
    self.assertEqual(response.json(), {"status": "unavailable"})


if __name__ == "__main__":
  unittest.main()