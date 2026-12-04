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
      base_url=settings.gonka_base_url
    )
    
  def create_chat_completion(
    self,
    messages: list[dict[str, str]],
    max_tokens: int = 1024
  ) -> ChatCompletion:
    
    if not messages:
      raise ValueError("Message cannot be empty")
    
    return self.client.chat.completions.create(
      model=self.model,
      messages=messages,
      max_tokens=max_tokens
    )
