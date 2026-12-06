
import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from qdrant_client.http.exceptions import UnexpectedResponse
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
    self.mock_embedding_service.embed.return_value = self.embedding

    self.mock_client = MagicMock()

    self.mock_qdrant_connection = MagicMock()
    self.mock_qdrant_connection.get_client.return_value = self.mock_client
    self.mock_qdrant_connection.get_collection_name.return_value = "adiskirani_faq"

    self.patcher = patch(
        "app.services.faq_service.get_qdrant_connection",
        return_value=self.mock_qdrant_connection
    )
    self.patcher.start()
    self.addCleanup(self.patcher.stop)

    self.service = FAQService(
        embedding_service=self.mock_embedding_service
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

    self.mock_client.upsert.assert_called_once()

    call_kwargs = self.mock_client.upsert.call_args.kwargs
    point = call_kwargs["points"][0]

    self.assertEqual(point.id, str(self.faq_id))
    self.assertEqual(point.vector, self.embedding)
    self.assertEqual(point.payload["faq_id"], str(self.faq_id))
    self.assertEqual(point.payload["question"], faq.question)
    self.assertEqual(point.payload["answer"], faq.answer)
    self.assertTrue(point.payload["is_active"])

    self.assertEqual(
        call_kwargs["collection_name"],
        "adiskirani_faq"
    )
    self.assertTrue(call_kwargs["wait"])

  def test_delete_faq_success(self):
    self.service.delete_faq(self.faq_id)

    self.mock_client.delete.assert_called_once()

    call_kwargs = self.mock_client.delete.call_args.kwargs
    points_selector = call_kwargs["points_selector"]

    self.assertEqual(
        points_selector.points,
        [str(self.faq_id)]
    )
    self.assertEqual(
        call_kwargs["collection_name"],
        "adiskirani_faq"
    )
    self.assertTrue(call_kwargs["wait"])

  def test_sync_faq_qdrant_error(self):
    faq = FAQSyncRequest(
      faq_id=self.faq_id,
      question="Bagaimana cara memesan?",
      answer="Hubungi Adiskirani melalui WhatsApp.",
      is_active=True
    )

    self.mock_client.upsert.side_effect = UnexpectedResponse(
      status_code=503,
      reason_phrase="Service Unavailable",
      content=b"service unavailable",
      headers={}
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.service.sync_faq(faq)

  def test_delete_faq_qdrant_error(self):
    self.mock_client.delete.side_effect = UnexpectedResponse(
      status_code=503,
      reason_phrase="Service Unavailable",
      content=b"service unavailable",
      headers={}
    )

    with self.assertRaises(ExternalServiceUnavailableError):
      self.service.delete_faq(self.faq_id)

  def test_sync_faq_embedding_error(self):
    self.mock_embedding_service.embed.side_effect = InvalidInputError(
      "Text cannot be empty."
    )

    faq = FAQSyncRequest(
      faq_id=self.faq_id,
      question="Bagaimana cara memesan?",
      answer="Hubungi Adiskirani melalui WhatsApp.",
      is_active=True
    )

    with self.assertRaises(InvalidInputError):
      self.service.sync_faq(faq)

    self.mock_client.upsert.assert_not_called()


if __name__ == "__main__":
  unittest.main()
