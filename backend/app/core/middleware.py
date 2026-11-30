import logging
import threading
import time
import uuid
from collections import defaultdict, deque

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings
from app.core.errors import ApiError

logger = logging.getLogger("app.request")


def _valid_uuid(value: str | None) -> str | None:
    try:
        return str(uuid.UUID(value)) if value else None
    except ValueError:
        return None


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        proto = request.headers.get("x-forwarded-proto", "").lower()
        is_https = request.url.scheme == "https" or proto == "https"
        for k, v in build_security_headers(request.url.path, is_https=is_https).items():
            response.headers.setdefault(k, v)
        return response


def build_security_headers(path: str, is_https: bool = False) -> dict[str, str]:
    headers: dict[str, str] = {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(), microphone=(self), geolocation=(self)",
    }
    if not path.startswith("/api/v1/docs") and not path.startswith("/api/v1/redoc"):
        headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' data: https://fonts.gstatic.com; "
            "img-src 'self' data: blob: https:; "
            "connect-src 'self' ws: wss: https:; "
            "worker-src 'self' blob:; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self'"
        )
    if is_https:
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return headers


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        request_id = _valid_uuid(request.headers.get("x-request-id")) or str(uuid.uuid4())
        request.state.request_id = request_id
        start = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        logger.info(
            "request",
            extra={
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "duration_ms": round((time.perf_counter() - start) * 1000, 1),
            },
        )
        return response


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def allow(self, key: str, limit: int, window: float = 60.0) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > window:
                q.popleft()
            if len(q) >= limit:
                return False
            q.append(now)
            return True


limiter = SlidingWindowLimiter()


def _rate_limit(bucket: str, attr: str):
    def dep(request: Request) -> None:
        limit = getattr(get_settings(), attr)
        client = request.client.host if request.client else "unknown"
        if not limiter.allow(f"{bucket}:{client}", limit):
            raise ApiError("VALIDATION_ERROR", "Rate limit exceeded. Try again later.", 429, {"bucket": bucket})

    return dep


rate_limit_auth = _rate_limit("auth", "rate_limit_auth_per_min")
rate_limit_ingest = _rate_limit("ingest", "rate_limit_ingest_per_min")
rate_limit_analysis = _rate_limit("analysis", "rate_limit_analysis_per_min")
