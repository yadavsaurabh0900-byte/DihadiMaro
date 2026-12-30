from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload, selectinload

from app.api.deps import get_current_user, get_optional_user, require_hirer, require_worker
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import rate_limiter
from app.core.security import utcnow
from app.db.session import get_db
from app.models.entities import (
    Application,
    Booking,
    CounterOffer,
    Job,
    JobDismissal,
    JobRevision,
    MediaAsset,
    User,
)
from app.models.enums import (
    ApplicationStatus,
    BookingStatus,
    CounterOfferStatus,
    HirerType,
    JobStatus,
    UserRole,
)
from app.schemas.api import JobCreateIn, JobUpdateIn, ReasonIn
from app.services.geo import fuzz_coordinate, haversine_km
from app.services.helpers import get_blocked_user_ids, is_blocked_between, notify, write_audit
from app.services.serializers import CONFIRMED_BOOKING_STATUSES, serialize_job_public

router = APIRouter(prefix="/jobs", tags=["Jobs"])


def _validate_wage(wage: int) -> None:
    s = get_settings()
    if wage < s.WAGE_MIN_INR or wage > s.WAGE_MAX_INR:
        raise AppError(
            400,
            "INVALID_WAGE",
            f"Roz Ki Mazdoori must be between ₹{s.WAGE_MIN_INR} and ₹{s.WAGE_MAX_INR} per worker per day.",
        )


def _expire_pending_for_job(db: Session, job: Job, reason_title: str, reason_body: str) -> None:
    apps = (
        db.query(Application)
        .filter(
            Application.job_id == job.id,
            Application.status.in_([ApplicationStatus.PENDING, ApplicationStatus.ACCEPTED_AWAITING_CONFIRM]),
        )
        .all()
    )
    for app_row in apps:
        app_row.status = ApplicationStatus.EXPIRED
        for co in app_row.counter_offers:
            if co.status == CounterOfferStatus.PENDING:
                co.status = CounterOfferStatus.EXPIRED
                co.responded_at = utcnow()
        notify(
            db,
            app_row.worker_id,
            "JOB_STATUS_CHANGED",
            reason_title,
            reason_body,
            {"job_id": job.id, "application_id": app_row.id},
        )
    # Also cancel any awaiting-worker-confirm bookings linked to this job
    pending_bookings = (
        db.query(Booking)
        .filter(Booking.job_id == job.id, Booking.status == BookingStatus.AWAITING_WORKER_CONFIRM)
        .all()
    )
    for bk in pending_bookings:
        bk.status = BookingStatus.CANCELLED
        bk.cancelled_at = utcnow()
        bk.cancellation_reason = reason_body


@router.post("", status_code=201)
def create_job(
    payload: JobCreateIn,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    rate_limiter.check(f"job_create:{hirer.id}", 15, 3600)
    _validate_wage(payload.wage_per_day)

    # Rule: If workers_required > 5, classify as CONTRACTOR, else INDIVIDUAL (Hirer)
    hirer_type = HirerType.CONTRACTOR if payload.workers_required > 5 else HirerType.INDIVIDUAL
    max_workers = settings.MAX_WORKERS_CONTRACTOR
    if payload.workers_required > max_workers:
        raise AppError(
            400,
            "WORKERS_LIMIT_EXCEEDED",
            f"Maximum {max_workers} workers per listing for {hirer_type.value.title()} accounts.",
        )

    if len(payload.media_ids) > settings.MAX_JOB_PHOTOS:
        raise AppError(400, "TOO_MANY_PHOTOS", f"You can attach up to {settings.MAX_JOB_PHOTOS} photos.")

    # Save contact phone/email onto Hirer if provided while posting job
    if payload.contact_info and payload.contact_info.strip():
        ci = payload.contact_info.strip()
        if "@" in ci and not hirer.email:
            hirer.email = ci.lower()
            hirer.hirer_profile.email = ci.lower()
        elif "@" not in ci:
            try:
                from app.services.helpers import normalize_indian_phone
                hirer.phone = normalize_indian_phone(ci)
            except ValueError:
                pass

    job = Job(
        hirer_id=hirer.id,
        hirer_type_snapshot=hirer_type,
        title=payload.title.strip(),
        description=payload.description.strip(),
        workers_required=payload.workers_required,
        positions_remaining=payload.workers_required,
        duration_value=payload.duration_value,
        duration_unit=payload.duration_unit,
        wage_per_day=payload.wage_per_day,
        preferred_region=(payload.preferred_region or "").strip() or None,
        approximate_area=payload.approximate_area.strip(),
        approx_lat=fuzz_coordinate(payload.lat),
        approx_lng=fuzz_coordinate(payload.lng),
        exact_address_private=payload.exact_address.strip(),
        exact_lat_private=payload.lat,
        exact_lng_private=payload.lng,
        status=JobStatus.OPEN if payload.publish else JobStatus.DRAFT,
        expires_at=utcnow() + timedelta(days=settings.JOB_EXPIRY_DAYS),
    )
    db.add(job)
    db.flush()

    if payload.media_ids:
        assets = (
            db.query(MediaAsset)
            .filter(MediaAsset.id.in_(payload.media_ids), MediaAsset.owner_id == hirer.id)
            .all()
        )
        by_id = {a.id: a for a in assets}
        for idx, mid in enumerate(payload.media_ids):
            if mid in by_id:
                by_id[mid].job_id = job.id
                by_id[mid].sort_order = idx

    write_audit(db, hirer.id, "JOB_CREATED", "JOB", job.id, {"status": job.status.value, "wage": job.wage_per_day})
    db.commit()
    db.refresh(job)
    return serialize_job_public(db, job, viewer=hirer, include_exact=True)


@router.get("/nearby")
def list_nearby_jobs(
    lat: Optional[float] = Query(default=None, ge=-90, le=90),
    lng: Optional[float] = Query(default=None, ge=-180, le=180),
    area: Optional[str] = Query(default=None, max_length=120),
    sort: str = Query(default="nearby", pattern="^(nearby|wage_desc)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    worker: User = Depends(require_worker),
    db: Session = Depends(get_db),
):
    now = utcnow()
    dismissed_ids = {
        row[0] for row in db.query(JobDismissal.job_id).filter(JobDismissal.worker_id == worker.id).all()
    }
    blocked_ids = get_blocked_user_ids(db, worker.id)

    # Use provided coords or fall back to worker's saved service area coords
    use_lat = lat if lat is not None else (worker.worker_profile.area_lat if worker.worker_profile else None)
    use_lng = lng if lng is not None else (worker.worker_profile.area_lng if worker.worker_profile else None)

    q = (
        db.query(Job)
        .options(joinedload(Job.hirer), selectinload(Job.photos))
        .filter(
            Job.status == JobStatus.OPEN,
            Job.positions_remaining > 0,
            Job.expires_at > now,
        )
    )
    if dismissed_ids:
        q = q.filter(~Job.id.in_(dismissed_ids))
    if blocked_ids:
        q = q.filter(~Job.hirer_id.in_(blocked_ids))
    if area and area.strip():
        q = q.filter(Job.approximate_area.ilike(f"%{area.strip()}%"))

    jobs = q.order_by(Job.created_at.desc()).all()

    def sort_key_nearby(j: Job):
        d = haversine_km(use_lat, use_lng, j.approx_lat, j.approx_lng)
        return (0 if d is not None else 1, d if d is not None else 999999.0, -j.created_at.timestamp())

    if sort == "wage_desc":
        jobs.sort(key=lambda j: (-j.wage_per_day, sort_key_nearby(j)))
    else:
        jobs.sort(key=sort_key_nearby)
    total = len(jobs)
    start = (page - 1) * page_size
    page_items = jobs[start : start + page_size]

    return {
        "items": [
            serialize_job_public(db, j, viewer=worker, worker_lat=use_lat, worker_lng=use_lng, include_exact=False)
            for j in page_items
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
        "has_more": (start + page_size) < total,
        "location_mode": "gps" if (lat is not None and lng is not None) else ("profile" if use_lat is not None else "manual"),
    }


@router.get("/mine")
def list_my_jobs(hirer: User = Depends(require_hirer), db: Session = Depends(get_db)):
    jobs = (
        db.query(Job)
        .options(joinedload(Job.hirer), selectinload(Job.photos))
        .filter(Job.hirer_id == hirer.id)
        .order_by(Job.created_at.desc())
        .all()
    )
    items = []
    for j in jobs:
        data = serialize_job_public(db, j, viewer=hirer, include_exact=True)
        pending_count = (
            db.query(Application)
            .filter(Application.job_id == j.id, Application.status == ApplicationStatus.PENDING)
            .count()
        )
        counter_count = (
            db.query(CounterOffer)
            .join(Application, CounterOffer.application_id == Application.id)
            .filter(Application.job_id == j.id, CounterOffer.status == CounterOfferStatus.PENDING)
            .count()
        )
        data["pending_applications_count"] = pending_count
        data["pending_counteroffers_count"] = counter_count
        items.append(data)
    return {"items": items, "total": len(items)}


@router.get("/{job_id}")
def get_job_detail(
    job_id: str,
    viewer: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if job.status == JobStatus.HIDDEN and (not viewer or viewer.role != UserRole.ADMIN and viewer.id != job.hirer_id):
        raise AppError(404, "JOB_NOT_FOUND", "This job listing is no longer available.")
    if viewer and is_blocked_between(db, viewer.id, job.hirer_id) and viewer.role != UserRole.ADMIN:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")

    include_exact = False
    if viewer:
        if viewer.id == job.hirer_id or viewer.role == UserRole.ADMIN:
            include_exact = True
        elif viewer.role == UserRole.WORKER:
            confirmed = (
                db.query(Booking.id)
                .filter(
                    Booking.job_id == job.id,
                    Booking.worker_id == viewer.id,
                    Booking.status.in_(list(CONFIRMED_BOOKING_STATUSES)),
                )
                .first()
            )
            include_exact = confirmed is not None

    w_lat = viewer.worker_profile.area_lat if (viewer and viewer.worker_profile) else None
    w_lng = viewer.worker_profile.area_lng if (viewer and viewer.worker_profile) else None
    return serialize_job_public(db, job, viewer=viewer, worker_lat=w_lat, worker_lng=w_lng, include_exact=include_exact)


@router.patch("/{job_id}")
def update_job(
    job_id: str,
    payload: JobUpdateIn,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only edit your own job listings.")
    if job.status in (JobStatus.CLOSED, JobStatus.CANCELLED, JobStatus.HIDDEN):
        raise AppError(400, "JOB_NOT_EDITABLE", "Closed, cancelled, or hidden jobs cannot be edited.")

    prev_title, prev_desc, prev_wage = job.title, job.description, job.wage_per_day
    changed_terms = False

    if payload.title is not None and payload.title.strip() != job.title:
        job.title = payload.title.strip()
        changed_terms = True
    if payload.description is not None and payload.description.strip() != job.description:
        job.description = payload.description.strip()
        changed_terms = True
    if payload.wage_per_day is not None and payload.wage_per_day != job.wage_per_day:
        _validate_wage(payload.wage_per_day)
        job.wage_per_day = payload.wage_per_day
        changed_terms = True
    if payload.workers_required is not None:
        confirmed_count = job.workers_required - job.positions_remaining
        if payload.workers_required < confirmed_count:
            raise AppError(
                400,
                "CANNOT_REDUCE_BELOW_CONFIRMED",
                f"Cannot reduce required workers below {confirmed_count} already confirmed position(s).",
            )
        job.workers_required = payload.workers_required
        job.hirer_type = HirerType.CONTRACTOR if payload.workers_required > 5 else HirerType.INDIVIDUAL
        job.positions_remaining = payload.workers_required - confirmed_count
        if job.positions_remaining == 0 and job.status == JobStatus.OPEN:
            job.status = JobStatus.FILLED
        elif job.positions_remaining > 0 and job.status == JobStatus.FILLED:
            job.status = JobStatus.OPEN
    if payload.preferred_region is not None:
        next_pref = payload.preferred_region.strip() or None
        if next_pref != job.preferred_region:
            job.preferred_region = next_pref
            changed_terms = True

    if payload.status is not None:
        target = JobStatus(payload.status)
        if target == JobStatus.OPEN and job.positions_remaining <= 0:
            raise AppError(400, "NO_POSITIONS_LEFT", "Increase workers required before re-opening a filled job.")
        job.status = target

    if changed_terms:
        job.version += 1
        db.add(
            JobRevision(
                job_id=job.id,
                version=job.version,
                previous_title=prev_title,
                new_title=job.title,
                previous_description=prev_desc,
                new_description=job.description,
                previous_wage=prev_wage,
                new_wage=job.wage_per_day,
                changed_by=hirer.id,
            )
        )
        # Notify ONLY unconfirmed applicants. Confirmed booking wages are NEVER modified!
        unconfirmed = (
            db.query(Application)
            .filter(Application.job_id == job.id, Application.status == ApplicationStatus.PENDING)
            .all()
        )
        for app_row in unconfirmed:
            notify(
                db,
                app_row.worker_id,
                "JOB_TERMS_UPDATED",
                "Job terms updated",
                f"'{job.title}' was updated. Offered Roz Ki Mazdoori is now ₹{job.wage_per_day}/day.",
                {"job_id": job.id, "version": job.version, "wage_per_day": job.wage_per_day},
            )
        write_audit(db, hirer.id, "JOB_UPDATED", "JOB", job.id, {"version": job.version, "wage": job.wage_per_day})

    db.commit()
    db.refresh(job)
    return serialize_job_public(db, job, viewer=hirer, include_exact=True)


@router.post("/{job_id}/close")
def close_job(job_id: str, hirer: User = Depends(require_hirer), db: Session = Depends(get_db)):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only close your own job listings.")
    if job.status == JobStatus.CLOSED:
        return serialize_job_public(db, job, viewer=hirer, include_exact=True)

    job.status = JobStatus.CLOSED
    _expire_pending_for_job(db, job, "Job closed", f"'{job.title}' has been closed by the hirer.")
    write_audit(db, hirer.id, "JOB_CLOSED", "JOB", job.id)
    db.commit()
    db.refresh(job)
    return serialize_job_public(db, job, viewer=hirer, include_exact=True)


@router.post("/{job_id}/cancel")
def cancel_job(
    job_id: str,
    payload: ReasonIn,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    if job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only cancel your own job listings.")
    job.status = JobStatus.CANCELLED
    job.cancellation_reason = payload.reason.strip()
    _expire_pending_for_job(db, job, "Job cancelled", f"'{job.title}' was cancelled: {job.cancellation_reason}")

    active_bookings = (
        db.query(Booking)
        .filter(
            Booking.job_id == job.id,
            Booking.status.in_([BookingStatus.CONFIRMED, BookingStatus.AWAITING_WORKER_CONFIRM]),
        )
        .all()
    )
    for bk in active_bookings:
        bk.status = BookingStatus.CANCELLED
        bk.cancelled_by = hirer.id
        bk.cancellation_reason = job.cancellation_reason
        bk.cancelled_at = utcnow()
        notify(
            db,
            bk.worker_id,
            "BOOKING_CANCELLED",
            "Booking cancelled",
            f"The hirer cancelled '{job.title}': {job.cancellation_reason}",
            {"job_id": job.id, "booking_id": bk.id},
        )

    write_audit(db, hirer.id, "JOB_CANCELLED", "JOB", job.id, {"reason": job.cancellation_reason})
    db.commit()
    db.refresh(job)
    return serialize_job_public(db, job, viewer=hirer, include_exact=True)


@router.post("/{job_id}/not-interested")
def mark_not_interested(
    job_id: str,
    worker: User = Depends(require_worker),
    db: Session = Depends(get_db),
):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job listing not found.")
    existing = (
        db.query(JobDismissal)
        .filter(JobDismissal.job_id == job_id, JobDismissal.worker_id == worker.id)
        .first()
    )
    if not existing:
        db.add(JobDismissal(job_id=job_id, worker_id=worker.id))
        db.commit()
    return {"ok": True, "job_id": job_id}
