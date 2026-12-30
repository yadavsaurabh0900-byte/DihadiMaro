from typing import Optional

from fastapi import Depends, Header
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.entities import User
from app.models.enums import UserRole, UserStatus

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise AppError(401, "AUTH_REQUIRED", "Please log in to continue.")
    try:
        payload = decode_access_token(credentials.credentials)
    except Exception:
        raise AppError(401, "INVALID_TOKEN", "Your session has expired. Please log in again.")

    if payload.get("type") != "access" or not payload.get("sub"):
        raise AppError(401, "INVALID_TOKEN", "Invalid authentication token.")

    user = db.query(User).filter(User.id == payload["sub"]).first()
    if not user:
        raise AppError(401, "USER_NOT_FOUND", "Account not found. Please log in again.")
    if user.status == UserStatus.SUSPENDED:
        raise AppError(403, "ACCOUNT_SUSPENDED", "Your account has been suspended. Contact support for help.")
    if user.status == UserStatus.DELETED:
        raise AppError(401, "ACCOUNT_DELETED", "This account has been deleted.")
    return user


def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if not credentials or not credentials.credentials:
        return None
    try:
        return get_current_user(credentials, db)
    except AppError:
        return None


def require_worker(user: User = Depends(get_current_user)) -> User:
    if user.role != UserRole.WORKER:
        raise AppError(403, "WORKER_ONLY", "This action is only available to Majdoor accounts.")
    return user


def require_hirer(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    if user.role != UserRole.HIRER:
        raise AppError(403, "HIRER_ONLY", "This action is only available to Hirer accounts.")
    if not user.hirer_profile:
        from app.models.entities import HirerProfile
        from app.models.enums import HirerType
        fallback_name = (user.worker_profile.display_name if user.worker_profile else None) or "New Hirer"
        fallback_area = (user.worker_profile.service_area if user.worker_profile else None) or ""
        hp = HirerProfile(
            user_id=user.id,
            display_name=fallback_name,
            hirer_type=HirerType.INDIVIDUAL,
            service_area=fallback_area,
            email=user.email,
            email_verified=bool(user.email),
        )
        db.add(hp)
        db.commit()
        db.refresh(user)
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != UserRole.ADMIN:
        raise AppError(403, "ADMIN_ONLY", "Administrator access is required.")
    return user


def get_idempotency_key(x_idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key")) -> Optional[str]:
    if not x_idempotency_key:
        return None
    return x_idempotency_key.strip()[:128] or None
