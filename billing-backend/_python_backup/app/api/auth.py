from datetime import timezone

import jwt
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import Ctx, get_ctx
from app.core.exceptions import bad_request, forbidden, unauthorized
from app.core.security import create_access_token, create_refresh_token, decode_token, hash_password, verify_password
from app.models import Business, RefreshToken, User
from app.models.base import utcnow
from app.models.user import Role
from app.schemas.auth import ChangePasswordIn, LoginIn, MeOut, RefreshIn, TokenOut
from app.schemas.common import Message
from app.services import audit

router = APIRouter(prefix="/auth", tags=["auth"])

# constant-time-ish dummy hash so unknown emails take similar time
_DUMMY_HASH = hash_password("dummy-password-for-timing")


def _issue(db: Session, user: User) -> TokenOut:
    access = create_access_token(user.id, user.role, user.business_id)
    refresh, jti, exp = create_refresh_token(user.id)
    db.add(RefreshToken(user_id=user.id, jti=jti, expires_at=exp))
    db.commit()
    return TokenOut(access_token=access, refresh_token=refresh,
                    expires_in=get_settings().ACCESS_TOKEN_EXPIRE_MINUTES * 60)


def _check_login_allowed(db: Session, user: User) -> None:
    if not user.is_active:
        raise unauthorized("Invalid credentials")
    if user.role != Role.SUPER_ADMIN:
        b = db.get(Business, user.business_id)
        if b is None or not b.is_active:
            raise forbidden("Business is deactivated", code="business_inactive")


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.strip().lower()))
    if user is None:
        verify_password(data.password, _DUMMY_HASH)
        raise unauthorized("Invalid credentials")
    if not verify_password(data.password, user.password_hash):
        raise unauthorized("Invalid credentials")
    _check_login_allowed(db, user)
    user.last_login_at = utcnow()
    audit.record(db, user, "auth.login", "user", user.id)
    return _issue(db, user)


@router.post("/refresh", response_model=TokenOut)
def refresh(data: RefreshIn, db: Session = Depends(get_db)):
    """Rotates the refresh token: the presented token is revoked and a new pair is issued."""
    try:
        payload = decode_token(data.refresh_token, "refresh")
    except jwt.PyJWTError:
        raise unauthorized("Invalid or expired refresh token")
    rt = db.scalar(select(RefreshToken).where(RefreshToken.jti == payload.get("jti")).with_for_update())
    if rt is None or str(rt.user_id) != payload.get("sub"):
        raise unauthorized("Invalid refresh token")
    if rt.revoked:
        # reuse of a rotated token: revoke every session of this user
        for t in db.scalars(select(RefreshToken).where(RefreshToken.user_id == rt.user_id, RefreshToken.revoked.is_(False))):
            t.revoked = True
        db.commit()
        raise unauthorized("Refresh token already used")
    exp = rt.expires_at if rt.expires_at.tzinfo else rt.expires_at.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        raise unauthorized("Refresh token expired")
    user = db.get(User, rt.user_id)
    if user is None:
        raise unauthorized("Invalid refresh token")
    _check_login_allowed(db, user)
    rt.revoked = True
    return _issue(db, user)


@router.post("/logout", response_model=Message)
def logout(data: RefreshIn, db: Session = Depends(get_db)):
    try:
        payload = decode_token(data.refresh_token, "refresh")
    except jwt.PyJWTError:
        return Message(message="Logged out")
    rt = db.scalar(select(RefreshToken).where(RefreshToken.jti == payload.get("jti")))
    if rt is not None:
        rt.revoked = True
        db.commit()
    return Message(message="Logged out")


@router.get("/me", response_model=MeOut)
def me(ctx: Ctx = Depends(get_ctx)):
    out = MeOut.model_validate(ctx.user)
    if ctx.business is not None:
        out.enabled_modules = list(ctx.business.enabled_modules or [])
        out.business_type = ctx.business.business_type
    return out


@router.post("/change-password", response_model=Message)
def change_password(data: ChangePasswordIn, ctx: Ctx = Depends(get_ctx)):
    if not verify_password(data.current_password, ctx.user.password_hash):
        raise bad_request("invalid_password", "Current password is incorrect")
    ctx.user.password_hash = hash_password(data.new_password)
    for t in ctx.db.scalars(select(RefreshToken).where(RefreshToken.user_id == ctx.user.id, RefreshToken.revoked.is_(False))):
        t.revoked = True
    audit.record(ctx.db, ctx.user, "auth.password_changed", "user", ctx.user.id)
    ctx.db.commit()
    return Message(message="Password changed; other sessions have been signed out")
