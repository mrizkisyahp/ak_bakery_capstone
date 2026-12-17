from uuid import UUID

from app.rag.embeddings.embedding_service import EmbeddingService
from app.rag.storage.faq_vector_store import FAQVectorStore
from app.rag.retrieval.retriever import FAQRetriever
from app.schemas.faq import FAQSyncRequest

class FAQService:
  
  def __init__(
    self,
    embedding_service: EmbeddingService | None = None,
    vector_store: FAQVectorStore | None = None
  ):
    self.embedding_service = (
      embedding_service
      if embedding_service is not None
      else EmbeddingService()
    )
    
    self.vector_store = (
      vector_store
      if vector_store is not None
      else FAQVectorStore()
    )
    
  def sync_faq(self, faq: FAQSyncRequest) -> None:
    normalized_question = FAQRetriever._normalize_query(faq.question)
    vector = self.embedding_service.embed(normalized_question)

    self.vector_store.upsert_faq(
      faq_id=faq.faq_id,
      question=faq.question,
      answer=faq.answer,
      embedding=vector,
      is_active=faq.is_active
    )

  def delete_faq(self, faq_id: UUID) -> None:
    self.vector_store.delete_faq(faq_id)