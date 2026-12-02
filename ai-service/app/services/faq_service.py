from qdrant_client.models import PointStruct, PointIdsList

from app.integrations.qdrant.client import get_qdrant_connection
from app.rag.embeddings.embedding_service import EmbeddingService
from app.schemas.faq import FAQSyncRequest

class FAQService:
  
  def __init__(
    self,
    embedding_service: EmbeddingService | None = None
  ):
    self.embedding_service = (
      embedding_service
      if embedding_service is not None
      else EmbeddingService()
    )
    
    self.qdrant_connection = get_qdrant_connection()
    self.client = self.qdrant_connection.get_client()
    self.collection_name = self.qdrant_connection.get_collection_name("production")
    
  def sync_faq(self, faq: FAQSyncRequest) -> None:
    vector = self.embedding_service.embed(faq.question)
    
    point = PointStruct(
      id=faq.faq_id,
      vector=vector,
      payload={
        "faq_id":faq.faq_id,
        "question":faq.question,
        "answer":faq.answer,
        "is_active":faq.is_active,
      }
    )
    
    self.client.upsert(
      collection_name=self.collection_name,
      points=[point],
      wait=True
    )
  
  def delete_faq(self, faq_id: int) -> None:
    if faq_id <= 0:
      raise ValueError("FAQ ID must be greater than zero")

    self.client.delete(
      collection_name=self.collection_name,
      points_selector=PointIdsList(
        points=[faq_id]
      ),
      wait=True
    )