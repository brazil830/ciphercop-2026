from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import (
    create_access_token,
    get_current_user,
    verify_password_or_dummy,
    ws_tickets,
)
from app.core.middleware import rate_limit_auth
from app.infrastructure.database.models import RevokedToken, User
from app.infrastructure.database.session import get_db
from app.schemas.common import iso
from app.schemas.requests import LoginRequest
from app.schemas.serializers import user_out
from app.core.errors import ApiError
from app.services.audit import write_audit

router = APIRouter()


@router.post("/auth/session", dependencies=[Depends(rate_limit_auth)])
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    rid = request.state.request_id
    user = db.scalar(select(User).where(User.external_subject == body.username))
    ok = verify_password_or_dummy(body.password, user.password_hash if user else None)
    if user is None or not ok or not user.is_active:
        write_audit(db, action="auth.login", result="denied", actor=user.id if user else None, correlation_id=rid,
                    reason="invalid credentials", metadata={"username": body.username[:64]})
        db.commit()
        raise ApiError("UNAUTHENTICATED", "Invalid username or password.", 401)
    token, exp = create_access_token(user)
    write_audit(db, action="auth.login", result="success", actor=user, target_type="user", target_id=user.id, correlation_id=rid)
    db.commit()
    return {"access_token": token, "token_type": "bearer", "expires_at": iso(exp), "user": user_out(user)}


@router.delete("/auth/session", status_code=204)
def logout(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    claims = request.state.token_claims
    db.merge(RevokedToken(jti=claims["jti"], expires_at=datetime.fromtimestamp(claims["exp"], timezone.utc)))
    write_audit(db, action="auth.logout", result="success", actor=user, target_type="user", target_id=user.id,
                correlation_id=request.state.request_id)
    db.commit()
    return Response(status_code=204)


@router.get("/users/me")
def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.post("/auth/ws-ticket")
def issue_ws_ticket(user: User = Depends(get_current_user)):
    ticket, exp = ws_tickets.issue(user.id, ttl_seconds=30)
    return {"ticket": ticket, "expires_at": iso(exp), "ttl_seconds": 30}
