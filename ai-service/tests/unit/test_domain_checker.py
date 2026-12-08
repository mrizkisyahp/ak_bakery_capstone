import unittest
from unittest.mock import Mock
from types import SimpleNamespace

from app.core.exceptions import InvalidExternalResponseError
from app.domain.checker import DomainChecker
from app.domain.schemas import DomainCheckResult

class TestDomainChecker(unittest.TestCase):
  
  def setUp(self):
    self.mock_llm_client = Mock()
    
    self.checker = DomainChecker(
      llm_client=self.mock_llm_client
    )
    
  def _create_llm_response(self, content):
    return SimpleNamespace(
      choices=[
        SimpleNamespace(
          message=SimpleNamespace(
            content=content
          )
        )
      ]
    )
  
  def test_check_in_domain_success(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(
        '{"is_in_domain": true, "confidence": 0.95}'
      )
    )
    
    result = self.checker.check(
      "Apakah Adiskirani menyediakan snack box?"
    )
    
    self.assertIsInstance(result, DomainCheckResult)
    self.assertTrue(result.is_in_domain)
    self.assertEqual(result.confidence, 0.95)
    
    self.mock_llm_client.create_chat_completion.assert_called_once()
    
  def test_check_out_of_domain_success(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(
        '{"is_in_domain": false, "confidence": 0.98}'
      )
    )
    
    result = self.checker.check(
      "Siapa presiden Indonesia?"
    )
    
    self.assertFalse(result.is_in_domain)
    self.assertEqual(result.confidence, 0.98)
    
  def test_check_empty_message_raises_error(self):
    with self.assertRaisesRegex(
      ValueError,
      "Message cannot be empty"
    ):
      self.checker.check("")
    
    self.mock_llm_client.create_chat_completion.assert_not_called()
    
  def test_check_whitespace_message_raise_error(self):
    with self.assertRaisesRegex(
      ValueError,
      "Message cannot be empty"
    ):
      self.checker.check("   ")
      
    self.mock_llm_client.create_chat_completion.assert_not_called()
    
  def test_check_empty_llm_response_raises_error(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(" ")
    )
    
    with self.assertRaisesRegex(
      InvalidExternalResponseError,
      "LLM returned an empty response"
    ):
      self.checker.check("Apakah Adiskirani menyediakan snack box?")
  
  def test_check_invalid_json_raises_error(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(
        "Ini bukan JSON"
      )
    )
    
    with self.assertRaisesRegex(
      InvalidExternalResponseError,
      "LLM returned an invalid domain check response"
    ):
      self.checker.check("Apakah Adiskirani menyediakan snack box?")
  
  def test_check_invalid_schema_raises_error(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(
        '{"is_in_domain": "yes", "confidence": 0.95}'
      )
    )
    
    with self.assertRaisesRegex(
      InvalidExternalResponseError,
      "LLM returned an invalid domain check response"
    ):
      self.checker.check("Apakah Adiskirani menyediakan snack box?")
  
  def test_check_invalid_confidence_raises_error(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(
        '{"is_in_domain": true, "confidence": 1.5}'
      )
    )
    
    with self.assertRaisesRegex(
      InvalidExternalResponseError,
      "LLM returned an invalid domain check response"
    ):
      self.checker.check("Apakah Adiskirani menyediakan snack box?")

  def test_dependency_injection(self):
    self.assertIs(
      self.checker.llm_client,
      self.mock_llm_client
    )

  def test_check_markdown_fenced_json_success(self):
    self.mock_llm_client.create_chat_completion.return_value = (
      self._create_llm_response(
        '```json\n{"is_in_domain": false, "confidence": 0.92}\n```'
      )
    )  
    
    result = self.checker.check("Siapa presiden Indonesia?")
    
    self.assertFalse(result.is_in_domain)
    self.assertEqual(result.confidence, 0.92)
  
if __name__ == "__main__":
  unittest.main()