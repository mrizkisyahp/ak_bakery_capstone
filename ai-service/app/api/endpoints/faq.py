from uuid import UUID

from fastapi import APIRouter, Depends

from app.schemas.faq import FAQSyncRequest, FAQSyncResponse, FAQDeleteResponse
from app.services.faq_service import FAQService

router = APIRouter()

def get_faq_service() -> FAQService:
  return FAQService()

@router.post("/faq/sync", response_model=FAQSyncResponse)
def sync_faq(
  payload: FAQSyncRequest,
  faq_service: FAQService = Depends(get_faq_service),
) -> FAQSyncResponse:
  faq_service.sync_faq(payload)

  return FAQSyncResponse(
    success=True,
    faq_id=payload.faq_id,
    sync_status="synced",
    message="FAQ berhasil disinkronisasi ke Qdrant."
  )

@router.delete("/faq/{faq_id}")
def delete_faq(
  faq_id: UUID,
  faq_service: FAQService = Depends(get_faq_service)
) -> FAQDeleteResponse:
  faq_service.delete_faq(faq_id)
  
  return {
    "success": True,
    "faq_id": str(faq_id),
    "message": "FAQ berhasil dihapus dari Qdrant."
  }