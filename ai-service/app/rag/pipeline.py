from app.intent.schemas import IntentRoutingResult
from app.rag.retrieval.retriever import FAQRetriever
from app.rag.generation.generator import ResponseGenerator

class RAGPipeline:
  
  FALLBACK_RESPONSES = {
    "product_inquiry": (
      "Maaf, informasi produk yang kamu tanyakan belum "
      "tersedia dalam basis pengetahuan chatbot "
      "Adiskirani Bakery. Silakan hubungi pihak "
      "Adiskirani Bakery untuk informasi lebih lanjut."
    ),
    "ordering": (
      "Terima kasih atas ketertarikanmu pada "
      "Adiskirani Bakery. Untuk informasi dan proses "
      "pemesanan, silakan hubungi pihak Adiskirani "
      "Bakery melalui WhatsApp."
    ),
    "complaint": (
      "Mohon maaf atas ketidaknyamanan yang kamu alami. "
      "Agar keluhanmu dapat ditindaklanjuti, silakan "
      "sampaikan keluhan tersebut kepada pihak "
      "Adiskirani Bakery melalui WhatsApp."
    ),
    "other": (
      "Maaf, informasi tersebut belum tersedia dalam "
      "basis pengetahuan chatbot Adiskirani Bakery. "
      "Silakan hubungi pihak Adiskirani Bakery untuk "
      "mendapatkan informasi lebih lanjut."
    ),
  }
  
  def __init__(
    self,
    retriever: FAQRetriever | None = None,
    generator: ResponseGenerator | None = None
  ):
    self.retriever = retriever or FAQRetriever()
    self.generator = generator or ResponseGenerator()
    
  def run(
    self,
    message: str,
    routing_result: IntentRoutingResult,
  ) -> str:
    if not message or not message.strip():
      raise ValueError("Message cannot be empty")
    
    if not isinstance(routing_result, IntentRoutingResult):
      raise TypeError(
        "routing_result must be an IntentRoutingResult"
      )
      
    prompt_type = routing_result.prompt_type
    
    if prompt_type not in self.FALLBACK_RESPONSES:
      raise ValueError(
        f"Unsupported prompt type: {prompt_type}"
      )
    
    # retrieve relevant FAQ context
    retrieved_context = self.retriever.retrieve(message)
    
    # return intent-specific fallback if no FAQ is found
    if not retrieved_context:
      return self.FALLBACK_RESPONSES[prompt_type]
    
    # generate an answer based on retrieved FAQ context
    answer = self.generator.generate(
      message=message,
      context=retrieved_context,
      prompt_type=prompt_type,
    )
    
    return answer