from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.entities import Booking, Review
from app.models.enums import BookingStatus, ReviewModerationStatus


def get_rating_summary(db: Session, user_id: str, role_label: str = "worker") -> dict:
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

    is_new = review_count < settings.REVIEW_MIN_THRESHOLD
    return {
        "review_count": review_count,
        "average_rating": None if is_new else avg_rating,
        "display_label": f"New {role_label}" if is_new else f"{avg_rating:.1f} ({review_count})",
        "is_new": is_new,
        "min_threshold": settings.REVIEW_MIN_THRESHOLD,
        "completed_jobs": int(completed_jobs),
    }
