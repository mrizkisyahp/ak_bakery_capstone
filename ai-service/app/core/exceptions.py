from fastapi import status

class AppError(Exception):
  status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
  error_code = "INTERNAL_ERROR"
  default_message = "Terjadi kesalahan internal pada server."
  
  def __init__(self, message:str | None = None):
    self.message = message or self.default_message
    super().__init__(self.message)
    
class InvalidInputError(AppError):
  status_code = status.HTTP_400_BAD_REQUEST
  error_code = "INVALID_INPUT"
  default_message = "Input yang diberikan tidak valid."
  
class ResourceNotFoundError(AppError):
  status_code = status.HTTP_404_NOT_FOUND
  error_code = "RESOURCE_NOT_FOUND"
  default_message = "Resource tidak ditemukan."
  
class ExternalServiceError(AppError):
  status_code = status.HTTP_502_BAD_GATEWAY
  error_code = "EXTERNAL_SERVICE_ERROR"
  default_message = "Terjadi kesalahan pada layanan eksternal."

class ExternalServiceUnavailableError(AppError):
  status_code = status.HTTP_503_SERVICE_UNAVAILABLE
  error_code = "EXTERNAL_SERVICE_UNAVAILABLE"
  default_message = "Layanan eksternal sedang tidak tersedia."
  
class ExternalServiceTimeoutError(AppError):
  status_code = status.HTTP_504_GATEWAY_TIMEOUT
  error_code = "EXTERNAL_SERVICE_TIMEOUT"
  default_message = "Layanan eksternal mengalami timeout."

class InvalidExternalResponseError(AppError):
  status_code = status.HTTP_502_BAD_GATEWAY
  error_code = "INVALID_EXTERNAL_RESPONSE"
  default_message = "Layanan eksternal memberikan respons yang tidak valid."
  

