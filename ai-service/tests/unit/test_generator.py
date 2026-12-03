import unittest
from unittest.mock import Mock
from types import SimpleNamespace

from app.rag.generation.generator import ResponseGenerator

class TestResponseGenerator(unittest.TestCase):
  
  def setUp(self):
    self.mock_llm_client = Mock()
    
    self.generator = ResponseGenerator(
      llm_client=self.mock_llm_client
    )
    
  def test_generate_success(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      SimpleNamespace(
        choices=[
          SimpleNamespace(
            message=SimpleNamespace(
              content="Adiskirani menjual produk bakery."
            )
          )
        ]
      )
    )
    
    context = [
      {
        "question": "Apa produk Adiskirani Bakery?",
        "answer": "Adiskirani menjual berbagai produk bakery.",
        "score": 0.90,
      }
    ]
    
    result = self.generator.generate(
      message="Apa produk Adiskirani Bakery?",
      context=context,
      prompt_type="product_inquiry",
    )
    
    self.assertEqual(
      result, 
      "Adiskirani menjual produk bakery."
    )
    self.mock_llm_client.create_chat_completion.assert_called_once()
    
    call_kwargs = (
      self.mock_llm_client.create_chat_completion.call_args.kwargs
    )
    
    self.assertEqual(call_kwargs["max_tokens"], 1024)
    self.assertEqual(len(call_kwargs["messages"]), 2)
    
    
  def test_generate_empty_message_raises_error(self):
    with self.assertRaises(ValueError):
      self.generator.generate(
        message="",
        context=[{"question": "Q", "answer": "A"}],
        prompt_type="product_inquiry"
      )
    
    self.mock_llm_client.create_chat_completion.assert_not_called()
    
  def test_generate_empty_context_raises_error(self):
    with self.assertRaises(ValueError):
      self.generator.generate(
        message="Apa produk Adiskirani Bakery?",
        context=[],
        prompt_type="product_inquiry",
      )
      
    self.mock_llm_client.create_chat_completion.assert_not_called()
    
  def test_generate_invalid_prompt_type_raises_error(self):
    with self.assertRaises(ValueError):
      self.generator.generate(
        message="Apa produk Adiskirani Bakery?",
        context=[{"question": "Q", "answer": "A"}],
        prompt_type="unknown",
      )
    
    self.mock_llm_client.create_chat_completion.assert_not_called()
    
  def test_generate_empty_llm_response_raises_error(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      SimpleNamespace(
        choices=[
          SimpleNamespace(
            message=SimpleNamespace(content=" ")
          )
        ]
      )
    )
    
    with self.assertRaisesRegex(
      RuntimeError,
      "LLM returned an empty response",
    ):
      self.generator.generate(
        message="Apa produk Adiskirani Bakery?",
        context=[{"question": "Q", "answer": "A"}],
        prompt_type="product_inquiry"
      )
    
  def test_format_context(self):
    context = [
      {
        "question": "Apa produk Adiskirani Bakery?",
        "answer": "Produk bakery.",
      },
      {
        "question": "Bagaimana cara memesan?",
        "answer": "Hubungi Adiskirani."
      }
    ]
    
    result = self.generator._format_context(context)
    
    self.assertIn("FAQ 1:", result)
    self.assertIn("FAQ 2:", result)
    self.assertIn("Produk bakery.", result)
    self.assertIn("Hubungi Adiskirani.", result)
    
  def test_dependency_injection(self):
    self.assertIs(
      self.generator.llm_client,
      self.mock_llm_client
    )
      
if __name__ == "__main__":
  unittest.main()