from pydantic import BaseModel, Field

class DomainCheckResult(BaseModel):
  is_in_domain: bool = Field(strict=True)
  confidence: float = Field(ge=0.0, le=1.0)