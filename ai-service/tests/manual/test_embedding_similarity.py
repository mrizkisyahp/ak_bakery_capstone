from app.rag.embeddings.embedding_service import EmbeddingService

def cosine_similarity(vector_a, vector_b):
  dot_product = sum(
    a * b for a, b in zip(vector_a, vector_b)
  )
  
  norm_a = sum(a * a for a in vector_a) ** 0.5
  norm_b = sum(b * b for b in vector_b) ** 0.5
  
  if norm_a == 0 or norm_b == 0:
    return 0.0
  
  return dot_product / (norm_a * norm_b)

def main():
  embedding_service = EmbeddingService()
  
  faq_question = (
    "Apakah Adiskirani Bakery menyediakan snack box?"
  )
  
  test_queries = [
    "Apakah Adiskirani menyediakan snack box?",
    "Saya ingin memesan snack box.",
    "Bisa pesan snack box untuk acara?",
    "Apakah tersedia makanan ringan untuk acara?",
    "Berapa harga snack box?",
    "Apakah Adiskirani menjual sepatu?",
    "Bagaimana cara memperbaiki laptop?"
  ]
  
  faq_vector = embedding_service.embed(faq_question)
  
  for query in test_queries:
    query_vector = embedding_service.embed(query)
    
    score = cosine_similarity(
      faq_vector,
      query_vector
    )
    
    print("\n" + "=" * 100)
    print(f"FAQ       : {faq_question}")     
    print(f"Query     : {query}")
    print(f"Similarity: {score:.6f}")
    
if __name__ == "__main__":
  main()