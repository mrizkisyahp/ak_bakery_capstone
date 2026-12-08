
from app.rag.retrieval.retriever import FAQRetriever


TEST_QUERIES = [
    "Apakah Adiskirani Bakery menyediakan snack box?",
    "Saya ingin memesan roti.",
    "Bagaimana cara melakukan pemesanan?",
    "Saya membutuhkan snack box untuk seminar.",
    "Di mana lokasi dapur produksi Adiskirani?",
    "Bagaimana cara melihat daftar produk?",
    "Apakah tersedia kerja sama reseller?",
    "Bisakah memesan snack box dalam jumlah banyak?",
    "Berapa harga produk Adiskirani Bakery?",
    "Bagaimana cara menghubungi Adiskirani Bakery?",
    "Apakah Adiskirani menjual sepatu?",
    "Bagaimana cara memperbaiki laptop?",
]


def main():
  retriever = FAQRetriever(collection_type="testing")
  
  for query in TEST_QUERIES:
    print("\n" + "=" * 100)
    print(f"Pertanyaan: {query}")
    
    raw_results = retriever.retrieve(
      query=query,
      apply_threshold=False
    )
    
    filtered_results = retriever.retrieve(
      query=query,
      apply_threshold=True
    )
    
    print("\nHasil tanpa threshold:")
    
    if not raw_results:
      print("Tidak ada hasil.")
    
    for result in raw_results:
      print(
        f"Score: {result['score']:.4f} | "
        f"FAQ: {result['question']}"
      )
    
    print("\nHasil dengan threshold 0.70:")
    
    if not filtered_results:
      print("Tidak ada hasil.")
    
    for result in filtered_results:
      print(
        f"Score: {result['score']:.4f} | "
        f"FAQ: {result['question']}"
      )

if __name__ == "__main__":
    main()