from fastapi import APIRouter, HTTPException, Path
from uuid import UUID

from app.schemas.faq import FAQSyncRequest, FAQSyncResponse
from app.services.faq_service import FAQService

router = APIRouter()

faq_service = FAQService()

@router.post("/faq/sync", response_model=FAQSyncResponse)
def sync_faq(payload: FAQSyncRequest) -> FAQSyncResponse:
  try:
    faq_service.sync_faq(payload)
    
    return FAQSyncResponse(
      success=True,
      faq_id=payload.faq_id,
      sync_status="synced",
      message="FAQ berhasil disinkronisasi ke Qdrant."
    )
    
  except Exception as error:
    raise HTTPException(
      status_code=500,
      detail="Terjadi kesalahan saat sinkronisasi FAQ."
    ) from error
    
@router.delete("/faq/{faq_id}")
def delete_faq(faq_id: UUID):
  try:
    faq_service.delete_faq(faq_id)
    
    return{
      "success": True,
      "faq_id": str(faq_id),
      "message": "FAQ berhasil dihapus dari Qdrant.",
    }
  
  except Exception as error:
    raise HTTPException(
      status_code=500,
      detail="Terjadi kesalahan saat menghapus FAQ."
    ) from error