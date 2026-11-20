import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone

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


_DUMMY_HASH = hash_password("dummy-password-for-timing", 1000)


def verify_password_or_dummy(password: str, stored: str | None) -> bool:
    """Spend comparable time for unknown users to limit user enumeration."""
    if stored is None:
        verify_password(password, _DUMMY_HASH)
        return False
    return verify_password(password, stored)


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
