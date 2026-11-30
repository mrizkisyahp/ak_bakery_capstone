from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

class FAQSyncRequest(BaseModel):
  model_config = ConfigDict(str_strip_whitespace=True)
  
  faq_id: int = Field(gt=0)
  question: str = Field(min_length=1)
  answer: str = Field(min_length=1)
  is_active: bool
  
class FAQSyncResponse(BaseModel):
  success: bool
  faq_id: int
  sync_status: Literal["synced"]
  message: str