from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# mengarah ke folder ai-service/.env agar aman dijalankan dari direktori manapun
BASE_DIR = Path(__file__).resolve().parents[2]
ENV_FILE_PATH = BASE_DIR / ".env"


class Settings(BaseSettings):
  """Konfigurasi terpusat untuk AI Service Adiskirani Bakery."""

  model_config = SettingsConfigDict(
    env_file=ENV_FILE_PATH,
    env_file_encoding="utf-8",
    case_sensitive=False,
    extra="ignore"
  )

  # application
  app_name: str = "Adiskirani Bakery AI Service"
  app_env: Literal["development", "staging", "production"] = "development"
  app_debug: bool = True

  # API security (autentikasi request dari Express.js ke FastAPI)
  ai_service_api_key: SecretStr = SecretStr("")

  # gonka broker (dipakai untuk embedding dan fallback LLM)
  gonka_api_key: SecretStr = SecretStr("")
  gonka_base_url: str = "https://proxy.gonkabroker.com/v1"
  gonka_timeout_seconds: float = Field(default=30.0, gt=0)
  gonka_max_retries: int = Field(default=2, ge=0, le=5)

  # embedding model
  embedding_provider: str = "gonka"
  embedding_model: str = "BAAI/bge-m3"
  embedding_dimension: int = Field(default=1024, gt=0)

  # llm (terpisah dari embedding agar provider mudah diganti)
  llm_provider: str = "gonka"
  llm_api_key: SecretStr = SecretStr("")
  llm_base_url: str = ""
  llm_model: str = ""
  llm_timeout_seconds: float = Field(default=30.0, gt=0)
  llm_max_retries: int = Field(default=2, ge=0, le=5)
  llm_reasoning_effort: str = ""

  # Qdrant vector database
  qdrant_url: str = ""
  qdrant_api_key: SecretStr = SecretStr("")
  qdrant_collection_name: str = "adiskirani_faq"
  qdrant_testing_collection_name: str = "adiskirani_faq_testing"

  def get_llm_api_key(self) -> str:
    """Mengambil API key LLM, fallback ke Gonka jika belum diisi terpisah."""
    return (
      self.llm_api_key.get_secret_value().strip()
      or self.gonka_api_key.get_secret_value().strip()
    )

  def get_llm_base_url(self) -> str:
    """Mengambil base URL LLM, fallback ke Gonka jika belum diisi terpisah."""
    return self.llm_base_url.strip() or self.gonka_base_url.strip()


@lru_cache
def get_settings() -> Settings:
  """Mengembalikan instance Settings yang di-cache."""
  return Settings()