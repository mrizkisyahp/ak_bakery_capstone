
from typing import NoReturn

import httpx

from qdrant_client.http.exceptions import (
    ApiException,
    ResponseHandlingException,
    UnexpectedResponse,
)

from app.core.exceptions import (
    ExternalServiceError,
    ExternalServiceUnavailableError,
    ExternalServiceTimeoutError,
    InvalidExternalResponseError,
)


def raise_qdrant_error(error: Exception) -> NoReturn:
    """Translate Qdrant and HTTPX exceptions into application exceptions."""

    if isinstance(error, UnexpectedResponse):
        status_code = error.status_code

        if status_code == 408:
            raise ExternalServiceTimeoutError(
                "Qdrant request timed out."
            ) from error

        if status_code == 429 or (
            status_code is not None and status_code >= 500
        ):
            raise ExternalServiceUnavailableError(
                "Qdrant service is temporarily unavailable."
            ) from error

        raise ExternalServiceError(
            "Qdrant returned an unsuccessful response."
        ) from error

    if isinstance(error, ResponseHandlingException):
        source = error.source

        if isinstance(source, httpx.TimeoutException):
            raise ExternalServiceTimeoutError(
                "Qdrant request timed out."
            ) from error

        if isinstance(source, httpx.NetworkError):
            raise ExternalServiceUnavailableError(
                "Cannot connect to Qdrant service."
            ) from error

        raise InvalidExternalResponseError(
            "Failed to handle Qdrant response."
        ) from error

    if isinstance(error, httpx.TimeoutException):
        raise ExternalServiceTimeoutError(
            "Qdrant request timed out."
        ) from error

    if isinstance(error, httpx.NetworkError):
        raise ExternalServiceUnavailableError(
            "Cannot connect to Qdrant service."
        ) from error

    if isinstance(error, ApiException):
        raise ExternalServiceError(
            "Qdrant API operation failed."
        ) from error

    raise error
