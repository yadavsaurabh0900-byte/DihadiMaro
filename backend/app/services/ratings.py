from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.cache import app_cache
from app.core.config import get_settings
from app.models.entities import Booking, Review
from app.models.enums import BookingStatus, ReviewModerationStatus


def invalidate_rating_cache(user_id: str) -> None:
    app_cache.delete_prefix(f"rating:worker:{user_id}")
    app_cache.delete_prefix(f"rating:hirer:{user_id}")


def get_rating_summary(db: Session, user_id: str, role_label: str = "worker") -> dict:
    cache_key = f"rating:{role_label}:{user_id}"
    cached = app_cache.get(cache_key)
    if cached is not None:
        return cached
    settings = get_settings()
    role_filter = Booking.worker_id == user_id if role_label == "worker" else Booking.hirer_id == user_id
    reviewer_filter = Review.reviewer_id == Booking.hirer_id if role_label == "worker" else Review.reviewer_id == Booking.worker_id
    review_stats = (
        db.query(func.count(Review.id), func.avg(Review.rating))
        .join(Booking, Booking.id == Review.booking_id)
        .filter(
            Review.reviewee_id == user_id,
            role_filter,
            reviewer_filter,
            Booking.worker_id != Booking.hirer_id,
            Review.moderation_status == ReviewModerationStatus.VISIBLE,
        )
        .one()
    )
    review_count = int(review_stats[0] or 0)
    avg_rating = round(float(review_stats[1]), 1) if review_count > 0 and review_stats[1] is not None else None

    completed_jobs = (
        db.query(func.count(Booking.id))
        .filter(
            role_filter,
            Booking.status == BookingStatus.COMPLETED,
        )
        .scalar()
        or 0
    )

    is_new = review_count < max(1, settings.REVIEW_MIN_THRESHOLD)
    rounded_stars = int(round(avg_rating)) if avg_rating is not None else None
    result = {
        "review_count": review_count,
        "average_rating": None if is_new else avg_rating,
        "rounded_rating": None if is_new else rounded_stars,
        "display_label": (
            f"New {role_label.title()}"
            if is_new
            else f"{rounded_stars} Star {role_label.title()}"
        ),
        "is_new": is_new,
        "min_threshold": settings.REVIEW_MIN_THRESHOLD,
        "completed_jobs": int(completed_jobs),
    }
    app_cache.set(cache_key, result, ttl_seconds=30)
    return result
