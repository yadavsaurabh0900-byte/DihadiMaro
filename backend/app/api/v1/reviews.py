from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.errors import AppError
from app.core.rate_limit import rate_limiter
from app.db.session import get_db
from app.models.entities import Booking, Review, User
from app.models.enums import ALLOWED_REVIEW_TAGS, BookingStatus, ReviewModerationStatus, UserRole
from app.schemas.api import ReviewCreateIn
from app.services.helpers import display_name_for_user, notify, write_audit
from app.services.ratings import get_rating_summary, invalidate_rating_cache

router = APIRouter(tags=["Reviews"])

REVIEW_EDIT_WINDOW = timedelta(hours=24)


def _is_within_edit_window(created_at: datetime | None) -> bool:
    if not created_at:
        return False
    now = datetime.now(timezone.utc)
    ts = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
    return (now - ts) <= REVIEW_EDIT_WINDOW


def _serialize_review(db: Session, rev: Review) -> dict:
    reviewer = db.query(User).filter(User.id == rev.reviewer_id).first()
    return {
        "id": rev.id,
        "booking_id": rev.booking_id,
        "reviewer_id": rev.reviewer_id,
        "reviewer_name": display_name_for_user(reviewer) if reviewer else "User",
        "reviewee_id": rev.reviewee_id,
        "rating": rev.rating,
        "tags": rev.tags or [],
        "comment": rev.comment or "",
        "moderation_status": rev.moderation_status.value,
        "created_at": rev.created_at.isoformat() if rev.created_at else None,
        "can_edit": _is_within_edit_window(rev.created_at),
        "can_delete": True,
    }


@router.post("/bookings/{booking_id}/reviews", status_code=201)
def create_review(
    booking_id: str,
    payload: ReviewCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rate_limiter.check(f"review:{user.id}", 20, 3600)
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can submit a rating.")
    if booking.status != BookingStatus.COMPLETED:
        raise AppError(409, "BOOKING_NOT_COMPLETED", "Ratings can only be submitted after the job is marked completed.")

    clean_tags = [t for t in payload.tags if t in ALLOWED_REVIEW_TAGS]
    reviewee_id = booking.hirer_id if user.id == booking.worker_id else booking.worker_id

    existing = (
        db.query(Review)
        .filter(Review.booking_id == booking.id, Review.reviewer_id == user.id)
        .first()
    )
    if existing:
        raise AppError(409, "DUPLICATE_REVIEW", "You have already rated this booking.")

    rev = Review(
        booking_id=booking.id,
        reviewer_id=user.id,
        reviewee_id=reviewee_id,
        rating=payload.rating,
        tags=clean_tags,
        comment=(payload.comment or "").strip() or None,
        moderation_status=ReviewModerationStatus.VISIBLE,
    )
    db.add(rev)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_REVIEW", "You have already rated this booking.")

    notify(
        db,
        reviewee_id,
        "NEW_REVIEW",
        "New Kaam Ki Rating received",
        f"You received a {payload.rating}-star rating for a completed job.",
        {"booking_id": booking.id, "review_id": rev.id},
    )
    write_audit(db, user.id, "REVIEW_CREATED", "REVIEW", rev.id, {"rating": rev.rating})
    db.commit()
    invalidate_rating_cache(reviewee_id)
    return _serialize_review(db, rev)


@router.get("/bookings/{booking_id}/my-review")
def get_my_review(
    booking_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can view this review.")
    rev = (
        db.query(Review)
        .filter(Review.booking_id == booking.id, Review.reviewer_id == user.id)
        .first()
    )
    if not rev:
        raise AppError(404, "REVIEW_NOT_FOUND", "You have not submitted a review for this booking.")
    return _serialize_review(db, rev)


@router.patch("/bookings/{booking_id}/reviews")
def update_review(
    booking_id: str,
    payload: ReviewCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can edit this review.")
    rev = (
        db.query(Review)
        .filter(Review.booking_id == booking.id, Review.reviewer_id == user.id)
        .first()
    )
    if not rev:
        raise AppError(404, "REVIEW_NOT_FOUND", "Review not found.")
    if not _is_within_edit_window(rev.created_at):
        raise AppError(403, "REVIEW_EDIT_WINDOW_EXPIRED", "Reviews can only be edited within 24 hours of submission.")

    clean_tags = [t for t in payload.tags if t in ALLOWED_REVIEW_TAGS]
    rev.rating = payload.rating
    rev.tags = clean_tags
    rev.comment = (payload.comment or "").strip() or None
    write_audit(db, user.id, "REVIEW_UPDATED", "REVIEW", rev.id, {"rating": rev.rating})
    db.commit()
    db.refresh(rev)
    invalidate_rating_cache(rev.reviewee_id)
    return _serialize_review(db, rev)


@router.delete("/bookings/{booking_id}/reviews")
def delete_review(
    booking_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can delete this review.")
    rev = (
        db.query(Review)
        .filter(Review.booking_id == booking.id, Review.reviewer_id == user.id)
        .first()
    )
    if not rev:
        raise AppError(404, "REVIEW_NOT_FOUND", "Review not found.")

    reviewee_id = rev.reviewee_id
    rev_id = rev.id
    db.delete(rev)
    write_audit(db, user.id, "REVIEW_DELETED", "REVIEW", rev_id, {"booking_id": booking.id})
    db.commit()
    invalidate_rating_cache(reviewee_id)
    return {"deleted": True, "booking_id": booking.id}


def _list_reviews_for(db: Session, target_id: str, role_label: str, page: int, page_size: int) -> dict:
    summary = get_rating_summary(db, target_id, role_label=role_label)
    role_filter = Booking.worker_id == target_id if role_label == "worker" else Booking.hirer_id == target_id
    reviewer_filter = Review.reviewer_id == Booking.hirer_id if role_label == "worker" else Review.reviewer_id == Booking.worker_id
    q = (
        db.query(Review)
        .join(Booking, Booking.id == Review.booking_id)
        .filter(
            Review.reviewee_id == target_id,
            role_filter,
            reviewer_filter,
            Booking.worker_id != Booking.hirer_id,
            Review.moderation_status == ReviewModerationStatus.VISIBLE,
        )
        .order_by(Review.created_at.desc())
    )
    total = q.count()
    items = q.offset((page - 1) * page_size).limit(page_size).all()
    return {
        "summary": summary,
        "allowed_tags": ALLOWED_REVIEW_TAGS,
        "items": [_serialize_review(db, r) for r in items],
        "total": total,
        "page": page,
        "page_size": page_size,
        "has_more": page * page_size < total,
    }


@router.get("/workers/{worker_id}/reviews")
def list_worker_reviews(
    worker_id: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    worker = db.query(User).filter(User.id == worker_id).first()
    if not worker:
        raise AppError(404, "WORKER_NOT_FOUND", "Worker not found.")
    return _list_reviews_for(db, worker_id, "worker", page, page_size)


@router.get("/hirers/{hirer_id}/reviews")
def list_hirer_reviews(
    hirer_id: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    hirer = db.query(User).filter(User.id == hirer_id).first()
    if not hirer:
        raise AppError(404, "HIRER_NOT_FOUND", "Hirer not found.")
    return _list_reviews_for(db, hirer_id, "hirer", page, page_size)
