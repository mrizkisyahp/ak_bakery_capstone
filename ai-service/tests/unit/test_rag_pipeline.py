import unittest
from unittest.mock import Mock

from app.intent.schemas import IntentRoutingResult
from app.rag.pipeline import RAGPipeline

class TestRAGPipeline(unittest.TestCase):
  
  def setUp(self):
    self.retriever = Mock()
    self.generator = Mock()
    self.domain_checker = Mock()

    self.domain_checker.check.return_value.is_in_domain = True
    
    self.pipeline = RAGPipeline(
      retriever=self.retriever,
      generator=self.generator,
      domain_checker=self.domain_checker
    )
    
  def create_routing_result(
    self,
    prompt_type: str,
    intent: str | None = None
  ) -> IntentRoutingResult:
    return IntentRoutingResult(
      intent=intent or prompt_type,
      prompt_type=prompt_type,
      confidence=0.95,
      fallback_applied=False
    )
    
  def test_run_success(self):
    message = "Apa produk Adiskirani Bakery?"
    
    context = [
      {
        "question": "Apa produk Adiskirani Bakery?",
        "answer": "Produk bakery.",
        "score": 0.90
      }
    ]
    
    routing_result = self.create_routing_result(
      prompt_type="product_inquiry"
    )
    
    self.retriever.retrieve.return_value = context
    self.generator.generate.return_value = (
      "Adiskirani menjual produk bakery."
    )
    
    result = self.pipeline.run(
      message=message,
      routing_result=routing_result
    )
    
    self.assertEqual(
      result,
      "Adiskirani menjual produk bakery."
    )
    
    self.retriever.retrieve.assert_called_once_with(message)
    
    self.generator.generate.assert_called_once_with(
      message=message,
      context=context,
      prompt_type="product_inquiry"
    )
    
    self.domain_checker.check.assert_not_called()

  def test_run_product_inquiry_fallback(self):
    self.retriever.retrieve.return_value = []
    
    routing_result = self.create_routing_result(
      prompt_type="product_inquiry",
    )
    
    result = self.pipeline.run(
      message="Apakah tersedia roti cokelat?",
      routing_result=routing_result
    )
    
    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["product_inquiry"]
    )
    
    self.generator.generate.assert_not_called()
    self.domain_checker.check.assert_not_called()
  
  def test_run_ordering_fallback(self):
    self.retriever.retrieve.return_value = []
    
    routing_result = self.create_routing_result(
      prompt_type="ordering",
    )
    
    result = self.pipeline.run(
      message="Saya ingin memesan snack box.",
      routing_result=routing_result
    )
    
    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["ordering"]
    )
    
    self.generator.generate.assert_not_called()
    self.domain_checker.check.assert_not_called()
  
  def test_run_complaint_fallback(self):
    self.retriever.retrieve.return_value = []
    
    routing_result = self.create_routing_result(
      prompt_type="complaint",
    )
    
    result = self.pipeline.run(
      message="Pesanan saya mengalami masalah.",
      routing_result=routing_result
    )
    
    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["complaint"]
    )
    
    self.generator.generate.assert_not_called()
    self.domain_checker.check.assert_not_called()
  
  def test_run_other_fallback(self):
    self.retriever.retrieve.return_value = []
    
    routing_result = self.create_routing_result(
      prompt_type="other",
    )
    

    message = "Di mana lokasi central kitchen Adiskirani?"

    result = self.pipeline.run(
      message=message,
      routing_result=routing_result
    )
    
    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["other"]
    )
    
    self.domain_checker.check.assert_called_once_with(message)
    self.retriever.retrieve.assert_called_once_with(message)
    self.generator.generate.assert_not_called()
    
  def test_run_unsupported_prompt_type_raises_error(self):
    routing_result = self.create_routing_result(
      prompt_type="unsupported",
    )
    
    with self.assertRaises(ValueError):
      self.pipeline.run(
        message="Pertanyaan pengguna",
        routing_result=routing_result
      )
      
    self.retriever.retrieve.assert_not_called()
    self.generator.generate.assert_not_called()
    self.domain_checker.check.assert_not_called()
  
  def test_run_empty_message_raises_error(self):
    routing_result = self.create_routing_result(
      prompt_type="product_inquiry",
    )
    
    with self.assertRaises(ValueError):
      self.pipeline.run(
        message="",
        routing_result=routing_result
      )
      
    self.retriever.retrieve.assert_not_called()
    self.generator.generate.assert_not_called()
    self.domain_checker.check.assert_not_called()
  
  def test_run_invalid_routing_result_raises_error(self):
    with self.assertRaises(TypeError):
      self.pipeline.run(
        message="Apa produk Adiskirani Bakery?",
        routing_result={"intent": "product_inquiry"}
      )
    
    self.retriever.retrieve.assert_not_called()
    self.generator.generate.assert_not_called()
    self.domain_checker.check.assert_not_called()

  def test_run_out_of_domain(self):
    self.domain_checker.check.return_value.is_in_domain = False

    routing_result = self.create_routing_result(
      prompt_type="other"
    )

    result = self.pipeline.run(
      message="Siapa presiden Indonesia?",
      routing_result=routing_result
    )

    self.assertIn(
      "hanya dapat membantu pertanyaan terkait",
      result
    )

    self.domain_checker.check.assert_called_once_with(
      "Siapa presiden Indonesia?"
    )
    self.retriever.retrieve.assert_not_called()
    self.generator.generate.assert_not_called()

  def test_run_low_confidence_complaint_fallback(self):
    self.retriever.retrieve.return_value = []

    routing_result = self.create_routing_result(
      prompt_type="other",
      intent="complaint"
    )

    routing_result.fallback_applied = True

    result = self.pipeline.run(
      message="Pesanan saya terlambat.",
      routing_result=routing_result
    )

    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["complaint"]
    )

    self.domain_checker.check.assert_called_once_with(
      "Pesanan saya terlambat."
    )

    self.retriever.retrieve.assert_called_once_with(
      "Pesanan saya terlambat."
    )

    self.generator.generate.assert_not_called()

  def test_run_low_confidence_ordering_fallback(self):
    self.retriever.retrieve.return_value = []

    routing_result = self.create_routing_result(
      prompt_type="other",
      intent="ordering"
    )

    routing_result.fallback_applied = True

    result = self.pipeline.run(
      message="Saya ingin memesan snack box.",
      routing_result=routing_result
    )

    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["ordering"]
    )

    self.domain_checker.check.assert_called_once_with(
      "Saya ingin memesan snack box."
    )

    self.retriever.retrieve.assert_called_once_with(
      "Saya ingin memesan snack box."
    )

    self.generator.generate.assert_not_called()

  def test_run_low_confidence_complaint_with_faq_context(self):
    message = "Pesanan saya terlambat."

    context = [
      {
        "question": "Bagaimana cara menyampaikan keluhan?",
        "answer": "Silakan hubungi Adiskirani Bakery melalui WhatsApp.",
        "score": 0.90
      }
    ]

    routing_result = self.create_routing_result(
      prompt_type="other",
      intent="complaint"
    )

    routing_result.fallback_applied = True

    self.retriever.retrieve.return_value = context
    self.generator.generate.return_value = (
      "Silakan hubungi Adiskirani Bakery melalui WhatsApp."
    )

    result = self.pipeline.run(
      message=message,
      routing_result=routing_result
    )

    self.assertEqual(
      result,
      "Silakan hubungi Adiskirani Bakery melalui WhatsApp."
    )

    self.domain_checker.check.assert_called_once_with(message)
    self.retriever.retrieve.assert_called_once_with(message)

    self.generator.generate.assert_called_once_with(
      message=message,
      context=context,
      prompt_type="other"
    )
  
if __name__ == "__main__":
  unittest.main()