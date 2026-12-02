from app.integrations.qdrant.client import get_qdrant_connection

def main():
  connection = get_qdrant_connection()
  
  client = connection.get_client()
  collection_name = connection.get_collection_name("testing")
  
  collection_info = client.get_collection(
    collection_name=collection_name
  )
  
  print(f"Collection: {collection_name}")
  print(f"Total points: {collection_info.points_count}")
  
  results = client.scroll(
    collection_name=collection_name,
    limit=10,
    with_payload=True,
    with_vectors=False,
  )
  
  points, _ = results
  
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