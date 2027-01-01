from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_hirer
from app.core.errors import AppError
from app.core.security import generate_otp_code, hash_otp, utcnow, verify_otp_hash
from app.db.session import get_db
from app.models.entities import (
    HirerProfile,
    Notification,
    RefreshSession,
    User,
    WorkerProfile,
)
from app.models.enums import ProfileVisibility, UserRole, UserStatus
from app.schemas.api import DeleteAccountIn, EmailVerifyConfirmIn, HirerProfileUpdateIn, WorkerProfileUpdateIn
from app.services.helpers import normalize_indian_phone, write_audit
from app.services.otp_sender import send_email_otp
from app.services.ratings import get_rating_summary
from app.services.serializers import serialize_user_me

router = APIRouter(tags=["Profiles"])


@router.get("/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    unread = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.read_at.is_(None))
        .count()
    )
    data = serialize_user_me(db, user)
    data["unread_notifications"] = unread
    return data


@router.patch("/me")
def update_me(
    payload: WorkerProfileUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.preferred_locale is not None:
        user.preferred_locale = payload.preferred_locale
    if payload.notifications_enabled is not None:
        user.notifications_enabled = payload.notifications_enabled

    if user.role == UserRole.WORKER:
        wp = user.worker_profile
        if not wp:
            wp = WorkerProfile(user_id=user.id, display_name="New Majdoor", service_area="")
            db.add(wp)
        if payload.phone is not None and payload.phone.strip():
            try:
                user.phone = normalize_indian_phone(payload.phone)
            except ValueError as exc:
                raise AppError(400, "INVALID_PHONE", str(exc))
        if payload.display_name is not None:
            wp.display_name = payload.display_name.strip()
        if payload.photo_url is not None:
            wp.photo_url = payload.photo_url.strip() or None
        if payload.work_description is not None:
            wp.work_description = payload.work_description.strip()
        if payload.service_area is not None:
            wp.service_area = payload.service_area.strip()
        if payload.area_lat is not None:
            wp.area_lat = payload.area_lat
        if payload.area_lng is not None:
            wp.area_lng = payload.area_lng
        if payload.languages is not None:
            wp.languages = [lang.strip() for lang in payload.languages if lang.strip()][:6]
        if payload.experience_note is not None:
            wp.experience_note = payload.experience_note.strip()
        if payload.email is not None and payload.email != wp.email:
            wp.email = payload.email
            wp.email_verified = False
        if payload.profile_visibility is not None:
            wp.profile_visibility = payload.profile_visibility

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_PHONE", "This mobile number is already linked to another account.")
    db.refresh(user)
    return serialize_user_me(db, user)


@router.post("/hirer-profile/verify-email/request")
def request_hirer_email_verify(
    payload: dict,
    user: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    from app.core.config import get_settings
    from app.models.entities import OtpChallenge
    from datetime import timedelta
    import re

    email = (payload.get("email") or "").strip().lower()
    if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$", email):
        raise AppError(400, "INVALID_EMAIL", "Please enter a valid email address.")

    user.hirer_profile.email = email
    user.hirer_profile.email_verified = False
    code = generate_otp_code()
    ch = OtpChallenge(
        phone=f"email:{email}",
        otp_hash=hash_otp(f"email:{email}", code),
        expires_at=utcnow() + timedelta(minutes=10),
    )
    db.add(ch)
    db.commit()
    settings = get_settings()
    resp = {"ok": True, "email": email, "message": "Verification code sent to your email."}
    if settings.DEV_OTP_ECHO and not settings.is_production:
        resp["dev_code"] = code
    return resp


@router.post("/hirer-profile/verify-email/confirm")
def confirm_hirer_email_verify(
    payload: EmailVerifyConfirmIn,
    user: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    from app.models.entities import OtpChallenge

    email = payload.email.strip().lower()
    ch = (
        db.query(OtpChallenge)
        .filter(OtpChallenge.phone == f"email:{email}", OtpChallenge.consumed == False)
        .order_by(OtpChallenge.created_at.desc())
        .first()
    )
    if not ch or not verify_otp_hash(f"email:{email}", payload.code.strip(), ch.otp_hash):
        raise AppError(400, "INVALID_CODE", "Incorrect verification code.")
    ch.consumed = True
    user.hirer_profile.email = email
    user.hirer_profile.email_verified = True
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_PHONE", "This mobile number is already linked to another account.")
    db.refresh(user)
    return serialize_user_me(db, user)


@router.delete("/me")
def delete_my_account(
    payload: DeleteAccountIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role == UserRole.ADMIN:
        raise AppError(403, "ADMIN_CANNOT_SELF_DELETE", "Admin accounts cannot be deleted from here.")
    user.status = UserStatus.DELETED
    user.deleted_at = utcnow()
    user.notifications_enabled = False
    if user.worker_profile:
        user.worker_profile.profile_visibility = ProfileVisibility.HIDDEN
        user.worker_profile.display_name = "Deleted User"
        user.worker_profile.photo_url = None
        user.worker_profile.work_description = None
    if user.hirer_profile:
        user.hirer_profile.display_name = "Deleted Hirer"
        user.hirer_profile.photo_url = None
    db.query(RefreshSession).filter(RefreshSession.user_id == user.id).update({"revoked": True})
    write_audit(db, user.id, "ACCOUNT_DELETED", "USER", user.id, {"reason": payload.reason or ""})
    db.commit()
    return {"ok": True, "message": "Your account deletion request has been processed."}


@router.get("/hirer-profile")
def get_hirer_profile(user: User = Depends(require_hirer), db: Session = Depends(get_db)):
    hp = user.hirer_profile
    return {
        "user_id": user.id,
        "display_name": hp.display_name,
        "hirer_type": hp.hirer_type.value,
        "photo_url": hp.photo_url,
        "service_area": hp.service_area,
        "area_lat": hp.area_lat,
        "area_lng": hp.area_lng,
        "phone_verified": user.phone_verified,
        "rating_summary": get_rating_summary(db, user.id, role_label="hirer"),
    }


@router.patch("/hirer-profile")
def update_hirer_profile(
    payload: HirerProfileUpdateIn,
    user: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    hp: HirerProfile = user.hirer_profile
    if payload.phone is not None and payload.phone.strip():
        try:
            user.phone = normalize_indian_phone(payload.phone)
        except ValueError as exc:
            raise AppError(400, "INVALID_PHONE", str(exc))
    if payload.display_name is not None:
        hp.display_name = payload.display_name.strip()
    if payload.photo_url is not None:
        hp.photo_url = payload.photo_url.strip() or None
    if payload.service_area is not None:
        hp.service_area = payload.service_area.strip()
    if payload.area_lat is not None:
        hp.area_lat = payload.area_lat
    if payload.area_lng is not None:
        hp.area_lng = payload.area_lng
    if payload.email is not None and payload.email != hp.email:
        hp.email = payload.email
        hp.email_verified = False
    if payload.preferred_locale is not None:
        user.preferred_locale = payload.preferred_locale
    if payload.notifications_enabled is not None:
        user.notifications_enabled = payload.notifications_enabled
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_PHONE", "This mobile number is already linked to another account.")
    db.refresh(user)
    return serialize_user_me(db, user)


@router.post("/hirer-profile/verify-email/request")
def request_hirer_email_verify(
    payload: dict,
    user: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    from app.core.config import get_settings
    from app.models.entities import OtpChallenge
    from datetime import timedelta
    import re

    email = (payload.get("email") or "").strip().lower()
    if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$", email):
        raise AppError(400, "INVALID_EMAIL", "Please enter a valid email address.")

    user.hirer_profile.email = email
    user.hirer_profile.email_verified = False
    code = generate_otp_code()
    ch = OtpChallenge(
        phone=f"email:{email}",
        otp_hash=hash_otp(f"email:{email}", code),
        expires_at=utcnow() + timedelta(minutes=10),
    )
    db.add(ch)
    db.commit()
    settings = get_settings()
    resp = {"ok": True, "email": email, "message": "Verification code sent to your email."}
    if settings.DEV_OTP_ECHO and not settings.is_production:
        resp["dev_code"] = code
    return resp


@router.post("/hirer-profile/verify-email/confirm")
def confirm_hirer_email_verify(
    payload: EmailVerifyConfirmIn,
    user: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    from app.models.entities import OtpChallenge

    email = payload.email.strip().lower()
    ch = (
        db.query(OtpChallenge)
        .filter(OtpChallenge.phone == f"email:{email}", OtpChallenge.consumed == False)
        .order_by(OtpChallenge.created_at.desc())
        .first()
    )
    if not ch or not verify_otp_hash(f"email:{email}", payload.code.strip(), ch.otp_hash):
        raise AppError(400, "INVALID_CODE", "Incorrect verification code.")
    ch.consumed = True
    user.hirer_profile.email = email
    user.hirer_profile.email_verified = True
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_PHONE", "This mobile number is already linked to another account.")
    db.refresh(user)
    return serialize_user_me(db, user)


@router.get("/workers/{worker_id}/public")
def get_worker_public_profile(
    worker_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    worker = db.query(User).filter(User.id == worker_id).first()
    if not worker or worker.status != UserStatus.ACTIVE:
        raise AppError(404, "WORKER_NOT_FOUND", "Worker profile not found.")
    wp = worker.worker_profile
    # Privacy: NEVER expose worker phone or exact home address on public profile!
    from app.models.entities import Booking, Review
    from app.models.enums import ReviewModerationStatus
    from app.services.helpers import display_name_for_user

    recent_revs = (
        db.query(Review)
        .join(Booking, Booking.id == Review.booking_id)
        .filter(
            Review.reviewee_id == worker.id,
            Booking.worker_id == worker.id,
            Review.reviewer_id == Booking.hirer_id,
            Booking.hirer_id != Booking.worker_id,
            Review.moderation_status == ReviewModerationStatus.VISIBLE,
        )
        .order_by(Review.created_at.desc())
        .limit(5)
        .all()
    )
    reviews_out = []
    for r in recent_revs:
        rev_user = db.query(User).filter(User.id == r.reviewer_id).first()
        reviews_out.append({
            "id": r.id,
            "rating": r.rating,
            "tags": r.tags or [],
            "comment": r.comment or "",
            "reviewer_name": display_name_for_user(rev_user) if rev_user else "Hirer",
            "created_at": r.created_at.isoformat() if r.created_at else None,
        })

    return {
        "user_id": worker.id,
        "display_name": wp.display_name if wp else display_name_for_user(worker),
        "photo_url": wp.photo_url if wp else None,
        "phone_verified": worker.phone_verified,
        "phone_verification_label": "Phone Verified" if worker.phone_verified else "Unverified",
        "work_description": (wp.work_description or "") if wp else "",
        "service_area": (wp.service_area or "") if wp else "",
        "languages": (wp.languages or []) if wp else [],
        "experience_note": (wp.experience_note or "") if wp else "",
        "rating_summary": get_rating_summary(db, worker.id, role_label="worker"),
        "recent_reviews": reviews_out,
    }


@router.post("/profile/verify-email/request")
def request_any_email_verify(
    payload: dict,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.core.config import get_settings
    from app.models.entities import OtpChallenge
    from datetime import timedelta
    import re

    email = (payload.get("email") or "").strip().lower()
    if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$", email):
        raise AppError(400, "INVALID_EMAIL", "Please enter a valid email address.")

    if user.role == UserRole.HIRER and user.hirer_profile:
        user.hirer_profile.email = email
        user.hirer_profile.email_verified = False
    elif user.role == UserRole.WORKER and user.worker_profile:
        user.worker_profile.email = email
        user.worker_profile.email_verified = False

    settings = get_settings()
    code = generate_otp_code()
    smtp_configured = bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)
    if smtp_configured:
        background_tasks.add_task(send_email_otp, email, code)
        sent_real = True
    else:
        sent_real = send_email_otp(email, code)
    ch = OtpChallenge(
        phone=f"email:{user.id}:{email}",
        otp_hash=hash_otp(f"email:{user.id}:{email}", code),
        expires_at=utcnow() + timedelta(minutes=10),
    )
    db.add(ch)
    db.commit()
    resp = {
        "ok": True,
        "email": email,
        "delivery": "real" if sent_real else "dev_fallback",
        "message": f"Verification code sent to {email}." if sent_real else "SMTP not configured in .env yet — use the code shown below.",
    }
    if not sent_real and settings.DEV_OTP_ECHO and not settings.is_production:
        resp["dev_code"] = code
    return resp


@router.post("/profile/verify-email/confirm")
def confirm_any_email_verify(
    payload: EmailVerifyConfirmIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.models.entities import OtpChallenge

    email = payload.email.strip().lower()
    key = f"email:{user.id}:{email}"
    ch = (
        db.query(OtpChallenge)
        .filter(OtpChallenge.phone == key, OtpChallenge.consumed == False)
        .order_by(OtpChallenge.created_at.desc())
        .first()
    )
    if not ch or not verify_otp_hash(key, payload.code.strip(), ch.otp_hash):
        raise AppError(400, "INVALID_CODE", "Incorrect verification code.")
    ch.consumed = True
    other_with_email = db.query(User).filter(User.email == email, User.id != user.id).first()
    if not other_with_email:
        user.email = email
    if user.role == UserRole.HIRER and user.hirer_profile:
        user.hirer_profile.email = email
        user.hirer_profile.email_verified = True
    elif user.role == UserRole.WORKER and user.worker_profile:
        user.worker_profile.email = email
        user.worker_profile.email_verified = True
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_PHONE", "This mobile number is already linked to another account.")
    db.refresh(user)
    return serialize_user_me(db, user)
