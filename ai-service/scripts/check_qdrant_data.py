from app.integrations.qdrant.client import (
  get_qdrant_connection
)

def main():
  qdrant = get_qdrant_connection()
  client = qdrant.get_client()
  
  collection_name = qdrant.collection_name
  
  result = client.count(
    collection_name=collection_name,
    exact=True
  )
  
  print(f"Collection: {collection_name}")
  print(f"Total points: {result.count}")
  
  points, _ = client.scroll(
    collection_name=collection_name,
    limit=3,
    with_payload=True,
    with_vectors=False
  )
  
  print("\nContoh data FAQ:")
  for point in points:
    print({
      "id": point.id,
      "question": point.payload.get("question"),
      "answer": point.payload.get("answer"),
      "is_active": point.payload.get("is_active"),
    })
    
if __name__ == "__main__":
  main()