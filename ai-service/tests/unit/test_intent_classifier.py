import unittest

from app.classifier.intent_classifier import IntentClassifier

class TestIntentClassifier(unittest.TestCase):
  
  @classmethod
  def setUpClass(cls):
    cls.classifier = IntentClassifier()
  
  def test_predict_product_inquiry(self):
    result = self.classifier.predict(
      "Ada roti sourdough?"
    )
    
    self.assertEqual(
      result["intent"],
      "product_inquiry"
    )
    
  def test_predict_ordering(self):
    result = self.classifier.predict(
      "Saya mau pesan snack box"
    )
    
    self.assertEqual(
      result["intent"],
      "ordering"
    )

  def test_predict_complaint(self):
    result = self.classifier.predict(
      "Pesanan saya datang terlambat"
    )
    
    self.assertEqual(
      result["intent"],
      "complaint"
    )
    
  def test_predict_other(self):
    result = self.classifier.predict(
      "Apa ibu kota Jepang?"
    )
    
    self.assertEqual(
      result["intent"],
      "other"
    )
    
  def test_confidence_is_valid(self):
    result = self.classifier.predict(
      "Saya mau pesan roti"
    )
    
    self.assertIsInstance(
      result["confidence"],
      float
    )
    
    self.assertGreaterEqual(
      result["confidence"],
      0.0
    )
    
    self.assertLessEqual(
      result["confidence"],
      1.0
    )
  
  def test_empty_input_raises_error(self):
    with self.assertRaises(ValueError):
      self.classifier.predict("")
  
  def test_whitespace_input_raises_error(self):
    with self.assertRaises(ValueError):
      self.classifier.predict("    ")
      
  def test_non_string_input_raises_error(self):
    with self.assertRaises(TypeError):
      self.classifier.predict(123)
    
if __name__ == "__main__":
  unittest.main()
    