from pprint import pprint

from qdrant_client.models import FieldCondition, Filter, MatchValue

from app.integrations.qdrant.client import get_qdrant_connection
from app.rag.embeddings.embedding_service import EmbeddingService

def main():
  connection = get_qdrant_connection()
  client = connection.get_client()
  
  embedding_service = EmbeddingService()
  
  queries = [
    "Apakah Adiskirani menyediakan snack box?",
    "Saya ingin memesan snack box.",
    "Apakah tersedia layanan makanan ringan untuk acara?",
  ]
  
  for query in queries:
    print("\n" + "=" * 60)
    print(f"Pertanyaan: {query}")
    
    query_vector = embedding_service.embed(query)
    
    search_result = client.query_points(
      collection_name=connection.collection_name,
      query=query_vector,
      query_filter=Filter(
        must=[
          FieldCondition(
            key="is_active",
            match=MatchValue(value=True)
          )
        ]
      ),
      limit=5,
      with_payload=True
    )
    
    print("\nJumlah hasil dari Qdrant:")
    print(len(search_result.points))
    
    print("\nHasil mentah Qdrant:")
    for point in search_result.points:
      pprint({
        "id": point.id,
        "score": point.score,
        "payload": point.payload
      })
      
if __name__ == "__main__":
  main()