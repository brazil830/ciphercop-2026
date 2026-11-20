import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("app.errors")

ERROR_CODES = {
    "UNAUTHENTICATED", "FORBIDDEN", "VALIDATION_ERROR", "LOCATION_UNRESOLVED", "LOCATION_AMBIGUOUS",
    "SOURCE_UNAVAILABLE", "ANALYSIS_FAILED", "DISPATCH_NOT_ALLOWED", "APPROVAL_REQUIRED",
    "APPROVAL_INVALID", "SCENARIO_NOT_ELIGIBLE", "IDEMPOTENCY_CONFLICT", "RESOURCE_NOT_FOUND",
}


class ApiError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


def error_body(request: Request, code: str, message: str, details: dict | None = None) -> dict:
    return {
        "error": {
            "code": code,
            "message": message,
            "details": details or {},
            "request_id": getattr(request.state, "request_id", None),
        }
    }


def error_response(request: Request, status: int, code: str, message: str, details: dict | None = None, headers=None):
    return JSONResponse(error_body(request, code, message, details), status_code=status, headers=headers)


_HTTP_CODES = {401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "RESOURCE_NOT_FOUND", 422: "VALIDATION_ERROR"}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError):
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
        return error_response(request, exc.status_code, exc.code, exc.message, exc.details, headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError):
        fields = [
            {"field": ".".join(str(p) for p in e.get("loc", []) if p != "body"), "issue": e.get("msg", "invalid")}
            for e in exc.errors()
        ]
        return error_response(request, 422, "VALIDATION_ERROR", "Request validation failed.", {"fields": fields})

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        code = _HTTP_CODES.get(exc.status_code, "VALIDATION_ERROR" if exc.status_code < 500 else "SOURCE_UNAVAILABLE")
        return error_response(request, exc.status_code, code, str(exc.detail))

    @app.exception_handler(SQLAlchemyError)
    async def _db(request: Request, exc: SQLAlchemyError):
        # Fail closed: any database failure is surfaced as unavailable, never as success.
        logger.error("database error", extra={"request_id": getattr(request.state, "request_id", None), "error_type": type(exc).__name__})
        return error_response(request, 503, "SOURCE_UNAVAILABLE", "The data store is unavailable; the action was not recorded.")

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        logger.error("unhandled error", exc_info=exc, extra={"request_id": getattr(request.state, "request_id", None)})
        return error_response(request, 500, "ANALYSIS_FAILED", "Unexpected server error.")
