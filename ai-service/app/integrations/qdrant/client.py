from functools import lru_cache
from typing import Literal

from qdrant_client import QdrantClient

from app.core.config import get_settings

CollectionType = Literal["production", "testing"]

class QdrantConnection:
  
  def __init__(self):
    settings = get_settings()
    
    self.client = QdrantClient(
      url=settings.qdrant_url,
      api_key=settings.qdrant_api_key.get_secret_value(),
    )
    
    self.production_collection_name = settings.qdrant_collection_name
    self.testing_collection_name = settings.qdrant_testing_collection_name
  
  def get_client(self) -> QdrantClient:
    return self.client
  
  def get_collection_name(
    self,
    collection_type: CollectionType = "production",
  ) -> str:
    if collection_type == "testing":
      return self.testing_collection_name
    
    return self.production_collection_name

  def close(self) -> None:
    self.client.close()
  

@lru_cache
def get_qdrant_connection() -> QdrantConnection:
  return QdrantConnection()