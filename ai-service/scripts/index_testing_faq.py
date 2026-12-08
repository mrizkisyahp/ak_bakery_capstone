import json
from pathlib import Path

from qdrant_client.models import PointStruct

from app.core.config import get_settings
from app.integrations.qdrant.client import get_qdrant_connection
from app.rag.embeddings.embedding_service import EmbeddingService

BASE_DIR = Path(__file__).resolve().parents[1]
FAQ_DATA_PATH = BASE_DIR / "data" / "testing_faq.json"

def load_faq_data() -> list[dict]:
  # membaca dataset FAQ pengujian dari JSON
  with FAQ_DATA_PATH.open("r", encoding="utf-8") as file:
    faq_data = json.load(file)
    
  if not isinstance(faq_data, list) or not faq_data:
    raise ValueError("Dataset FAQ harus berupa list dan tidak boleh kosong.")
  
  faq_ids = set()
  
  for faq in faq_data:
    required_fields = {"faq_id", "question", "answer", "is_active"}
    
    if not isinstance(faq, dict) or not required_fields.issubset(faq):
      raise ValueError(f"Format FAQ tidak valid: {faq}")
    
    faq_id = faq["faq_id"]
    
    if isinstance(faq_id, bool) or not isinstance(faq_id, int) or faq_id <= 0:
      raise ValueError(f"faq_id tidak valid: {faq_id}")
    
    if faq_id in faq_ids:
      raise ValueError(f"FAQ ID duplikat: {faq_id}")
    
    if not isinstance(faq["question"], str) or not faq["question"].strip():
      raise ValueError(f"Question tidak valid untuk FAQ ID {faq_id}")
    
    if not isinstance(faq["answer"], str) or not faq["answer"].strip():
      raise ValueError(f"Answer tidak valid untuk FAQ ID {faq_id}.")
    
    if not isinstance(faq["is_active"], bool):
      raise ValueError(f"is_active harus boolean untuk FAQ ID {faq_id}.")
    
    faq_ids.add(faq_id)
  
  return faq_data

def main():
  settings = get_settings()
  connection = get_qdrant_connection()
  
  client = connection.get_client()
  collection_name = connection.get_collection_name("testing")
  
  if not client.collection_exists(collection_name=collection_name):
    raise RuntimeError(
      f"Collection '{collection_name}' belum tersedia."
      "Jalankan create_testing_collection terlebih dahulu."
    )
    
  faq_data = load_faq_data()
  embedding_service = EmbeddingService()
  
  points = []
  
  for faq in faq_data:
    vector = embedding_service.embed(faq["question"])
    
    if len(vector) != settings.embedding_dimension:
      raise ValueError(
        f"Dimensi embedding FAQ {faq['faq_id']} tidak sesuai."
        f"Diharapkan {settings.embedding_dimension}, "
        f"didapat {len(vector)}."
      )
    
    points.append(
      PointStruct(
        id=faq["faq_id"],
        vector=vector,
        payload={
          "faq_id": faq["faq_id"],
          "question": faq["question"],
          "answer": faq["answer"],
          "is_active": faq["is_active"],
        }
      )
    )
    
    print(f"Embedding berhasil dibuat untuk FAQ ID {faq['faq_id']}")
    
  client.upsert(
    collection_name=collection_name,
    points=points,
    wait=True
  )
    
  print("\nIndexing selesai.")
  print(f"Collection: {collection_name}")
  print(f"Jumlah FAQ di-index: {len(points)}")
    
if __name__ == "__main__":
  main()