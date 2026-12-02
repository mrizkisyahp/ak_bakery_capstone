from qdrant_client.models import PayloadSchemaType

from app.integrations.qdrant.client import get_qdrant_connection

def main():
  connection = get_qdrant_connection()
  
  client = connection.get_client()
  collection_name = connection.get_collection_name("testing")
  
  client.create_payload_index(
    collection_name=collection_name,
    field_name="is_active",
    field_schema=PayloadSchemaType.BOOL,
    wait=True
  )
  
  print("Payload index berhasil dibuat.")
  print(f"Collection: {collection_name}")
  print("Field: is_active")
  print("Schema: BOOL")
  
if __name__ == "__main__":
  main()