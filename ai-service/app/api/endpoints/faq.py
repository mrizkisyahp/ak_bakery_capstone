from fastapi import APIRouter, HTTPException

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
    
  except ValueError as error:
    raise HTTPException(
      status_code=400,
      detail=str(error),
    ) from error
  
  except Exception as error:
    raise HTTPException(
      status_code=500,
      detail="Terjadi kesalahan saat sinkronisasi FAQ.",
    ) from error
    
@router.delete("/faq/{faq_id}")
def delete_faq(faq_id: int):
  try:
    faq_service.delete_faq(faq_id)
    
    return{
      "success": True,
      "faq_id": faq_id,
      "message": "FAQ berhasil dihapus dari Qdrant.",
    }
  
  except ValueError as error:
    raise HTTPException(
      status_code=400,
      detail=str(error),
    ) from error
    
  except Exception as error:
    raise HTTPException(
      status_code=500,
      detail="Terjadi kesalahan saat menghapus FAQ."
    ) from error