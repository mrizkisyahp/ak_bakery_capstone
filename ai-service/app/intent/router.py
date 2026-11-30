from app.intent.schemas import (
  IntentClassificationResult,
  IntentRoutingResult
)

class IntentRouter:
  ALLOWED_INTENTS = {
    "product_inquiry",
    "ordering",
    "complaint",
    "other"
  }
  
  CONFIDENCE_THRESHOLD = 0.70
  
  def route(
    self,
    classification: IntentClassificationResult
  ) -> IntentRoutingResult:
    
    if not isinstance(classification, IntentClassificationResult):
      raise TypeError(
        "Input harus berupa IntentClassificationResult"
      )
      
    if classification.intent not in self.ALLOWED_INTENTS:
      raise ValueError(
        f"Intent tidak dikenal: {classification.intent}"
      )
    
    fallback_applied = (
      classification.confidence < self.CONFIDENCE_THRESHOLD
    )
    
    prompt_type = (
      "other"
      if fallback_applied
      else classification.intent
    )
    
    return IntentRoutingResult(
      intent=classification.intent,
      prompt_type=prompt_type,
      confidence=classification.confidence,
      fallback_applied=fallback_applied
    )