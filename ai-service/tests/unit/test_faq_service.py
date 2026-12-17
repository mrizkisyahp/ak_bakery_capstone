
import unittest
from unittest.mock import MagicMock
from uuid import uuid4

from app.core.exceptions import (
    ExternalServiceUnavailableError,
    InvalidInputError
)
from app.schemas.faq import FAQSyncRequest
from app.services.faq_service import FAQService


class TestFAQService(unittest.TestCase):

  def setUp(self):
    self.faq_id = uuid4()
    self.embedding = [0.1, 0.2, 0.3]

    self.mock_embedding_service = MagicMock()
    self.mock_embedding_service.embed.return_value = (
        self.embedding
    )

    self.mock_vector_store = MagicMock()

    self.service = FAQService(
        embedding_service=self.mock_embedding_service,
        vector_store=self.mock_vector_store
    )

  def test_sync_faq_success(self):
    faq = FAQSyncRequest(
        faq_id=self.faq_id,
        question="Bagaimana cara memesan?",
        answer="Hubungi Adiskirani melalui WhatsApp.",
        is_active=True
    )

    self.service.sync_faq(faq)

    self.mock_embedding_service.embed.assert_called_once_with(
        faq.question
    )

    self.mock_vector_store.upsert_faq.assert_called_once_with(
        faq_id=self.faq_id,
        question=faq.question,
        answer=faq.answer,
        embedding=self.embedding,
        is_active=faq.is_active
    )

  def test_sync_faq_normalizes_brand_alias_for_embedding(self):
    faq = FAQSyncRequest(
        faq_id=self.faq_id,
        question="Apa produk AK Bakery?",
        answer="Adiskirani menjual berbagai produk bakery.",
        is_active=True
    )

    self.service.sync_faq(faq)

    self.mock_embedding_service.embed.assert_called_once_with(
        "Apa produk Adiskirani Bakery?"
    )
    self.mock_vector_store.upsert_faq.assert_called_once_with(
        faq_id=self.faq_id,
        question=faq.question,
        answer=faq.answer,
        embedding=self.embedding,
        is_active=faq.is_active
    )

  def test_delete_faq_success(self):
    self.service.delete_faq(self.faq_id)

    self.mock_vector_store.delete_faq.assert_called_once_with(
        self.faq_id
    )

  def test_sync_faq_vector_store_error(self):
    faq = FAQSyncRequest(
        faq_id=self.faq_id,
        question="Bagaimana cara memesan?",
        answer="Hubungi Adiskirani melalui WhatsApp.",
        is_active=True
    )

    self.mock_vector_store.upsert_faq.side_effect = (
        ExternalServiceUnavailableError(
            "Qdrant service is temporarily unavailable."
        )
    )

    with self.assertRaises(ExternalServiceUnavailableError):
        self.service.sync_faq(faq)

    self.mock_embedding_service.embed.assert_called_once_with(
        faq.question
    )

  def test_delete_faq_vector_store_error(self):
    self.mock_vector_store.delete_faq.side_effect = (
        ExternalServiceUnavailableError(
            "Qdrant service is temporarily unavailable."
        )
    )

    with self.assertRaises(ExternalServiceUnavailableError):
        self.service.delete_faq(self.faq_id)

  def test_sync_faq_embedding_error(self):
    self.mock_embedding_service.embed.side_effect = (
        InvalidInputError("Text cannot be empty.")
    )

    faq = FAQSyncRequest(
        faq_id=self.faq_id,
        question="Bagaimana cara memesan?",
        answer="Hubungi Adiskirani melalui WhatsApp.",
        is_active=True
    )

    with self.assertRaises(InvalidInputError):
        self.service.sync_faq(faq)

    self.mock_vector_store.upsert_faq.assert_not_called()


if __name__ == "__main__":
    unittest.main()
