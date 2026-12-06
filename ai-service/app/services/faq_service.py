from qdrant_client.models import PointStruct, PointIdsList
from qdrant_client.http.exceptions import ApiException
from uuid import UUID

from app.integrations.qdrant.client import get_qdrant_connection
from app.rag.embeddings.embedding_service import EmbeddingService
from app.schemas.faq import FAQSyncRequest
from app.integrations.qdrant.error_handler import raise_qdrant_error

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
    try:
      vector = self.embedding_service.embed(faq.question)

      point = PointStruct(
        id=str(faq.faq_id),
        vector=vector,
        payload={
          "faq_id":str(faq.faq_id),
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

    except ApiException as error:
      raise_qdrant_error(error)
  
  def delete_faq(self, faq_id: UUID) -> None:
    try:
      self.client.delete(
        collection_name=self.collection_name,
        points_selector=PointIdsList(
          points=[str(faq_id)]
        ),
        wait=True
      )

    except ApiException as error:
      raise_qdrant_error(error)