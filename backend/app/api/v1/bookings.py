from typing import Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user, get_idempotency_key, require_worker
from app.api.v1.applications import atomically_reserve_position, expire_remaining_if_filled
from app.core.errors import AppError
from app.core.security import utcnow
from app.db.session import get_db
from app.models.entities import Application, Booking, Job, User
from app.models.enums import ApplicationStatus, BookingStatus, JobStatus, UserRole
from app.schemas.api import BookingCodeIn, ReasonIn
from app.services.helpers import notify, write_audit
from app.services.idempotency import get_cached_response, save_cached_response
from app.services.ratings import invalidate_rating_cache
from app.services.serializers import CONFIRMED_BOOKING_STATUSES, serialize_booking

router = APIRouter(tags=["Bookings"])


@router.get("/me/bookings")
def list_my_bookings(
    status: Optional[str] = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Booking).options(
        joinedload(Booking.job),
        joinedload(Booking.worker),
        joinedload(Booking.hirer),
    )
    if user.role == UserRole.WORKER:
        q = q.filter(Booking.worker_id == user.id)
    elif user.role == UserRole.HIRER:
        q = q.filter(Booking.hirer_id == user.id)
    elif user.role == UserRole.ADMIN:
        pass

    if status:
        s = status.lower()
        if s == "pending":
            q = q.filter(Booking.status == BookingStatus.AWAITING_WORKER_CONFIRM)
        elif s == "confirmed":
            q = q.filter(
                Booking.status.in_(
                    [
                        BookingStatus.CONFIRMED,
                        BookingStatus.IN_PROGRESS,
                        BookingStatus.COMPLETION_REQUESTED,
                        BookingStatus.WORKER_MARKED_COMPLETE,
                        BookingStatus.HIRER_MARKED_COMPLETE,
                    ]
                )
            )
        elif s == "completed":
            q = q.filter(Booking.status == BookingStatus.COMPLETED)
        elif s == "cancelled":
            q = q.filter(Booking.status == BookingStatus.CANCELLED)

    bookings = q.order_by(Booking.created_at.desc()).all()
    return {
        "items": [serialize_booking(db, b, user) for b in bookings],
        "total": len(bookings),
    }


@router.get("/bookings/{booking_id}")
def get_booking(
    booking_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id) and user.role != UserRole.ADMIN:
        raise AppError(403, "FORBIDDEN", "You do not have permission to view this booking.")
    return serialize_booking(db, booking, user)


@router.post("/bookings/{booking_id}/confirm-terms")
def confirm_booking_terms(
    booking_id: str,
    worker: User = Depends(require_worker),
    idempotency_key: Optional[str] = Depends(get_idempotency_key),
    db: Session = Depends(get_db),
):
    endpoint = f"POST /bookings/{booking_id}/confirm-terms"
    cached = get_cached_response(db, worker.id, endpoint, idempotency_key)
    if cached:
        return JSONResponse(status_code=cached.status_code, content=cached.response_body)

    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if booking.worker_id != worker.id:
        raise AppError(403, "FORBIDDEN", "Only the worker can confirm these agreed terms.")
    if booking.status == BookingStatus.CONFIRMED:
        return serialize_booking(db, booking, worker)
    if booking.status != BookingStatus.AWAITING_WORKER_CONFIRM:
        raise AppError(409, "INVALID_BOOKING_STATE", f"Booking is already {booking.status.value.lower()}.")

    # Atomically reserve positions now that worker confirms accepted counteroffer terms
    job = atomically_reserve_position(db, booking.job_id, count=booking.group_size or 1)

    import secrets
    now = utcnow()
    booking.status = BookingStatus.CONFIRMED
    booking.confirmed_at = now
    if not booking.start_code:
        booking.start_code = f"{secrets.randbelow(9000) + 1000}"
    if not booking.completion_code:
        booking.completion_code = f"{secrets.randbelow(9000) + 1000}"
    app_row = db.query(Application).filter(Application.id == booking.application_id).first()
    if app_row:
        app_row.status = ApplicationStatus.CONFIRMED
        app_row.confirmed_at = now

    notify(
        db,
        booking.hirer_id,
        "JOB_CONFIRMED",
        "Booking confirmed!",
        f"Worker confirmed ₹{booking.final_wage}/day for '{job.title}'. Exact details are now shared.",
        {"job_id": job.id, "booking_id": booking.id},
    )
    hirer_user = db.query(User).filter(User.id == booking.hirer_id).first()
    hirer_phone = hirer_user.phone if hirer_user else ""
    notify(
        db,
        booking.worker_id,
        "JOB_CONFIRMED",
        "Job confirmed!",
        f"You confirmed '{job.title}' at ₹{booking.final_wage}/day. Hirer contact: {hirer_phone}",
        {"job_id": job.id, "booking_id": booking.id, "hirer_phone": hirer_phone},
    )
    expire_remaining_if_filled(db, job)
    write_audit(db, worker.id, "BOOKING_CONFIRMED_TERMS", "BOOKING", booking.id, {"final_wage": booking.final_wage})

    body = serialize_booking(db, booking, worker)
    save_cached_response(db, worker.id, endpoint, idempotency_key, 200, body)
    db.commit()
    return body


@router.post("/bookings/{booking_id}/start")
def start_booking_work(
    booking_id: str,
    payload: Optional[BookingCodeIn] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Blinkit-style Work Sync: Start work via Hirer's 4-digit Start OTP (prevents fake start)."""
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can start work.")
    if booking.status == BookingStatus.IN_PROGRESS:
        return serialize_booking(db, booking, user)
    if booking.status != BookingStatus.CONFIRMED:
        raise AppError(409, "INVALID_BOOKING_STATE", "Work can only be started on a confirmed booking.")

    # Worker must provide the 4-digit Start OTP from the Hirer; Hirer can also tap Start directly
    if user.id == booking.worker_id and booking.start_code:
        provided = (payload.code if payload else None) or ""
        if provided.strip() != booking.start_code:
            raise AppError(400, "INVALID_START_CODE", "Ask Hirer for the 4-digit Start OTP to begin work.")

    booking.status = BookingStatus.IN_PROGRESS
    booking.started_at = utcnow()
    other_id = booking.hirer_id if user.id == booking.worker_id else booking.worker_id
    notify(
        db,
        other_id,
        "WORK_STARTED",
        "Work started!",
        "On-site work has started (Work Sync updated).",
        {"booking_id": booking.id},
    )
    write_audit(db, user.id, "BOOKING_WORK_STARTED", "BOOKING", booking.id)
    db.commit()
    return serialize_booking(db, booking, user)


@router.post("/bookings/{booking_id}/request-complete")
def request_booking_complete(
    booking_id: str,
    worker: User = Depends(require_worker),
    db: Session = Depends(get_db),
):
    """Worker signals work is done; notifies Hirer with Completion PIN for anti-cheat handshake."""
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if booking.worker_id != worker.id:
        raise AppError(403, "FORBIDDEN", "Only the worker can request completion.")
    if booking.status == BookingStatus.COMPLETED:
        return serialize_booking(db, booking, worker)
    if booking.status not in (BookingStatus.CONFIRMED, BookingStatus.IN_PROGRESS):
        raise AppError(409, "INVALID_BOOKING_STATE", "Cannot request completion in current state.")

    booking.status = BookingStatus.COMPLETION_REQUESTED
    booking.worker_completed_at = booking.worker_completed_at or utcnow()
    booking.completion_requested_at = utcnow()
    notify(
        db,
        booking.hirer_id,
        "COMPLETION_CONFIRM_NEEDED",
        "Worker marked work complete — confirm now",
        f"Verify work & tap Confirm Complete (or share PIN {booking.completion_code}) in Dihadi Graph.",
        {"booking_id": booking.id},
    )
    db.commit()
    return serialize_booking(db, booking, worker)


@router.post("/bookings/{booking_id}/complete")
def mark_booking_complete(
    booking_id: str,
    payload: Optional[BookingCodeIn] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can mark completion.")
    if booking.status == BookingStatus.COMPLETED:
        return serialize_booking(db, booking, user)
    if booking.status not in CONFIRMED_BOOKING_STATUSES:
        raise AppError(409, "BOOKING_NOT_CONFIRMED", "Only confirmed bookings can be marked complete.")

    now = utcnow()
    # Anti-cheat: if Worker enters Hirer's 4-digit Completion PIN, it immediately completes!
    if user.id == booking.worker_id and payload and payload.code and booking.completion_code:
        if payload.code.strip() != booking.completion_code:
            raise AppError(400, "INVALID_COMPLETION_CODE", "Incorrect 4-digit Completion PIN from Hirer.")
        booking.worker_completed_at = booking.worker_completed_at or now
        booking.hirer_completed_at = booking.hirer_completed_at or now
        booking.status = BookingStatus.COMPLETED
        booking.completed_at = now
    else:
        if user.id == booking.worker_id:
            booking.worker_completed_at = booking.worker_completed_at or now
            other_id = booking.hirer_id
        else:
            booking.hirer_completed_at = booking.hirer_completed_at or now
            other_id = booking.worker_id

        if booking.worker_completed_at and booking.hirer_completed_at:
            booking.status = BookingStatus.COMPLETED
            booking.completed_at = now
        else:
            booking.status = (
                BookingStatus.COMPLETION_REQUESTED
                if user.id == booking.worker_id
                else BookingStatus.HIRER_MARKED_COMPLETE
            )
            notify(
                db,
                other_id,
                "COMPLETION_CONFIRM_NEEDED",
                "Please confirm job completion",
                "The other party marked this job complete. Confirm in Dihadi Graph to finish and rate.",
                {"booking_id": booking.id},
            )

    if booking.status == BookingStatus.COMPLETED:
        notify(
            db,
            booking.worker_id,
            "RATING_REMINDER",
            "Work completed! Kaam Ki Rating unlocked",
            "Work Sync verified complete. Total earnings & Pehchan updated!",
            {"booking_id": booking.id},
        )
        notify(
            db,
            booking.hirer_id,
            "RATING_REMINDER",
            "Work completed! Rate your worker",
            "Work Sync verified complete. Share Kaam Ki Rating.",
            {"booking_id": booking.id},
        )

    write_audit(db, user.id, "BOOKING_MARKED_COMPLETE", "BOOKING", booking.id, {"status": booking.status.value})
    db.commit()
    if booking.status == BookingStatus.COMPLETED:
        invalidate_rating_cache(booking.worker_id)
        invalidate_rating_cache(booking.hirer_id)
    return serialize_booking(db, booking, user)


@router.post("/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: str,
    payload: ReasonIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise AppError(404, "BOOKING_NOT_FOUND", "Booking not found.")
    if user.id not in (booking.worker_id, booking.hirer_id):
        raise AppError(403, "FORBIDDEN", "Only booking participants can cancel.")
    if booking.status in (BookingStatus.COMPLETED, BookingStatus.CANCELLED):
        raise AppError(409, "CANNOT_CANCEL", f"Booking is already {booking.status.value.lower()}.")

    was_confirmed = booking.status in CONFIRMED_BOOKING_STATUSES
    booking.status = BookingStatus.CANCELLED
    booking.cancelled_by = user.id
    booking.cancellation_reason = payload.reason.strip()
    booking.cancelled_at = utcnow()

    app_row = db.query(Application).filter(Application.id == booking.application_id).first()
    if app_row:
        app_row.status = ApplicationStatus.WITHDRAWN if user.id == booking.worker_id else ApplicationStatus.REJECTED

    # Restore position(s) only if booking previously consumed them AND job is still OPEN/FILLED
    job = db.query(Job).filter(Job.id == booking.job_id).first()
    if was_confirmed and job and job.status in (JobStatus.OPEN, JobStatus.FILLED):
        restore = booking.group_size or 1
        job.positions_remaining = min(job.workers_required, job.positions_remaining + restore)
        if job.status == JobStatus.FILLED and job.positions_remaining > 0:
            job.status = JobStatus.OPEN

    other_id = booking.hirer_id if user.id == booking.worker_id else booking.worker_id
    notify(
        db,
        other_id,
        "BOOKING_CANCELLED",
        "Booking cancelled",
        f"A booking for '{job.title if job else 'your job'}' was cancelled: {booking.cancellation_reason}",
        {"booking_id": booking.id, "job_id": booking.job_id},
    )
    write_audit(db, user.id, "BOOKING_CANCELLED", "BOOKING", booking.id, {"reason": booking.cancellation_reason})
    db.commit()
    return serialize_booking(db, booking, user)
