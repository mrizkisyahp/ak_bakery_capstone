from openai import (
  OpenAI,
  APIConnectionError,
  APIStatusError,
  APITimeoutError,
  AuthenticationError,
  RateLimitError
)

from app.core.config import get_settings

from app.core.exceptions import (
  InvalidInputError,
  InvalidExternalResponseError,
  ExternalServiceError,
  ExternalServiceUnavailableError,
  ExternalServiceTimeoutError
)

class GonkaEmbeddingClient:
  
  def __init__(self):
    settings = get_settings()
    
    self.client = OpenAI(
      api_key=settings.gonka_api_key.get_secret_value(),
      base_url=settings.gonka_base_url,
      timeout=settings.gonka_timeout_seconds,
      max_retries=0
    )
    
    self.model = settings.embedding_model

  def create_embedding(self, text: str) -> list[float]:
    if not text or not text.strip():
      raise InvalidInputError("Text cannot be empty")
    
    try:
      response = self.client.embeddings.create(
        model=self.model,
        input=text
      )

    except APITimeoutError as error:
      raise ExternalServiceTimeoutError(
        "Gonka embedding request timed out."
      ) from error

    except RateLimitError as error:
      raise ExternalServiceUnavailableError(
        "Gonka embedding rate limit exceeded."
      ) from error

    except AuthenticationError as error:
      raise ExternalServiceError(
        "Gonka embedding authentication failed."
      ) from error

    except APIConnectionError as error:
      raise ExternalServiceUnavailableError(
        "Cannot connect to Gonka embedding service."
      ) from error

    except APIStatusError as error:
      if error.status_code >= 500:
        raise ExternalServiceUnavailableError(
          "Gonka embedding service is unavailable."
        ) from error

      raise ExternalServiceError(
        "Gonka embedding request failed."
      ) from error

    if not response.data:
      raise InvalidExternalResponseError(
        "Gonka returned an empty embedding response."
      )

    vector = response.data[0].embedding

    if not vector:
      raise InvalidExternalResponseError(
        "Gonka returned an empty embedding vector."
      )
    
    return vector