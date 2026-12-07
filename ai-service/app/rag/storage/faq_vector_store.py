from qdrant_client.models import PointStruct, PointIdsList
from uuid import UUID

from app.integrations.qdrant.client import (
  CollectionType,
  get_qdrant_connection
)

from app.integrations.qdrant.error_handler import raise_qdrant_error

class FAQVectorStore:
  
  def __init__(
    self,
    qdrant_connection=None,
    collection_type: CollectionType = "production"
  ):
    self.qdrant_connection = (
      qdrant_connection or get_qdrant_connection()
    )
    
    self.client = self.qdrant_connection.get_client()
    self.collection_name = (
      self.qdrant_connection.get_collection_name(collection_type)
    )    
  
  def upsert_faq(
    self,
    faq_id: UUID,
    question: str,
    answer: str,
    embedding: list[float],
    is_active:bool = True
  ) -> None:
    if not question or not question.strip():
      raise ValueError("FAQ question cannot be empty")
    
    if not answer or not answer.strip():
      raise ValueError("FAQ answer cannot be empty")
    
    if not embedding:
      raise ValueError("Embedding cannot be empty")
    
    point = PointStruct(
      id=faq_id,
      vector=embedding,
      payload={
        "faq_id": str(faq_id),
        "question": question,
        "answer": answer,
        "is_active": is_active
      }
    )
    
    try:
      self.client.upsert(
        collection_name=self.collection_name,
        points=[point],
        wait=True
      )
    except Exception as error:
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
    except Exception as error:
      raise_qdrant_error(error)
    