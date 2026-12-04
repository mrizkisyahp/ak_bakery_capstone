from app.intent.schemas import IntentRoutingResult
from app.rag.retrieval.retriever import FAQRetriever
from app.rag.generation.generator import ResponseGenerator
from app.domain.checker import DomainChecker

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
    generator: ResponseGenerator | None = None,
    domain_checker: DomainChecker | None = None
  ):
    self.retriever = retriever or FAQRetriever()
    self.generator = generator or ResponseGenerator()
    self.domain_checker = (
      domain_checker
      if domain_checker is not None
      else DomainChecker()
    )
    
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
    
    # cek apakah pesan relevan dengan adiskirani bakery
    if prompt_type == "other":
      domain_result = self.domain_checker.check(message)

      if not domain_result.is_in_domain:
        return(
          "Maaf, saya adalah asisten virtual Adiskirani Bakery "
          "yang hanya dapat membantu pertanyaan terkait "
          "bisnis Adiskirani Bakery."
        )

    # retrieve relevant FAQ context
    retrieved_context = self.retriever.retrieve(message)
    
    # menentukan fallback berdasarkan intent asli jika memungkinkan
    fallback_type = prompt_type

    if (
      routing_result.fallback_applied
      and routing_result.intent in {"complaint", "ordering"}
    ):
      fallback_type = routing_result.intent

    # mengembalikan fallback yang spesifik dengan intent jika tidak ada FAQ yang ditemukan
    if not retrieved_context:
      return self.FALLBACK_RESPONSES[fallback_type]
    
    # generate an answer based on retrieved FAQ context
    answer = self.generator.generate(
      message=message,
      context=retrieved_context,
      prompt_type=prompt_type,
    )
    
    return answer