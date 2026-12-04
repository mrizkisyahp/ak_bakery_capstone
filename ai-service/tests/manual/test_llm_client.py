from app.integrations.gonka.llm_client import GonkaLLMClient

def main():
  llm_client = GonkaLLMClient()
  
  response = llm_client.create_chat_completion(
    messages=[
      {
        "role": "user",
        "content": "Balas hanya dengan teks, Koneksi Gonka berhasil."
      }
    ],
    max_tokens=1024
  )
  
  print("Response ID:", response.id)
  print("Model:", response.model)
  print("Choices:", len(response.choices))
  
  if response.choices:
    choice = response.choices[0]
    
    print("Finish reason:", choice.finish_reason)
    print("Message:", choice.message.model_dump())
  
if __name__ == "__main__":
  main()