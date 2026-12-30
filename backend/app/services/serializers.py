from typing import Optional

from sqlalchemy.orm import Session

from app.models.entities import (
    Application,
    Booking,
    CounterOffer,
    Job,
    User,
)
from app.models.enums import (
    ALLOWED_EXTRAS_LABELS,
    BookingStatus,
    CounterOfferExtra,
    HirerType,
    UserRole,
)
from app.services.geo import distance_band_label, haversine_km
from app.services.helpers import display_name_for_user
from app.services.ratings import get_rating_summary


CONFIRMED_BOOKING_STATUSES = {
    BookingStatus.CONFIRMED,
    BookingStatus.IN_PROGRESS,
    BookingStatus.COMPLETION_REQUESTED,
    BookingStatus.WORKER_MARKED_COMPLETE,
    BookingStatus.HIRER_MARKED_COMPLETE,
    BookingStatus.COMPLETED,
}


def serialize_user_me(db: Session, user: User) -> dict:
    data: dict = {
        "id": user.id,
        "phone": user.phone,
        "email": user.email,
        "phone_verified": user.phone_verified,
        "phone_verification_label": "Phone Verified (not ID verified)" if user.phone_verified else "Unverified",
        "role": user.role.value,
        "status": user.status.value,
        "preferred_locale": user.preferred_locale,
        "notifications_enabled": user.notifications_enabled,
        "created_at": user.created_at.isoformat() if user.created_at else None,
        "worker_profile": None,
        "hirer_profile": None,
        "profile_complete": False,
    }
    if user.role == UserRole.WORKER and user.worker_profile:
        wp = user.worker_profile
        rating = get_rating_summary(db, user.id, role_label="worker")
        data["worker_profile"] = {
            "display_name": wp.display_name,
            "photo_url": wp.photo_url,
            "work_description": wp.work_description or "",
            "service_area": wp.service_area,
            "area_lat": wp.area_lat,
            "area_lng": wp.area_lng,
            "languages": wp.languages or [],
            "experience_note": wp.experience_note or "",
            "email": wp.email,
            "email_verified": wp.email_verified,
            "profile_visibility": wp.profile_visibility.value,
            "rating_summary": rating,
        }
        data["profile_complete"] = bool(wp.display_name and wp.service_area)
    elif user.role == UserRole.HIRER and user.hirer_profile:
        hp = user.hirer_profile
        rating = get_rating_summary(db, user.id, role_label="hirer")
        data["hirer_profile"] = {
            "display_name": hp.display_name,
            "hirer_type": hp.hirer_type.value,
            "photo_url": hp.photo_url,
            "service_area": hp.service_area,
            "area_lat": hp.area_lat,
            "area_lng": hp.area_lng,
            "email": hp.email,
            "email_verified": hp.email_verified,
            "rating_summary": rating,
        }
        data["profile_complete"] = bool(hp.display_name and hp.service_area)
    elif user.role == UserRole.ADMIN:
        data["profile_complete"] = True
    return data


def serialize_job_public(
    db: Session,
    job: Job,
    viewer: Optional[User] = None,
    worker_lat: Optional[float] = None,
    worker_lng: Optional[float] = None,
    include_exact: bool = False,
) -> dict:
    dist_km = haversine_km(worker_lat, worker_lng, job.approx_lat, job.approx_lng)
    hirer_name = display_name_for_user(job.hirer, "HIRER") if job.hirer else "Verified Hirer"
    hirer_rating = get_rating_summary(db, job.hirer_id, role_label="hirer")

    payload = {
        "id": job.id,
        "hirer_id": job.hirer_id,
        "hirer_name": hirer_name,
        "hirer_photo_url": job.hirer.hirer_profile.photo_url if (job.hirer and job.hirer.hirer_profile) else None,
        "hirer_phone": job.hirer.phone if job.hirer else None,
        "hirer_phone_verified": bool(job.hirer and job.hirer.phone_verified),
        "hirer_email_verified": bool(job.hirer and job.hirer.hirer_profile and job.hirer.hirer_profile.email_verified),
        "hirer_type": "CONTRACTOR" if job.workers_required > 5 else "INDIVIDUAL",
        "hirer_rating": hirer_rating,
        "bhaav_lagao_enabled": job.hirer_type_snapshot == HirerType.INDIVIDUAL,
        "title": job.title,
        "description": job.description,
        "photos": [
            {"id": p.id, "url": p.url, "sort_order": p.sort_order}
            for p in sorted(job.photos, key=lambda x: x.sort_order)
        ],
        "workers_required": job.workers_required,
        "positions_remaining": job.positions_remaining,
        "duration_value": job.duration_value,
        "duration_unit": job.duration_unit.value,
        "wage_per_day": job.wage_per_day,
        "preferred_region": job.preferred_region or "Any",
        "wage_label": "Roz Ki Mazdoori",
        "wage_helper": "Per worker, per day (Direct payment — not processed by Dihadi Mart)",
        "approximate_area": job.approximate_area,
        "distance_km": dist_km,
        "distance_label": distance_band_label(dist_km),
        "status": job.status.value,
        "version": job.version,
        "expires_at": job.expires_at.isoformat() if job.expires_at else None,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "updated_at": job.updated_at.isoformat() if job.updated_at else None,
        "share_url": f"/jobs/{job.id}",
        "my_application": None,
    }

    # Exact address revealed ONLY to confirmed participant, owning hirer, or authorized admin
    is_owner = viewer is not None and viewer.id == job.hirer_id
    is_admin = viewer is not None and viewer.role == UserRole.ADMIN
    if include_exact or is_owner or is_admin:
        payload["exact_address"] = job.exact_address_private
        payload["exact_lat"] = job.exact_lat_private
        payload["exact_lng"] = job.exact_lng_private

    if viewer is not None and viewer.role == UserRole.WORKER:
        app_row = (
            db.query(Application)
            .filter(Application.job_id == job.id, Application.worker_id == viewer.id)
            .order_by(Application.created_at.desc())
            .first()
        )
        if app_row:
            payload["my_application"] = serialize_application(db, app_row, include_worker=False)

    return payload


def serialize_counter_offer(co: CounterOffer) -> dict:
    extras_out = []
    for ex in co.extras or []:
        try:
            enum_val = CounterOfferExtra(ex)
            extras_out.append({"code": enum_val.value, "label": ALLOWED_EXTRAS_LABELS[enum_val]})
        except ValueError:
            extras_out.append({"code": str(ex), "label": str(ex)})
    return {
        "id": co.id,
        "application_id": co.application_id,
        "original_wage": co.original_wage,
        "requested_wage": co.requested_wage,
        "difference": co.requested_wage - co.original_wage,
        "extras": extras_out,
        "status": co.status.value,
        "created_at": co.created_at.isoformat() if co.created_at else None,
        "responded_at": co.responded_at.isoformat() if co.responded_at else None,
    }


def serialize_application(db: Session, app_row: Application, include_worker: bool = True) -> dict:
    active_co = next((c for c in app_row.counter_offers if c.status.value == "PENDING"), None)
    latest_co = app_row.counter_offers[0] if app_row.counter_offers else None
    booking = db.query(Booking).filter(Booking.application_id == app_row.id).first()

    data = {
        "id": app_row.id,
        "job_id": app_row.job_id,
        "worker_id": app_row.worker_id,
        "group_size": app_row.group_size or 1,
        "status": app_row.status.value,
        "created_at": app_row.created_at.isoformat() if app_row.created_at else None,
        "confirmed_at": app_row.confirmed_at.isoformat() if app_row.confirmed_at else None,
        "active_counter_offer": serialize_counter_offer(active_co) if active_co else None,
        "latest_counter_offer": serialize_counter_offer(latest_co) if latest_co else None,
        "counter_offer_history": [serialize_counter_offer(c) for c in app_row.counter_offers],
        "booking_id": booking.id if booking else None,
        "booking_status": booking.status.value if booking else None,
    }
    if include_worker and app_row.worker:
        wp = app_row.worker.worker_profile
        rating = get_rating_summary(db, app_row.worker_id, role_label="worker")
        data["worker"] = {
            "id": app_row.worker.id,
            "display_name": wp.display_name if wp else "Majdoor",
            "photo_url": wp.photo_url if wp else None,
            "phone_verified": app_row.worker.phone_verified,
            "service_area": wp.service_area if wp else "",
            "languages": wp.languages if wp else [],
            "experience_note": wp.experience_note if wp else "",
            "work_description": wp.work_description if wp else "",
            "rating_summary": rating,
            "phone": app_row.worker.phone,
        }
    return data


def serialize_booking(db: Session, booking: Booking, viewer: User) -> dict:
    job = booking.job
    is_confirmed = booking.status in CONFIRMED_BOOKING_STATUSES
    is_participant = viewer.id in (booking.worker_id, booking.hirer_id)
    is_admin = viewer.role == UserRole.ADMIN
    can_see_private = (is_confirmed and is_participant) or is_admin

    extras_out = []
    for ex in booking.agreed_extras or []:
        try:
            enum_val = CounterOfferExtra(ex)
            extras_out.append({"code": enum_val.value, "label": ALLOWED_EXTRAS_LABELS[enum_val]})
        except ValueError:
            extras_out.append({"code": str(ex), "label": str(ex)})

    worker_name = display_name_for_user(booking.worker, "WORKER") if booking.worker else "Majdoor"
    hirer_name = display_name_for_user(booking.hirer, "HIRER") if booking.hirer else "Hirer"

    from app.models.entities import Review
    my_review_exists = (
        db.query(Review.id)
        .filter(Review.booking_id == booking.id, Review.reviewer_id == viewer.id)
        .first()
        is not None
    )

    return {
        "id": booking.id,
        "job_id": booking.job_id,
        "application_id": booking.application_id,
        "group_size": booking.group_size or 1,
        "status": booking.status.value,
        "final_wage": booking.final_wage,
        "agreed_extras": extras_out,
        "job_title": job.title if job else "",
        "job_description": job.description if job else "",
        "duration_value": job.duration_value if job else None,
        "duration_unit": job.duration_unit.value if job else None,
        "hirer_type": job.hirer_type_snapshot.value if job else None,
        "approximate_area": job.approximate_area if job else "",
        "exact_address": job.exact_address_private if (can_see_private and job) else None,
        "exact_lat": job.exact_lat_private if (can_see_private and job) else None,
        "exact_lng": job.exact_lng_private if (can_see_private and job) else None,
        "worker": {
            "id": booking.worker_id,
            "display_name": worker_name,
            "photo_url": booking.worker.worker_profile.photo_url if (booking.worker and booking.worker.worker_profile) else None,
            "phone_verified": bool(booking.worker and booking.worker.phone_verified),
            "phone": booking.worker.phone if (can_see_private and booking.worker) else None,
            "rating_summary": get_rating_summary(db, booking.worker_id, role_label="worker"),
        },
        "hirer": {
            "id": booking.hirer_id,
            "display_name": hirer_name,
            "photo_url": booking.hirer.hirer_profile.photo_url if (booking.hirer and booking.hirer.hirer_profile) else None,
            "phone_verified": bool(booking.hirer and booking.hirer.phone_verified),
            "phone": booking.hirer.phone if (can_see_private and booking.hirer) else None,
            "rating_summary": get_rating_summary(db, booking.hirer_id, role_label="hirer"),
        },
        "cancellation_rules": (
            "Please inform the other party as early as possible with a clear reason. "
            "Wages are paid directly between hirer and worker; Dihadi Mart does not hold or deduct money."
        ),
        "created_at": booking.created_at.isoformat() if booking.created_at else None,
        "confirmed_at": booking.confirmed_at.isoformat() if booking.confirmed_at else None,
        "start_code": booking.start_code if viewer.id == booking.hirer_id else None,
        "completion_code": booking.completion_code if viewer.id == booking.hirer_id else None,
        "started_at": booking.started_at.isoformat() if booking.started_at else None,
        "completion_requested_at": booking.completion_requested_at.isoformat() if booking.completion_requested_at else None,
        "worker_completed_at": booking.worker_completed_at.isoformat() if booking.worker_completed_at else None,
        "hirer_completed_at": booking.hirer_completed_at.isoformat() if booking.hirer_completed_at else None,
        "completed_at": booking.completed_at.isoformat() if booking.completed_at else None,
        "cancelled_by": booking.cancelled_by,
        "cancellation_reason": booking.cancellation_reason,
        "cancelled_at": booking.cancelled_at.isoformat() if booking.cancelled_at else None,
        "can_rate": booking.status == BookingStatus.COMPLETED and not my_review_exists and is_participant,
        "has_rated": my_review_exists,
    }
