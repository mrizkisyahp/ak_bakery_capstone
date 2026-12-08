from app.rag.retrieval.retriever import FAQRetriever

def main():
  retriever = FAQRetriever()
  
  query = "Apakah Adiskirani Bakery menerima pesanan snack box?"
  
  results = retriever.retrieve(query)
  
  print("Hasil retrieval:")
  print(results)
  
  if results:
    print("\nGAGAL: FAQ nonaktif masih ditemukan.")
  else:
    print("\nBERHASIL: FAQ nonaktif tidak ditemukan.")

if __name__ == "__main__":
  main()