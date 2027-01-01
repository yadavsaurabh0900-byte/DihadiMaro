from datetime import timedelta

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import rate_limiter
from app.core.security import (
    create_access_token,
    generate_otp_code,
    generate_refresh_token,
    hash_otp,
    hash_token,
    utcnow,
    verify_otp_hash,
    verify_secret,
)
from app.db.session import get_db
from app.models.entities import HirerProfile, OtpChallenge, RefreshSession, User, WorkerProfile
from app.models.enums import HirerType, UserRole, UserStatus
from app.schemas.api import AdminLoginIn, GoogleAuthIn, OtpRequestIn, OtpVerifyIn, RefreshIn
from app.services.helpers import normalize_indian_phone, write_audit
from app.services.otp_sender import send_email_otp, send_sms_otp
from app.services.serializers import serialize_user_me

router = APIRouter(prefix="/auth", tags=["Auth"])
_google_http = httpx.Client(timeout=8.0)


def _issue_session(db: Session, user: User) -> dict:
    settings = get_settings()
    raw_refresh = generate_refresh_token()
    db.add(
        RefreshSession(
            user_id=user.id,
            token_hash=hash_token(raw_refresh),
            expires_at=utcnow() + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    user.last_login = utcnow()
    access = create_access_token(user.id, user.role.value)
    return {
        "access_token": access,
        "refresh_token": raw_refresh,
        "token_type": "bearer",
        "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": serialize_user_me(db, user),
    }


def _normalize_email(raw: str) -> str:
    """Validate and normalize email address. Phone OTP login is disabled."""
    import re
    val = (raw or "").strip().lower()
    if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$", val):
        raise ValueError("Please enter a valid email address (e.g. name@gmail.com).")
    return val


@router.post("/otp/request")
def request_otp(payload: OtpRequestIn, request: Request, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    settings = get_settings()
    raw_id = payload.identifier or payload.phone or ""
    try:
        email = _normalize_email(raw_id)
    except ValueError as exc:
        raise AppError(400, "INVALID_EMAIL", str(exc))

    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check(f"otp_ip:{client_ip}", settings.OTP_RATE_LIMIT_PER_HOUR * 3, 3600)
    rate_limiter.check(f"otp_id:{email}", settings.OTP_RATE_LIMIT_PER_HOUR, 3600)

    existing = db.query(User).filter(User.email == email).first()

    if existing and existing.status == UserStatus.SUSPENDED:
        raise AppError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact support.")
    if existing and existing.role == UserRole.ADMIN:
        raise AppError(403, "ADMIN_USE_PASSWORD", "Please use the Admin Console sign-in.")

    code = generate_otp_code()
    smtp_configured = bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)
    if smtp_configured:
        background_tasks.add_task(send_email_otp, email, code)
        sent_real = True
    else:
        sent_real = send_email_otp(email, code)

    challenge = OtpChallenge(
        phone=email,
        otp_hash=hash_otp(email, code),
        max_attempts=settings.OTP_MAX_ATTEMPTS,
        expires_at=utcnow() + timedelta(seconds=settings.OTP_EXPIRE_SECONDS),
    )
    db.add(challenge)
    db.commit()
    db.refresh(challenge)

    resp = {
        "challenge_id": challenge.id,
        "identifier": email,
        "identifier_type": "email",
        "delivery": "real" if sent_real else "dev_fallback",
        "expires_in": settings.OTP_EXPIRE_SECONDS,
        "resend_after": settings.OTP_RESEND_SECONDS,
        "is_existing_user": existing is not None and existing.status != UserStatus.DELETED,
        "existing_role": existing.role.value if (existing and existing.status != UserStatus.DELETED) else None,
        "message": (
            f"OTP sent to {email}."
            if sent_real
            else "SMTP not configured in .env yet — use the OTP shown below."
        ),
    }
    if not sent_real and settings.DEV_OTP_ECHO and not settings.is_production:
        resp["dev_otp"] = code
    return resp


@router.post("/otp/verify")
def verify_otp(payload: OtpVerifyIn, db: Session = Depends(get_db)):
    raw_id = payload.identifier or payload.phone or ""
    try:
        email = _normalize_email(raw_id)
    except ValueError as exc:
        raise AppError(400, "INVALID_EMAIL", str(exc))

    challenge = (
        db.query(OtpChallenge)
        .filter(OtpChallenge.id == payload.challenge_id, OtpChallenge.phone == email)
        .first()
    )
    if not challenge:
        raise AppError(400, "OTP_NOT_FOUND", "OTP request not found. Please request a new OTP.")
    if challenge.consumed:
        raise AppError(400, "OTP_ALREADY_USED", "This OTP has already been used. Request a new one.")

    expires_at = challenge.expires_at
    if expires_at.tzinfo is None:
        from datetime import timezone
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < utcnow():
        raise AppError(400, "OTP_EXPIRED", "OTP has expired. Please tap Resend OTP.")

    if challenge.attempts >= challenge.max_attempts:
        raise AppError(429, "OTP_MAX_ATTEMPTS", "Too many wrong attempts. Please request a new OTP.")

    if not verify_otp_hash(email, payload.code.strip(), challenge.otp_hash):
        challenge.attempts += 1
        db.commit()
        remaining = max(0, challenge.max_attempts - challenge.attempts)
        raise AppError(400, "INVALID_OTP", f"Incorrect OTP. {remaining} attempt(s) left.")

    challenge.consumed = True
    user = db.query(User).filter(User.email == email).first()

    if user and user.status == UserStatus.SUSPENDED:
        raise AppError(403, "ACCOUNT_SUSPENDED", "Your account is suspended. Contact support.")

    if user and user.status == UserStatus.ACTIVE:
        if user.role == UserRole.ADMIN:
            raise AppError(403, "ADMIN_USE_PASSWORD", "Please use the Admin Console sign-in.")
        if payload.role in (UserRole.WORKER, UserRole.HIRER) and user.role != payload.role:
            user.role = payload.role
            if payload.role == UserRole.HIRER and not user.hirer_profile:
                existing_name = user.worker_profile.display_name if user.worker_profile else "New Hirer"
                existing_area = user.worker_profile.service_area if user.worker_profile else ""
                db.add(
                    HirerProfile(
                        user_id=user.id,
                        display_name=(payload.display_name or existing_name).strip(),
                        hirer_type=payload.hirer_type or HirerType.INDIVIDUAL,
                        service_area=(payload.service_area or existing_area).strip(),
                        email=email,
                        email_verified=True,
                    )
                )
            elif payload.role == UserRole.WORKER and not user.worker_profile:
                existing_name = user.hirer_profile.display_name if user.hirer_profile else "New Majdoor"
                existing_area = user.hirer_profile.service_area if user.hirer_profile else ""
                db.add(
                    WorkerProfile(
                        user_id=user.id,
                        display_name=(payload.display_name or existing_name).strip(),
                        service_area=(payload.service_area or existing_area).strip(),
                        email=email,
                        email_verified=True,
                        languages=["Hindi"],
                    )
                )
            db.flush()
            db.refresh(user)
        session = _issue_session(db, user)
        db.commit()
        return session

    if payload.role not in (UserRole.WORKER, UserRole.HIRER):
        raise AppError(400, "ROLE_REQUIRED", "Please choose Majdoor or Hirer to register.")

    if payload.role == UserRole.HIRER and payload.hirer_type not in (HirerType.INDIVIDUAL, HirerType.CONTRACTOR):
        payload.hirer_type = HirerType.INDIVIDUAL

    if user and user.status == UserStatus.DELETED:
        raise AppError(409, "ACCOUNT_DELETED", "This account was recently deleted. Contact support to restore.")

    user = User(
        phone=None,
        email=email,
        phone_verified=False,
        role=payload.role,
        status=UserStatus.ACTIVE,
    )
    db.add(user)
    db.flush()

    clean_name = (payload.display_name or "").strip()
    clean_area = (payload.service_area or "").strip()

    if payload.role == UserRole.WORKER:
        db.add(
            WorkerProfile(
                user_id=user.id,
                display_name=clean_name or "New Majdoor",
                service_area=clean_area,
                area_lat=payload.area_lat,
                area_lng=payload.area_lng,
                email=email,
                email_verified=True,
                languages=["Hindi"],
            )
        )
    else:
        db.add(
            HirerProfile(
                user_id=user.id,
                display_name=clean_name or "New Hirer",
                hirer_type=payload.hirer_type,
                service_area=clean_area,
                area_lat=payload.area_lat,
                area_lng=payload.area_lng,
                email=email,
                email_verified=True,
            )
        )

    write_audit(db, user.id, "USER_REGISTERED", "USER", user.id, {"role": payload.role.value})
    session = _issue_session(db, user)
    db.commit()
    db.refresh(user)
    session["user"] = serialize_user_me(db, user)
    return session


@router.post("/google")
def google_sign_in(payload: GoogleAuthIn, db: Session = Depends(get_db)):
    """Verify Google Identity Services ID token and sign in / register user."""
    settings = get_settings()
    try:
        resp = _google_http.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": payload.id_token},
        )
    except Exception:
        raise AppError(502, "GOOGLE_VERIFY_FAILED", "Could not reach Google verification service.")

    if resp.status_code != 200:
        raise AppError(401, "INVALID_GOOGLE_TOKEN", "Google token is invalid or expired.")

    info = resp.json()
    if settings.GOOGLE_CLIENT_ID:
        allowed_ids = {cid.strip() for cid in settings.GOOGLE_CLIENT_ID.split(",") if cid.strip()}
        if info.get("aud") not in allowed_ids:
            raise AppError(401, "GOOGLE_CLIENT_MISMATCH", "Google token does not belong to this app.")
    if str(info.get("email_verified")).lower() != "true" or not info.get("email"):
        raise AppError(400, "GOOGLE_EMAIL_UNVERIFIED", "Your Google email must be verified.")

    email = info["email"].strip().lower()
    google_name = (info.get("name") or payload.display_name or "DihadiMaro User").strip()
    google_pic = info.get("picture")

    user = db.query(User).filter(User.email == email).first()
    if user and user.status == UserStatus.SUSPENDED:
        raise AppError(403, "ACCOUNT_SUSPENDED", "Your account is suspended. Contact support.")
    if user and user.status == UserStatus.ACTIVE:
        if google_pic:
            if user.worker_profile and not user.worker_profile.photo_url:
                user.worker_profile.photo_url = google_pic
            if user.hirer_profile and not user.hirer_profile.photo_url:
                user.hirer_profile.photo_url = google_pic
        if payload.role in (UserRole.WORKER, UserRole.HIRER) and user.role != payload.role:
            user.role = payload.role
            if payload.role == UserRole.HIRER and not user.hirer_profile:
                db.add(
                    HirerProfile(
                        user_id=user.id,
                        display_name=(user.worker_profile.display_name if user.worker_profile else google_name),
                        hirer_type=HirerType.INDIVIDUAL,
                        photo_url=google_pic,
                        service_area=(user.worker_profile.service_area if user.worker_profile else ""),
                        email=email,
                        email_verified=True,
                    )
                )
            elif payload.role == UserRole.WORKER and not user.worker_profile:
                db.add(
                    WorkerProfile(
                        user_id=user.id,
                        display_name=(user.hirer_profile.display_name if user.hirer_profile else google_name),
                        photo_url=google_pic,
                        service_area=(user.hirer_profile.service_area if user.hirer_profile else ""),
                        email=email,
                        email_verified=True,
                        languages=["Hindi"],
                    )
                )
            db.flush()
            db.refresh(user)
        session = _issue_session(db, user)
        db.commit()
        return session

    role = payload.role if payload.role in (UserRole.WORKER, UserRole.HIRER) else UserRole.WORKER
    user = User(email=email, phone=None, phone_verified=False, role=role, status=UserStatus.ACTIVE)
    db.add(user)
    db.flush()

    if role == UserRole.WORKER:
        db.add(
            WorkerProfile(
                user_id=user.id,
                display_name=google_name,
                photo_url=google_pic,
                service_area=(payload.service_area or "").strip(),
                email=email,
                email_verified=True,
                languages=["Hindi"],
            )
        )
    else:
        db.add(
            HirerProfile(
                user_id=user.id,
                display_name=google_name,
                hirer_type=HirerType.INDIVIDUAL,
                photo_url=google_pic,
                service_area=(payload.service_area or "").strip(),
                email=email,
                email_verified=True,
            )
        )
    write_audit(db, user.id, "USER_GOOGLE_REGISTERED", "USER", user.id, {"role": role.value})
    session = _issue_session(db, user)
    db.commit()
    db.refresh(user)
    session["user"] = serialize_user_me(db, user)
    return session


@router.post("/refresh")
def refresh_session(payload: RefreshIn, db: Session = Depends(get_db)):
    hashed = hash_token(payload.refresh_token)
    sess = db.query(RefreshSession).filter(RefreshSession.token_hash == hashed, RefreshSession.revoked == False).first()
    if not sess:
        raise AppError(401, "INVALID_REFRESH_TOKEN", "Session expired. Please log in again.")
    expires_at = sess.expires_at
    if expires_at.tzinfo is None:
        from datetime import timezone
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < utcnow():
        sess.revoked = True
        db.commit()
        raise AppError(401, "REFRESH_TOKEN_EXPIRED", "Session expired. Please log in again.")

    user = db.query(User).filter(User.id == sess.user_id).first()
    if not user or user.status != UserStatus.ACTIVE:
        raise AppError(401, "ACCOUNT_UNAVAILABLE", "Account is unavailable.")

    sess.revoked = True
    new_session = _issue_session(db, user)
    db.commit()
    return new_session


@router.post("/logout")
def logout(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(RefreshSession).filter(
        RefreshSession.user_id == user.id,
        RefreshSession.revoked == False,
    ).update({"revoked": True})
    db.commit()
    return {"ok": True, "message": "Logged out successfully."}


@router.post("/admin/login")
def admin_login(payload: AdminLoginIn, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check(f"admin_login:{client_ip}", 15, 900)
    try:
        phone = normalize_indian_phone(payload.phone)
    except ValueError:
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid admin phone or password.")

    user = db.query(User).filter(User.phone == phone, User.role == UserRole.ADMIN).first()
    if not user or not user.password_hash or not verify_secret(payload.password, user.password_hash):
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid admin phone or password.")
    if user.status != UserStatus.ACTIVE:
        raise AppError(403, "ACCOUNT_SUSPENDED", "Admin account is inactive.")

    write_audit(db, user.id, "ADMIN_LOGIN", "USER", user.id, {"ip": client_ip})
    session = _issue_session(db, user)
    db.commit()
    return session
