import hashlib
import hmac
import secrets
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import jwt
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ApiError
from app.infrastructure.database.models import RevokedToken, User
from app.infrastructure.database.session import get_db

PBKDF2_ITERATIONS = 240_000
ALGORITHM = "HS256"


def hash_password(password: str, iterations: int = PBKDF2_ITERATIONS) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), iterations).hex()
    return f"pbkdf2_sha256${iterations}${salt}${digest}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        scheme, iters, salt, digest = stored.split("$")
        if scheme != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iters)).hex()
        return hmac.compare_digest(candidate, digest)
    except (ValueError, TypeError):
        return False


@lru_cache(maxsize=1)
def _dummy_hash() -> str:
    return hash_password("dummy-password-for-timing", PBKDF2_ITERATIONS)


def verify_password_or_dummy(password: str, stored: str | None) -> bool:
    """Spend comparable time for unknown users to limit user enumeration."""
    if stored is None:
        verify_password(password, _dummy_hash())
        return False
    return verify_password(password, stored)


class WsTicketStore:
    """Thread-safe single-use short-lived WebSocket authentication tickets (avoids long-lived JWT in WS query strings)."""

    def __init__(self) -> None:
        self._tickets: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()

    def _prune_locked(self, now: float) -> None:
        expired = [k for k, (_, exp) in self._tickets.items() if exp <= now]
        for k in expired:
            del self._tickets[k]

    def issue(self, user_id: str, ttl_seconds: int = 30) -> tuple[str, datetime]:
        ticket = secrets.token_urlsafe(32)
        now = time.monotonic()
        with self._lock:
            self._prune_locked(now)
            self._tickets[ticket] = (user_id, now + ttl_seconds)
        expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)
        return ticket, expires_at

    def consume(self, ticket: str) -> str | None:
        if not ticket:
            return None
        now = time.monotonic()
        with self._lock:
            self._prune_locked(now)
            entry = self._tickets.pop(ticket, None)
        if entry is None:
            return None
        user_id, exp = entry
        return user_id if exp > now else None

    def reset(self) -> None:
        with self._lock:
            self._tickets.clear()


ws_tickets = WsTicketStore()


def authenticate_ws_ticket(db: Session, ticket: str) -> User | None:
    user_id = ws_tickets.consume(ticket)
    if not user_id:
        return None
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        return None
    return user


def create_access_token(user: User) -> tuple[str, datetime]:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=settings.access_token_minutes)
    # The role is deliberately NOT in the token: it is always read from the users table.
    claims = {"sub": user.id, "jti": uuid.uuid4().hex, "iat": int(now.timestamp()), "exp": int(exp.timestamp())}
    return jwt.encode(claims, settings.secret_key, algorithm=ALGORITHM), exp


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM], options={"require": ["exp", "sub", "jti"]})
    except jwt.PyJWTError:
        raise ApiError("UNAUTHENTICATED", "Invalid or expired credentials.", 401)


def authenticate_token(db: Session, token: str) -> tuple[User, dict]:
    claims = decode_token(token)
    if db.get(RevokedToken, claims["jti"]) is not None:
        raise ApiError("UNAUTHENTICATED", "Session has been ended.", 401)
    user = db.get(User, claims["sub"])
    if user is None or not user.is_active:
        raise ApiError("UNAUTHENTICATED", "Invalid or expired credentials.", 401)
    return user, claims


def _bearer(request: Request) -> str:
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise ApiError("UNAUTHENTICATED", "Authentication required.", 401)
    return token.strip()


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    user, claims = authenticate_token(db, _bearer(request))
    request.state.user = user
    request.state.token_claims = claims
    return user
