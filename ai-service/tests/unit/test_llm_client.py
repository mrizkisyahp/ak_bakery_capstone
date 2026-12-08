import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import httpx
from openai import (
  APIConnectionError,
  APIStatusError,
  APITimeoutError,
  AuthenticationError,
  RateLimitError,
)

from app.core.exceptions import (
  ExternalServiceError,
  ExternalServiceTimeoutError,
  ExternalServiceUnavailableError,
)
from app.integrations.gonka.llm_client import GonkaLLMClient


def create_fake_settings(reasoning_effort: str = "") -> SimpleNamespace:
  return SimpleNamespace(
    llm_provider="deepseek",
    llm_model="deepseek-chat",
    llm_timeout_seconds=30.0,
    llm_max_retries=2,
    llm_reasoning_effort=reasoning_effort,
    get_llm_api_key=lambda: "test-api-key",
    get_llm_base_url=lambda: "https://api.deepseek.com/v1",
  )


class TestGonkaLLMClient(unittest.TestCase):

  def setUp(self):
    self.mock_openai_client = Mock()
    self.request = httpx.Request("POST", "https://api.deepseek.com/v1/chat/completions")

    self.settings_patcher = patch(
      "app.integrations.gonka.llm_client.get_settings",
      return_value=create_fake_settings(),
    )
    self.settings_patcher.start()
    self.addCleanup(self.settings_patcher.stop)

    self.llm_client = GonkaLLMClient(client=self.mock_openai_client)

  def test_create_chat_completion_omits_empty_reasoning_effort(self):
    expected_response = SimpleNamespace(id="chat-1")
    self.mock_openai_client.chat.completions.create.return_value = expected_response

    messages = [{"role": "user", "content": "Halo"}]
    result = self.llm_client.create_chat_completion(messages=messages, max_tokens=512)

    self.assertIs(result, expected_response)
    self.mock_openai_client.chat.completions.create.assert_called_once_with(
      model="deepseek-chat",
      messages=messages,
      max_tokens=512,
    )

  def test_create_chat_completion_includes_reasoning_effort_when_provided(self):
    messages = [{"role": "user", "content": "Halo"}]
    self.llm_client.create_chat_completion(
      messages=messages,
      max_tokens=512,
      reasoning_effort="none",
    )

    self.mock_openai_client.chat.completions.create.assert_called_once_with(
      model="deepseek-chat",
      messages=messages,
      max_tokens=512,
      reasoning_effort="none",
    )

  def test_empty_messages_raises_value_error(self):
    with self.assertRaises(ValueError):
      self.llm_client.create_chat_completion(messages=[])

    self.mock_openai_client.chat.completions.create.assert_not_called()

  def test_timeout_error_maps_to_external_service_timeout(self):
    self.mock_openai_client.chat.completions.create.side_effect = APITimeoutError(
      request=self.request
    )

    with self.assertRaises(ExternalServiceTimeoutError):
      self.llm_client.create_chat_completion(
        messages=[{"role": "user", "content": "Halo"}]
      )

  def test_rate_limit_error_maps_to_external_service_unavailable(self):
    response = httpx.Response(429, request=self.request)
    self.mock_openai_client.chat.completions.create.side_effect = RateLimitError(
      "rate limit",
      response=response,
      body=None,
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.llm_client.create_chat_completion(
        messages=[{"role": "user", "content": "Halo"}]
      )

  def test_authentication_error_maps_to_external_service_error(self):
    response = httpx.Response(401, request=self.request)
    self.mock_openai_client.chat.completions.create.side_effect = AuthenticationError(
      "invalid key",
      response=response,
      body=None,
    )

    with self.assertRaises(ExternalServiceError):
      self.llm_client.create_chat_completion(
        messages=[{"role": "user", "content": "Halo"}]
      )

  def test_connection_error_maps_to_external_service_unavailable(self):
    self.mock_openai_client.chat.completions.create.side_effect = APIConnectionError(
      request=self.request
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.llm_client.create_chat_completion(
        messages=[{"role": "user", "content": "Halo"}]
      )

  def test_api_status_500_maps_to_external_service_unavailable(self):
    response = httpx.Response(500, request=self.request)
    self.mock_openai_client.chat.completions.create.side_effect = APIStatusError(
      "server error",
      response=response,
      body=None,
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.llm_client.create_chat_completion(
        messages=[{"role": "user", "content": "Halo"}]
      )

  def test_api_status_400_maps_to_external_service_error(self):
    response = httpx.Response(400, request=self.request)
    self.mock_openai_client.chat.completions.create.side_effect = APIStatusError(
      "bad request",
      response=response,
      body=None,
    )

    with self.assertRaises(ExternalServiceError):
      self.llm_client.create_chat_completion(
        messages=[{"role": "user", "content": "Halo"}]
      )


if __name__ == "__main__":
  unittest.main()