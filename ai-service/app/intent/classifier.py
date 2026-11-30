from app.classifier.intent_classifier import (
  IntentClassifier as MLIntentClassifier
)
from app.intent.schemas import IntentClassificationResult

class IntentClassifier:
  
  def __init__(
    self,
    model_classifier: MLIntentClassifier | None = None
  ):
    self.model_classifier = (
      model_classifier or MLIntentClassifier()
    )
    
  def classify(self, text: str) -> IntentClassificationResult:
    prediction = self.model_classifier.predict(text)
    
    return IntentClassificationResult(
      intent=prediction["intent"],
      confidence=prediction["confidence"]
    )