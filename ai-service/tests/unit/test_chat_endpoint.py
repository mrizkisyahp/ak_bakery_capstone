import unittest
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.endpoints.chat import router
from app.schemas.chat import ChatResponse

class TestChatEndpoint(unittest.TestCase):
  
  def setUp(self):
    self.app = FastAPI()
    self.app.include_router(router)
    
    self.chat_service = Mock()
    self.app.state.chat_service = self.chat_service
    
    self.client = TestClient(
      self.app,
      raise_server_exceptions=False
    )
    
  def test_chat_success(self):
    self.chat_service.process_message.return_value = (
      ChatResponse(answer="Halo! Ada yang bisa kami bantu?")
    )
    
    response = self.client.post(
      "/chat",
      json={"message": "Halo"},
    )
    
    self.assertEqual(response.status_code, 200)
    self.assertEqual(
      response.json(),
      {"answer": "Halo! Ada yang bisa kami bantu?"},
    )
    
    self.chat_service.process_message.assert_called_once_with(
      message="Halo"
    )
    
  def test_chat_empty_message_returns_422(self):
    response = self.client.post(
      "/chat",
      json={"message": ""}
    )
    
    self.assertEqual(response.status_code, 422)
    self.chat_service.process_message.assert_not_called()
  
  def test_chat_whitespace_message_returns_422(self):
    response = self.client.post(
      "/chat",
      json={"message": "  "},
    )
    
    self.assertEqual(response.status_code, 422)
    self.chat_service.process_message.assert_not_called()
    
  def test_chat_message_exceeds_max_length_returns_422(self):
    response = self.client.post(
      "/chat",
      json={"message": "a" * 2001},
    )
    
    self.assertEqual(response.status_code, 422)
    self.chat_service.process_message.assert_not_called()
    
  def test_chat_internal_error_returns_500(self):
    self.chat_service.process_message.side_effect = RuntimeError(
      "internal service error"
    )
    
    response = self.client.post(
      "/chat",
      json={"message": "Halo"}
    )
    
    self.assertEqual(response.status_code, 500)
    
    self.chat_service.process_message.assert_called_once_with(
      message="Halo"
    )
    
if __name__ == "__main__":
  unittest.main()