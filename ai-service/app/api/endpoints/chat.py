from fastapi import APIRouter, HTTPException, Request

from app.schemas.chat import ChatRequest, ChatResponse

router = APIRouter()

@router.post(
  "/chat",
  response_model=ChatResponse
)

def chat(
  payload: ChatRequest,
  request: Request
) -> ChatResponse:
  chat_service = request.app.state.chat_service
  
  try:
    return chat_service.process_message(
      message=payload.message
    )
  except ValueError as error:
    raise HTTPException(
      status_code=400,
      detail=str(error)
    ) from error