import unittest

from app.intent.classifier import IntentClassifier
from app.intent.router import IntentRouter
from app.intent.schemas import (
  IntentClassificationResult,
  IntentRoutingResult
)

class TestIntentClassificationFlow(unittest.TestCase):
  
  def setUp(self):
    self.classifier = IntentClassifier()
    self.router = IntentRouter()
    
  def test_product_inquiry_flow(self):
    message = "Berapa harga roti cokelat?"
    
    classification = self.classifier.classify(message)
    routing_result = self.router.route(classification)
    
    self.assertIsInstance(
      classification,
      IntentClassificationResult
    )
    
    self.assertIsInstance(
      routing_result,
      IntentRoutingResult
    )
    
    self.assertEqual(
      routing_result.intent,
      classification.intent
    )
    
    self.assertEqual(
      routing_result.prompt_type,
      classification.intent
    )
    
    self.assertFalse(routing_result.fallback_applied)
    
  def test_ordering_flow(self):
    message = "Saya mau pesan 50 snack box"
    
    classification = self.classifier.classify(message)
    routing_result = self.router.route(classification)
    
    self.assertEqual(classification.intent, "ordering")
    self.assertEqual(routing_result.prompt_type, "ordering")
    self.assertFalse(routing_result.fallback_applied)
  
  def test_complaint_flow(self):
    message = "Roti yang saya terima ternyata sudah rusak"
    
    classification = self.classifier.classify(message)
    routing_result = self.router.route(classification)
    
    self.assertEqual(classification.intent, "complaint")
    self.assertEqual(routing_result.prompt_type, "complaint")
    self.assertFalse(routing_result.fallback_applied)
    
  def test_other_flow(self):
    message = "Siapa presiden pertama indonesia?"
    
    classification = self.classifier.classify(message)
    routing_result = self.router.route(classification)
    
    self.assertEqual(classification.intent, "other")
    self.assertEqual(routing_result.prompt_type, "other")
    
if __name__ == "__main__":
  unittest.main()