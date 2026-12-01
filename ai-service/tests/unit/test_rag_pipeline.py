import unittest
from unittest.mock import Mock

from app.intent.schemas import IntentRoutingResult
from app.rag.pipeline import RAGPipeline

class TestRAGPipeline(unittest.TestCase):
  
  def setUp(self):
    self.retriever = Mock()
    self.generator = Mock()
    
    self.pipeline = RAGPipeline(
      retriever=self.retriever,
      generator=self.generator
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
  
  def test_run_other_fallback(self):
    self.retriever.retrieve.return_value = []
    
    routing_result = self.create_routing_result(
      prompt_type="other",
    )
    
    result = self.pipeline.run(
      message="Bagaimana cara membuat aplikasi?",
      routing_result=routing_result
    )
    
    self.assertEqual(
      result,
      self.pipeline.FALLBACK_RESPONSES["other"]
    )
    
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
  
  def test_run_invalid_routing_result_raises_error(self):
    with self.assertRaises(TypeError):
      self.pipeline.run(
        message="Apa produk Adiskirani Bakery?",
        routing_result={"intent": "product_inquiry"}
      )
    
    self.retriever.retrieve.assert_not_called()
    self.generator.generate.assert_not_called()
  
if __name__ == "__main__":
  unittest.main()