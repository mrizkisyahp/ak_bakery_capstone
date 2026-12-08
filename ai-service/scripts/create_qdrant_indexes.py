from qdrant_client.models import PayloadSchemaType

from app.integrations.qdrant.client import (
  get_qdrant_connection
)

def main():
  qdrant = get_qdrant_connection()
  client = qdrant.get_client()
  
  client.create_payload_index(
    collection_name=qdrant.collection_name,
    field_name="is_active",
    field_schema=PayloadSchemaType.BOOL,
    wait=True
  )
  
  print(
    "Payload index 'is_active' berhasil dibuat."
  )
  
if __name__ == "__main__":
  main()