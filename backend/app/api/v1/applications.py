from typing import Optional

from fastapi import Body, Depends, APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_idempotency_key, require_hirer, require_worker
from app.core.errors import AppError
from app.core.rate_limit import rate_limiter
from app.core.security import utcnow
from app.db.session import get_db
from app.models.entities import Application, Booking, CounterOffer, Job, User
from app.models.enums import (
    ApplicationStatus,
    BookingStatus,
    CounterOfferStatus,
    JobStatus,
)
from app.schemas.api import ApplicationCreateIn
from app.services.helpers import is_blocked_between, notify, write_audit
from app.services.idempotency import get_cached_response, save_cached_response
from app.services.serializers import serialize_application

router = APIRouter(tags=["Applications"])


def expire_remaining_if_filled(db: Session, job: Job) -> None:
    """When positions_remaining reaches 0, automatically close job & expire pending apps/offers."""
    db.refresh(job)
    if job.positions_remaining > 0:
        return
    job.status = JobStatus.CLOSED
    pending_apps = (
        db.query(Application)
        .filter(
            Application.job_id == job.id,
            Application.status.in_([ApplicationStatus.PENDING, ApplicationStatus.ACCEPTED_AWAITING_CONFIRM]),
        )
        .all()
    )
    for other in pending_apps:
        other.status = ApplicationStatus.EXPIRED
        for co in other.counter_offers:
            if co.status == CounterOfferStatus.PENDING:
                co.status = CounterOfferStatus.EXPIRED
                co.responded_at = utcnow()
        notify(
            db,
            other.worker_id,
            "JOB_FILLED",
            "Positions filled",
            f"All positions for '{job.title}' have now been filled.",
            {"job_id": job.id, "application_id": other.id},
        )


def atomically_reserve_position(db: Session, job_id: str, count: int = 1) -> Job:
    """Atomically verify positions_remaining >= count and decrement by count.
    Prevents overbooking across concurrent requests on both PostgreSQL and SQLite."""
    result = db.execute(
        update(Job)
        .where(Job.id == job_id, Job.status == JobStatus.OPEN, Job.positions_remaining >= count)
        .values(positions_remaining=Job.positions_remaining - count)
    )
    if result.rowcount != 1:
        db.rollback()
        job_check = db.query(Job).filter(Job.id == job_id).first()
        if not job_check:
            raise AppError(404, "JOB_NOT_FOUND", "Job not found.")
        if job_check.positions_remaining <= 0 or job_check.status == JobStatus.FILLED:
            raise AppError(409, "POSITIONS_FILLED", "All positions for this job have already been filled.")
        if job_check.positions_remaining < count:
            raise AppError(
                409,
                "NOT_ENOUGH_POSITIONS",
                f"Only {job_check.positions_remaining} position(s) left, but application is for {count} worker(s).",
            )
        raise AppError(409, "JOB_NOT_OPEN", f"This job is currently {job_check.status.value.lower()}.")
    job = db.query(Job).filter(Job.id == job_id).first()
    return job


@router.post("/jobs/{job_id}/applications", status_code=201)
def apply_to_job(
    job_id: str,
    payload: Optional[ApplicationCreateIn] = Body(default=None),
    worker: User = Depends(require_worker),
    idempotency_key: Optional[str] = Depends(get_idempotency_key),
    db: Session = Depends(get_db),
):
    endpoint = f"POST /jobs/{job_id}/applications"
    cached = get_cached_response(db, worker.id, endpoint, idempotency_key)
    if cached:
        return JSONResponse(status_code=cached.status_code, content=cached.response_body)

    rate_limiter.check(f"apply:{worker.id}", 30, 3600)
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if is_blocked_between(db, worker.id, job.hirer_id):
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if job.status != JobStatus.OPEN:
        raise AppError(409, "JOB_NOT_OPEN", "This job is no longer accepting applications.")
    if job.positions_remaining <= 0:
        raise AppError(409, "POSITIONS_FILLED", "All positions for this job are filled.")

    expires_at = job.expires_at
    if expires_at.tzinfo is None:
        from datetime import timezone
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= utcnow():
        raise AppError(409, "JOB_EXPIRED", "This job listing has expired.")

    active = (
        db.query(Application)
        .filter(
            Application.job_id == job_id,
            Application.worker_id == worker.id,
            Application.status.in_(
                [
                    ApplicationStatus.PENDING,
                    ApplicationStatus.ACCEPTED_AWAITING_CONFIRM,
                    ApplicationStatus.CONFIRMED,
                ]
            ),
        )
        .first()
    )
    if active:
        raise AppError(409, "DUPLICATE_APPLICATION", "You have already applied for this job.")

    group_size = payload.group_size if payload else 1
    if group_size > job.positions_remaining:
        raise AppError(
            400,
            "GROUP_TOO_LARGE",
            f"Only {job.positions_remaining} position(s) available on this job.",
        )

    app_row = Application(
        job_id=job_id,
        worker_id=worker.id,
        group_size=group_size,
        status=ApplicationStatus.PENDING,
    )
    db.add(app_row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "DUPLICATE_APPLICATION", "You have already applied for this job.")

    group_note = f" (bringing {group_size - 1} friend(s), {group_size} total)" if group_size > 1 else ""
    notify(
        db,
        job.hirer_id,
        "WORKER_APPLIED",
        "New application received",
        f"A worker applied for '{job.title}' at ₹{job.wage_per_day}/day{group_note}.",
        {"job_id": job.id, "application_id": app_row.id, "group_size": group_size},
    )
    body = serialize_application(db, app_row, include_worker=False)
    save_cached_response(db, worker.id, endpoint, idempotency_key, 201, body)
    db.commit()
    return body


@router.get("/hirer/jobs/{job_id}/applications")
def list_job_applications(
    job_id: str,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only view applications for your own jobs.")

    apps = (
        db.query(Application)
        .filter(Application.job_id == job.id)
        .order_by(Application.created_at.desc())
        .all()
    )
    return {
        "job": {
            "id": job.id,
            "title": job.title,
            "hirer_type": job.hirer_type_snapshot.value,
            "workers_required": job.workers_required,
            "positions_remaining": job.positions_remaining,
            "wage_per_day": job.wage_per_day,
            "status": job.status.value,
        },
        "items": [serialize_application(db, a, include_worker=True) for a in apps],
        "total": len(apps),
    }


@router.get("/me/applications")
def list_my_applications(worker: User = Depends(require_worker), db: Session = Depends(get_db)):
    apps = (
        db.query(Application)
        .filter(Application.worker_id == worker.id)
        .order_by(Application.created_at.desc())
        .all()
    )
    items = []
    for a in apps:
        row = serialize_application(db, a, include_worker=False)
        job = a.job
        if job:
            row["job"] = {
                "id": job.id,
                "title": job.title,
                "hirer_type": job.hirer_type_snapshot.value,
                "wage_per_day": job.wage_per_day,
                "duration_value": job.duration_value,
                "duration_unit": job.duration_unit.value,
                "approximate_area": job.approximate_area,
                "status": job.status.value,
            }
        items.append(row)
    return {"items": items, "total": len(items)}


@router.post("/applications/{application_id}/accept")
def accept_application(
    application_id: str,
    hirer: User = Depends(require_hirer),
    idempotency_key: Optional[str] = Depends(get_idempotency_key),
    db: Session = Depends(get_db),
):
    endpoint = f"POST /applications/{application_id}/accept"
    cached = get_cached_response(db, hirer.id, endpoint, idempotency_key)
    if cached:
        return JSONResponse(status_code=cached.status_code, content=cached.response_body)

    app_row = db.query(Application).filter(Application.id == application_id).first()
    if not app_row:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Application not found.")
    job = db.query(Job).filter(Job.id == app_row.job_id).first()
    if not job or job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only accept applications for your own jobs.")
    if app_row.status == ApplicationStatus.CONFIRMED:
        return serialize_application(db, app_row, include_worker=True)
    if app_row.status != ApplicationStatus.PENDING:
        raise AppError(409, "INVALID_APPLICATION_STATE", f"Application is already {app_row.status.value.lower()}.")

    # Atomic position check + decrement for group_size
    count = app_row.group_size or 1
    job = atomically_reserve_position(db, job.id, count=count)

    now = utcnow()
    # Mark any still-pending counteroffer as expired since hirer accepted the standard wage
    for co in app_row.counter_offers:
        if co.status == CounterOfferStatus.PENDING:
            co.status = CounterOfferStatus.EXPIRED
            co.responded_at = now

    app_row.status = ApplicationStatus.CONFIRMED
    app_row.confirmed_at = now

    import secrets
    booking = Booking(
        job_id=job.id,
        application_id=app_row.id,
        worker_id=app_row.worker_id,
        hirer_id=hirer.id,
        group_size=count,
        final_wage=job.wage_per_day,
        agreed_extras=[],
        status=BookingStatus.CONFIRMED,
        start_code=f"{secrets.randbelow(9000) + 1000}",
        completion_code=f"{secrets.randbelow(9000) + 1000}",
        confirmed_at=now,
    )
    db.add(booking)
    db.flush()

    notify(
        db,
        app_row.worker_id,
        "APPLICATION_ACCEPTED",
        "Booking confirmed!",
        f"You are confirmed for '{job.title}' at ₹{job.wage_per_day}/day. Contact {hirer.hirer_profile.hirer_type.value.title()}: {hirer.phone}",
        {"job_id": job.id, "booking_id": booking.id, "application_id": app_row.id, "hirer_phone": hirer.phone},
    )
    notify(
        db,
        hirer.id,
        "JOB_CONFIRMED",
        "Worker confirmed",
        f"1 position confirmed for '{job.title}'. {job.positions_remaining} position(s) remaining.",
        {"job_id": job.id, "booking_id": booking.id},
    )

    expire_remaining_if_filled(db, job)
    write_audit(db, hirer.id, "APPLICATION_ACCEPTED", "BOOKING", booking.id, {"wage": booking.final_wage})

    body = serialize_application(db, app_row, include_worker=True)
    save_cached_response(db, hirer.id, endpoint, idempotency_key, 200, body)
    db.commit()
    return body


@router.post("/applications/{application_id}/reject")
def reject_application(
    application_id: str,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    app_row = db.query(Application).filter(Application.id == application_id).first()
    if not app_row:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Application not found.")
    job = db.query(Job).filter(Job.id == app_row.job_id).first()
    if not job or job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only reject applications for your own jobs.")
    if app_row.status != ApplicationStatus.PENDING:
        raise AppError(409, "INVALID_APPLICATION_STATE", f"Cannot reject an application in {app_row.status.value} state.")

    app_row.status = ApplicationStatus.REJECTED
    for co in app_row.counter_offers:
        if co.status == CounterOfferStatus.PENDING:
            co.status = CounterOfferStatus.REJECTED
            co.responded_at = utcnow()
    notify(
        db,
        app_row.worker_id,
        "APPLICATION_REJECTED",
        "Application update",
        f"Your application for '{job.title}' was not selected this time.",
        {"job_id": job.id, "application_id": app_row.id},
    )
    db.commit()
    return serialize_application(db, app_row, include_worker=True)


@router.post("/applications/{application_id}/withdraw")
def withdraw_application(
    application_id: str,
    worker: User = Depends(require_worker),
    db: Session = Depends(get_db),
):
    app_row = db.query(Application).filter(Application.id == application_id).first()
    if not app_row:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Application not found.")
    if app_row.worker_id != worker.id:
        raise AppError(403, "NOT_APPLICATION_OWNER", "You can only withdraw your own application.")
    if app_row.status not in (ApplicationStatus.PENDING, ApplicationStatus.ACCEPTED_AWAITING_CONFIRM):
        raise AppError(409, "CANNOT_WITHDRAW", "Only pending applications can be withdrawn.")

    app_row.status = ApplicationStatus.WITHDRAWN
    for co in app_row.counter_offers:
        if co.status == CounterOfferStatus.PENDING:
            co.status = CounterOfferStatus.WITHDRAWN
            co.responded_at = utcnow()
    # If an awaiting-confirm booking existed, cancel it cleanly
    booking = db.query(Booking).filter(Booking.application_id == app_row.id).first()
    if booking and booking.status == BookingStatus.AWAITING_WORKER_CONFIRM:
        booking.status = BookingStatus.CANCELLED
        booking.cancelled_by = worker.id
        booking.cancellation_reason = "Worker withdrew application"
        booking.cancelled_at = utcnow()
    db.commit()
    return serialize_application(db, app_row, include_worker=False)
