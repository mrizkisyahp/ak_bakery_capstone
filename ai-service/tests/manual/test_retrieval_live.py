from app.rag.retrieval.retriever import FAQRetriever

def main():
  retriever = FAQRetriever()
  
  test_cases = [
    {
      "query": "Apakah Adiskirani menyediakan snack box?",
      "expected": "relevant",
    },
    {
      "query": "Saya ingin memesan snack box.",
      "expected": "relevant",
    },
    {
      "query": "Bisa pesan snack box untuk acara?",
      "expected": "relevant",
    },
    {
      "query": "Apakah tersedia makanan ringan untuk acara?",
      "expected": "relevant",
    },
    {
      "query": "Berapa harga snack box?",
      "expected": "relevant",
    },
    {
      "query": "Apakah Adiskirani menjual sepatu?",
      "expected": "irrelevant",
    },
    {
      "query": "Bagaimana cara memperbaiki laptop?",
      "expected": "irrelevant",
    },
  ]
  
  for index, test_case in enumerate(test_cases, start=1):
    query = test_case["query"]
    
    print("\n" + "=" * 100)
    print(f"Test #{index}")
    print(f"Pertanyaan: {query}")
    print(f"Ekspektasi: {test_case['expected']}")

    results = retriever.retrieve(
      query,
      apply_threshold=False
    )
    
    if results:
      for result in results:
        print(f"FAQ: {result['question']}")
        print(f"Score: {result['score']:.4f}")
    else:
      print("Tidak ada hasil dari Qdrant.")
      
if __name__ == "__main__":
  main()