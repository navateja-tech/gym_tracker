from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_session, get_current_user
from app.core.config import get_settings
from app.core.security import (
    generate_opaque_token,
    hash_password,
    hash_token,
    login_rate_limiter,
    register_rate_limiter,
    reset_rate_limiter,
    verify_password,
)
from app.database.session import get_db
from app.models.user import AuthSession, PasswordResetToken, User, UserPreferences
from app.schemas.auth import (
    AuthStatusResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UserOut,
    UserPreferencesOut,
    UserPreferencesUpdate,
)
from app.services.email_service import send_password_reset_email

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])


def _set_session_cookie(response: Response, raw_token: str, remember_me: bool) -> None:
    settings = get_settings()
    max_age = (settings.REMEMBER_ME_TTL_DAYS if remember_me else settings.SESSION_TTL_DAYS) * 86400
    response.set_cookie(
        key=settings.SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=settings.COOKIE_SECURE or settings.is_production,
        samesite=settings.COOKIE_SAMESITE,  # type: ignore[arg-type]
        max_age=max_age if remember_me else None,
        path="/",
    )


def _create_session(db: Session, user: User, request: Request, remember_me: bool) -> str:
    settings = get_settings()
    raw_token = generate_opaque_token(32)
    ttl = settings.REMEMBER_ME_TTL_DAYS if remember_me else settings.SESSION_TTL_DAYS
    now = datetime.now(timezone.utc)
    auth_session = AuthSession(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        user_agent=request.headers.get("User-Agent"),
        ip_address=request.client.host if request.client else None,
        remember_me=remember_me,
        expires_at=now + timedelta(days=ttl),
        last_seen_at=now,
    )
    db.add(auth_session)
    db.commit()
    return raw_token


def _user_response(db: Session, user: User) -> AuthStatusResponse:
    settings = get_settings()
    prefs = db.get(UserPreferences, user.id)
    user_out = UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        timezone=user.timezone,
        created_at=user.created_at,
        preferences=UserPreferencesOut.model_validate(prefs) if prefs else None,
    )
    return AuthStatusResponse(
        user=user_out,
        registration_enabled=settings.ALLOW_REGISTRATION,
        email_reset_enabled=settings.email_configured,
    )


@router.get("/config")
def auth_config() -> dict:
    settings = get_settings()
    return {
        "registration_enabled": settings.ALLOW_REGISTRATION,
        "email_reset_enabled": settings.email_configured,
    }


@router.post("/register", response_model=AuthStatusResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    settings = get_settings()
    if not settings.ALLOW_REGISTRATION:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="New account registration is disabled on this server.",
        )

    client_ip = request.client.host if request.client else "unknown"
    register_rate_limiter.check(f"reg:{client_ip}")

    email_norm = payload.email.lower().strip()
    existing = db.scalar(select(User).where(User.email == email_norm))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=email_norm,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        timezone=payload.timezone.strip() or "UTC",
    )
    db.add(user)
    db.flush()

    prefs = UserPreferences(user_id=user.id)
    db.add(prefs)
    db.commit()
    db.refresh(user)

    raw_token = _create_session(db, user, request, payload.remember_me)
    _set_session_cookie(response, raw_token, payload.remember_me)
    return _user_response(db, user)


@router.post("/login", response_model=AuthStatusResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    email_norm = payload.email.lower().strip()
    login_rate_limiter.check(f"login:{client_ip}:{email_norm}")

    user = db.scalar(select(User).where(User.email == email_norm))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled.")

    login_rate_limiter.reset(f"login:{client_ip}:{email_norm}")
    raw_token = _create_session(db, user, request, payload.remember_me)
    _set_session_cookie(response, raw_token, payload.remember_me)
    return _user_response(db, user)


@router.post("/logout")
def logout(
    response: Response,
    auth_session: AuthSession = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    auth_session.revoked_at = datetime.now(timezone.utc)
    db.commit()
    response.delete_cookie(key=settings.SESSION_COOKIE_NAME, path="/")
    return {"status": "logged_out"}


@router.get("/me", response_model=AuthStatusResponse)
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _user_response(db, current_user)


@router.patch("/preferences", response_model=UserPreferencesOut)
def update_preferences(
    payload: UserPreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = db.get(UserPreferences, current_user.id)
    if not prefs:
        prefs = UserPreferences(user_id=current_user.id)
        db.add(prefs)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(prefs, field, value)
    prefs.version += 1
    db.commit()
    db.refresh(prefs)
    return UserPreferencesOut.model_validate(prefs)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"status": "password_updated"}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    if not settings.email_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Password reset email delivery is not configured on this server.",
        )
    client_ip = request.client.host if request.client else "unknown"
    reset_rate_limiter.check(f"reset:{client_ip}")

    email_norm = payload.email.lower().strip()
    user = db.scalar(select(User).where(User.email == email_norm))
    if user:
        raw_token = generate_opaque_token(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
            )
        )
        db.commit()
        reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={raw_token}"
        send_password_reset_email(user.email, reset_url)

    return {"status": "ok", "message": "If that account exists, a password reset link has been sent."}


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    token_hash = hash_token(payload.token)
    row = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used_at.is_(None),
        )
    )
    now = datetime.now(timezone.utc)
    if not row:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or used reset token.")
    expires = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=timezone.utc)
    if expires <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token has expired.")

    user = db.get(User, row.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.password_hash = hash_password(payload.new_password)
    row.used_at = now
    # Revoke active sessions on password reset
    sessions = db.scalars(
        select(AuthSession).where(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
    ).all()
    for s in sessions:
        s.revoked_at = now
    db.commit()
    return {"status": "password_reset"}
