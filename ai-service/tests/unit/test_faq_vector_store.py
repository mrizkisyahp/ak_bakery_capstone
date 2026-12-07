import httpx
import unittest
from unittest.mock import MagicMock
from uuid import uuid4
from qdrant_client.http.exceptions import (
  UnexpectedResponse,
  ResponseHandlingException
)
from app.core.exceptions import (
  ExternalServiceUnavailableError,
  ExternalServiceTimeoutError
)
from app.rag.storage.faq_vector_store import FAQVectorStore
from app.integrations.qdrant.client import QdrantConnection

class TestFAQVectorStore(unittest.TestCase):
  
  def setUp(self):
    self.mock_client = MagicMock()
    
    self.mock_connection = MagicMock(spec_set=QdrantConnection)
    self.mock_connection.get_client.return_value = self.mock_client
    self.mock_connection.get_collection_name.return_value =("adiskirani_faq")
    
    self.vector_store = FAQVectorStore(
      qdrant_connection=self.mock_connection
    )
    
    self.faq_id = uuid4()
    self.embedding = [0.1, 0.2, 0.3]
    
  def test_upsert_faq_success(self):
    self.vector_store.upsert_faq(
      faq_id=self.faq_id,
      question="Bagaimana cara memesan?",
      answer="Hubungi Adiskirani melalui WhatsApp.",
      embedding=self.embedding
    )
    
    self.mock_client.upsert.assert_called_once()
    
    call_kwargs = self.mock_client.upsert.call_args.kwargs
    point = call_kwargs["points"][0]
    
    self.assertEqual(point.id, self.faq_id)
    self.assertEqual(point.vector, self.embedding)
    self.assertEqual(point.payload["faq_id"], str(self.faq_id))
    self.assertEqual(
      point.payload["question"],
      "Bagaimana cara memesan?",
    )
    self.assertEqual(
      point.payload["answer"],
      "Hubungi Adiskirani melalui WhatsApp."
    )
    self.assertTrue(point.payload["is_active"])
    
    self.assertEqual(
      call_kwargs["collection_name"],
      "adiskirani_faq"
    )
    self.assertTrue(call_kwargs["wait"])
    
    self.mock_connection.get_collection_name.assert_called_once_with(
      "production"
    )

  def test_upsert_faq_inactive(self):
    self.vector_store.upsert_faq(
      faq_id=self.faq_id,
      question="Bagaimana cara memesan?",
      answer="Hubungi Adiskirani melalui WhatsApp.",
      embedding=self.embedding,
      is_active=False
    )
    
    call_kwargs = self.mock_client.upsert.call_args.kwargs
    point = call_kwargs["points"][0]
    
    self.assertFalse(point.payload["is_active"])
  
  def test_upsert_same_faq_id(self):
    for answer in ["Jawaban pertama", "Jawaban terbaru"]:
      self.vector_store.upsert_faq(
        faq_id=self.faq_id,
        question="Bagaimana cara memesan?",
        answer=answer,
        embedding=self.embedding
      )
      
    self.assertEqual(self.mock_client.upsert.call_count, 2)
    
    first_point = (
      self.mock_client.upsert.call_args_list[0]
      .kwargs["points"][0]
    )
    
    second_point = (
      self.mock_client.upsert.call_args_list[1]
      .kwargs["points"][0]
    )
    
    self.assertEqual(first_point.id, second_point.id)
  
  def test_upsert_empty_question(self):
    with self.assertRaises(ValueError):
      self.vector_store.upsert_faq(
        faq_id=self.faq_id,
        question=" ",
        answer="Jawaban",
        embedding=self.embedding
      )
    
    self.mock_client.upsert.assert_not_called()
  
  def test_upsert_empty_answer(self):
    with self.assertRaises(ValueError):
      self.vector_store.upsert_faq(
        faq_id=self.faq_id,
        question="Pertanyaan",
        answer=" ",
        embedding=self.embedding
      )
    
    self.mock_client.upsert.assert_not_called()

  def test_upsert_empty_embedding(self):
    with self.assertRaises(ValueError):
      self.vector_store.upsert_faq(
        faq_id=self.faq_id,
        question="Pertanyaan",
        answer="Jawaban",
        embedding=[]
      )
    
    self.mock_client.upsert.assert_not_called()
  
  def test_use_testing_collection(self):
    self.mock_connection.get_collection_name.return_value = (
      "adiskirani_faq_testing"
    )

    vector_store = FAQVectorStore(
      qdrant_connection=self.mock_connection,
      collection_type="testing"
    )

    self.assertEqual(
      vector_store.collection_name,
      "adiskirani_faq_testing"
    )

    self.mock_connection.get_collection_name.assert_called_with(
      "testing"
    )

  def test_upsert_qdrant_unavailable(self):
    self.mock_client.upsert.side_effect = UnexpectedResponse(
      status_code=503,
      reason_phrase="Service Unavailable",
      content=b"service unavailable",
      headers={}
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.vector_store.upsert_faq(
          faq_id=self.faq_id,
          question="Pertanyaan",
          answer="Jawaban",
          embedding=self.embedding
      )

  def test_upsert_qdrant_timeout(self):
    timeout_error = httpx.ReadTimeout("Request timed out")

    self.mock_client.upsert.side_effect = (
        ResponseHandlingException(
            source=timeout_error
        )
    )

    with self.assertRaises(ExternalServiceTimeoutError):
      self.vector_store.upsert_faq(
          faq_id=self.faq_id,
          question="Pertanyaan",
          answer="Jawaban",
          embedding=self.embedding
      )

  def test_upsert_qdrant_network_error(self):
    network_error = httpx.ConnectError(
        "Connection failed"
    )

    self.mock_client.upsert.side_effect = (
      ResponseHandlingException(
          source=network_error
      )
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.vector_store.upsert_faq(
          faq_id=self.faq_id,
          question="Pertanyaan",
          answer="Jawaban",
          embedding=self.embedding
      )

  def test_upsert_unknown_error(self):
    error = RuntimeError("Unexpected internal error")

    self.mock_client.upsert.side_effect = error

    with self.assertRaises(RuntimeError) as context:
      self.vector_store.upsert_faq(
          faq_id=self.faq_id,
          question="Pertanyaan",
          answer="Jawaban",
          embedding=self.embedding
      )

    self.assertIs(context.exception, error)

if __name__ == "__main__":
  unittest.main()