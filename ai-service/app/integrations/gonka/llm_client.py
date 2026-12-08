import logging
from typing import Any

from openai import (
  OpenAI,
  APIConnectionError,
  APIStatusError,
  APITimeoutError,
  AuthenticationError,
  RateLimitError,
)
from openai.types.chat import ChatCompletion

from app.core.config import get_settings
from app.core.exceptions import (
  ExternalServiceError,
  ExternalServiceTimeoutError,
  ExternalServiceUnavailableError,
)

logger = logging.getLogger(__name__)


class GonkaLLMClient:

  def __init__(self, client: OpenAI | None = None):
    settings = get_settings()

    api_key = settings.get_llm_api_key()
    base_url = settings.get_llm_base_url()

    if not api_key:
      raise ValueError("LLM API key belum dikonfigurasi")

    if not settings.llm_model:
      raise ValueError("LLM model belum dikonfigurasi")

    self.provider = settings.llm_provider
    self.model = settings.llm_model
    self.default_reasoning_effort = settings.llm_reasoning_effort.strip()

    self.client = client or OpenAI(
      api_key=api_key,
      base_url=base_url,
      timeout=settings.llm_timeout_seconds,
      max_retries=settings.llm_max_retries,
    )

  def create_chat_completion(
    self,
    messages: list[dict[str, str]],
    max_tokens: int = 1024,
    reasoning_effort: str | None = None,
  ) -> ChatCompletion:

    if not messages:
      raise ValueError("Message cannot be empty")

    request_kwargs: dict[str, Any] = {
      "model": self.model,
      "messages": messages,
      "max_tokens": max_tokens,
    }

    effective_reasoning_effort = (
      reasoning_effort.strip()
      if reasoning_effort is not None
      else self.default_reasoning_effort
    )
    if effective_reasoning_effort:
      request_kwargs["reasoning_effort"] = effective_reasoning_effort

    try:
      return self.client.chat.completions.create(**request_kwargs)

    except APITimeoutError as error:
      logger.warning("LLM request timeout (%s): %s", self.provider, error)
      raise ExternalServiceTimeoutError(
        "LLM request timed out."
      ) from error

    except RateLimitError as error:
      logger.warning("LLM rate limit (%s): %s", self.provider, error)
      raise ExternalServiceUnavailableError(
        "LLM rate limit exceeded."
      ) from error

    except AuthenticationError as error:
      logger.error("LLM authentication failed (%s): %s", self.provider, error)
      raise ExternalServiceError(
        "LLM authentication failed."
      ) from error

    except APIConnectionError as error:
      logger.warning("LLM connection error (%s): %s", self.provider, error)
      raise ExternalServiceUnavailableError(
        "Cannot connect to LLM service."
      ) from error

    except APIStatusError as error:
      logger.warning(
        "LLM API status error (%s, status=%s): %s",
        self.provider,
        error.status_code,
        error,
      )
      if error.status_code >= 500:
        raise ExternalServiceUnavailableError(
          "LLM service is unavailable."
        ) from error

      raise ExternalServiceError(
        "LLM request failed."
      ) from error