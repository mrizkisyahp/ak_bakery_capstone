from typing import Any

from openai import OpenAI
from openai.types.chat import ChatCompletion

from app.core.config import get_settings

class GonkaLLMClient:
  
  def __init__(self, client: OpenAI | None = None):
    settings = get_settings()
    
    if not settings.gonka_api_key.get_secret_value():
      raise ValueError("Gonka API key belum dikonfigurasi")
    
    if not settings.llm_model:
      raise ValueError("LLM model belum dikonfigurasi")
    
    self.model = settings.llm_model
    
    self.client = client or OpenAI(
      api_key=settings.gonka_api_key.get_secret_value(),
      base_url=settings.gonka_base_url,
      timeout=settings.gonka_timeout_seconds,
      max_retries=settings.gonka_max_retries
    )
    
  def create_chat_completion(
    self,
    messages: list[dict[str, str]],
    max_tokens: int = 1024,
    reasoning_effort: str | None = "none"
  ) -> ChatCompletion:
    
    if not messages:
      raise ValueError("Message cannot be empty")
    
    request_kwargs: dict[str, Any] = {
      "model": self.model,
      "messages": messages,
      "max_tokens": max_tokens,
    }
    
    if reasoning_effort is not None:
      request_kwargs["reasoning_effort"] = reasoning_effort
      
    return self.client.chat.completions.create(**request_kwargs)
