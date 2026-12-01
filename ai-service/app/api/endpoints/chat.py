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
  
  return chat_service.process_message(
    message=payload.message
  )