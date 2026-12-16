import re
from typing import Literal

from qdrant_client.models import FieldCondition, Filter, MatchValue

from app.integrations.qdrant.client import get_qdrant_connection
from app.rag.embeddings.embedding_service import EmbeddingService

CollectionType = Literal["production", "testing"]

class FAQRetriever:
  
  TOP_K = 5
  SCORE_THRESHOLD = 0.70
  BRAND_ALIAS_PATTERNS = (
    (re.compile(r"\badis\s+kirani\b", flags=re.IGNORECASE), "Adiskirani"),
    (re.compile(r"\bak\s+bakery\b", flags=re.IGNORECASE), "Adiskirani Bakery"),
    (re.compile(r"\bak\s+kitchen\b", flags=re.IGNORECASE), "Adiskirani Kitchen"),
  )
  
  def __init__(
    self,
    embedding_service: EmbeddingService | None = None,
    qdrant_connection=None,
    collection_type: CollectionType = "production"
  ):
    self.embedding_service = (
      embedding_service or EmbeddingService()
    )
    
    self.qdrant_connection = (
      qdrant_connection or get_qdrant_connection()
    )
    
    self.client = self.qdrant_connection.get_client()
    
    self.collection_name = (
      self.qdrant_connection.get_collection_name(collection_type)
    )
    
    print(f"Qdrant collection: {self.collection_name}")
    
  def retrieve(
    self, 
    query: str,
    apply_threshold: bool = True
  ) -> list[dict]:
    if not query or not query.strip():
      raise ValueError("Query cannot be empty")
    
    # normalize brand aliases before generating query embedding
    normalized_query = self._normalize_query(query)

    # convert user question into an embedding vector
    query_vector = self.embedding_service.embed(normalized_query)
    
    # search only active FAQ records
    search_result = self.client.query_points(
      collection_name=self.collection_name,
      query=query_vector,
      query_filter=Filter(
        must=[
          FieldCondition(
            key="is_active",
            match=MatchValue(value=True),
          )
        ]
      ),
      limit=self.TOP_K,
      with_payload=True,
    )
    
    # keep only sufficiently relevant results
    relevant_results = []
    
    for point in search_result.points:
      if(
        apply_threshold
        and point.score < self.SCORE_THRESHOLD
      ):
        continue
      
      payload = point.payload or {}
      
      question = payload.get("question")
      answer = payload.get("answer")
      faq_id = payload.get("faq_id")
      
      if not question or not answer:
        continue
      
      relevant_results.append(
        {
          "faq_id": faq_id,
          "question": question,
          "answer": answer,
          "score": point.score,
        }
      )
      
    return relevant_results

  @classmethod
  def _normalize_query(cls, query: str) -> str:
    normalized = query.strip()
    for pattern, replacement in cls.BRAND_ALIAS_PATTERNS:
      normalized = pattern.sub(replacement, normalized)
    return normalized