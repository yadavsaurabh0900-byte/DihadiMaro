from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.deps import get_idempotency_key, require_hirer, require_worker
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import rate_limiter
from app.core.security import utcnow
from app.db.session import get_db
from app.models.entities import Application, Booking, CounterOffer, Job, User
from app.models.enums import (
    ApplicationStatus,
    BookingStatus,
    CounterOfferStatus,
    HirerType,
    JobStatus,
)
from app.schemas.api import CounterOfferCreateIn, HirerCounterOfferIn
from app.services.helpers import notify, write_audit
from app.services.idempotency import get_cached_response, save_cached_response
from app.services.serializers import serialize_application, serialize_counter_offer

router = APIRouter(tags=["Bargaining (Bhaav Lagao)"])


@router.post("/applications/{application_id}/counteroffers", status_code=201)
def create_counter_offer(
    application_id: str,
    payload: CounterOfferCreateIn,
    worker: User = Depends(require_worker),
    idempotency_key: Optional[str] = Depends(get_idempotency_key),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    endpoint = f"POST /applications/{application_id}/counteroffers"
    cached = get_cached_response(db, worker.id, endpoint, idempotency_key)
    if cached:
        return JSONResponse(status_code=cached.status_code, content=cached.response_body)

    rate_limiter.check(f"counteroffer:{worker.id}", 20, 3600)

    app_row = db.query(Application).filter(Application.id == application_id).first()
    if not app_row:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Application not found.")
    if app_row.worker_id != worker.id:
        raise AppError(403, "NOT_APPLICATION_OWNER", "You can only send Bhaav Lagao on your own application.")

    job = db.query(Job).filter(Job.id == app_row.job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job not found.")

    # STRICT RULE: Bhaav Lagao is Individual Hirer ONLY. Contractor jobs NEVER allow bargaining!
    if job.hirer_type_snapshot != HirerType.INDIVIDUAL:
        raise AppError(
            403,
            "BARGAINING_DISABLED_FOR_CONTRACTOR",
            "Bhaav Lagao is only available on Individual Hirer jobs.",
        )

    if job.status != JobStatus.OPEN or job.positions_remaining <= 0:
        raise AppError(409, "JOB_NOT_OPEN", "This job is no longer open for counteroffers.")
    if app_row.status != ApplicationStatus.PENDING:
        raise AppError(409, "INVALID_APPLICATION_STATE", "Counteroffers are only allowed on pending applications.")

    existing_pending = (
        db.query(CounterOffer)
        .filter(CounterOffer.application_id == app_row.id, CounterOffer.status == CounterOfferStatus.PENDING)
        .first()
    )
    if existing_pending:
        raise AppError(
            409,
            "ACTIVE_COUNTEROFFER_EXISTS",
            "You already have an active Bhaav Lagao request on this job. Withdraw it first to send a new one.",
        )

    orig = job.wage_per_day
    req = payload.requested_wage
    max_inc = min(settings.BHAAV_MAX_INCREASE_INR, max(settings.BHAAV_STEP_INR, (orig * settings.BHAAV_MAX_INCREASE_PCT) // 100))
    if req < orig:
        raise AppError(400, "WAGE_BELOW_OFFERED", f"Requested wage cannot be lower than ₹{orig}/day.")
    if req > orig + max_inc:
        raise AppError(
            400,
            "WAGE_INCREASE_EXCEEDED",
            f"You can request up to ₹{orig + max_inc}/day (+₹{max_inc}) on this job.",
        )
    if (req - orig) % settings.BHAAV_STEP_INR != 0:
        raise AppError(400, "INVALID_WAGE_STEP", f"Please adjust wage in ₹{settings.BHAAV_STEP_INR} increments.")

    unique_extras = list(dict.fromkeys([e.value for e in payload.extras]))
    if req == orig and not unique_extras:
        raise AppError(400, "EMPTY_COUNTEROFFER", "Increase the daily wage or pick at least one extra request.")

    co = CounterOffer(
        application_id=app_row.id,
        original_wage=orig,
        requested_wage=req,
        extras=unique_extras,
        status=CounterOfferStatus.PENDING,
    )
    db.add(co)
    db.flush()

    notify(
        db,
        job.hirer_id,
        "COUNTEROFFER_SENT",
        "New Bhaav Lagao request",
        f"A worker requested ₹{req}/day for '{job.title}' (offered ₹{orig}/day).",
        {"job_id": job.id, "application_id": app_row.id, "counter_offer_id": co.id},
    )
    body = serialize_counter_offer(co)
    save_cached_response(db, worker.id, endpoint, idempotency_key, 201, body)
    db.commit()
    return body


@router.post("/counteroffers/{counter_offer_id}/accept")
def accept_counter_offer(
    counter_offer_id: str,
    hirer: User = Depends(require_hirer),
    idempotency_key: Optional[str] = Depends(get_idempotency_key),
    db: Session = Depends(get_db),
):
    endpoint = f"POST /counteroffers/{counter_offer_id}/accept"
    cached = get_cached_response(db, hirer.id, endpoint, idempotency_key)
    if cached:
        return JSONResponse(status_code=cached.status_code, content=cached.response_body)

    co = db.query(CounterOffer).filter(CounterOffer.id == counter_offer_id).first()
    if not co:
        raise AppError(404, "COUNTEROFFER_NOT_FOUND", "Counteroffer not found.")
    app_row = db.query(Application).filter(Application.id == co.application_id).first()
    job = db.query(Job).filter(Job.id == app_row.job_id).first() if app_row else None
    if not job or job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only respond to counteroffers on your own jobs.")
    if job.hirer_type_snapshot != HirerType.INDIVIDUAL:
        raise AppError(403, "BARGAINING_DISABLED_FOR_CONTRACTOR", "Contractor jobs do not support counteroffers.")
    if co.status != CounterOfferStatus.PENDING:
        raise AppError(409, "COUNTEROFFER_NOT_PENDING", f"This offer is already {co.status.value.lower()}.")

    if job.status != JobStatus.OPEN or job.positions_remaining <= 0:
        co.status = CounterOfferStatus.EXPIRED
        co.responded_at = utcnow()
        db.commit()
        raise AppError(409, "JOB_NOT_OPEN", "This job is no longer open. The counteroffer has expired.")

    now = utcnow()
    co.status = CounterOfferStatus.ACCEPTED
    co.responded_at = now
    # Per Spec Section 7: "If hirer accepts, notify worker and ask them to confirm."
    app_row.status = ApplicationStatus.ACCEPTED_AWAITING_CONFIRM

    existing_booking = db.query(Booking).filter(Booking.application_id == app_row.id).first()
    if not existing_booking:
        booking = Booking(
            job_id=job.id,
            application_id=app_row.id,
            worker_id=app_row.worker_id,
            hirer_id=hirer.id,
            group_size=app_row.group_size or 1,
            final_wage=co.requested_wage,
            agreed_extras=list(co.extras or []),
            status=BookingStatus.AWAITING_WORKER_CONFIRM,
        )
        db.add(booking)
        db.flush()
    else:
        booking = existing_booking
        booking.final_wage = co.requested_wage
        booking.agreed_extras = list(co.extras or [])
        booking.status = BookingStatus.AWAITING_WORKER_CONFIRM

    notify(
        db,
        app_row.worker_id,
        "COUNTEROFFER_ACCEPTED",
        "Bhaav Lagao accepted — confirm terms",
        f"Hirer accepted ₹{co.requested_wage}/day for '{job.title}'. Open Mera Kaam to confirm and lock your spot.",
        {"job_id": job.id, "booking_id": booking.id, "counter_offer_id": co.id},
    )
    write_audit(
        db,
        hirer.id,
        "COUNTEROFFER_ACCEPTED",
        "COUNTER_OFFER",
        co.id,
        {"final_wage": co.requested_wage, "extras": co.extras},
    )
    body = serialize_application(db, app_row, include_worker=True)
    save_cached_response(db, hirer.id, endpoint, idempotency_key, 200, body)
    db.commit()
    return body


@router.post("/counteroffers/{counter_offer_id}/reject")
def reject_counter_offer(
    counter_offer_id: str,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    co = db.query(CounterOffer).filter(CounterOffer.id == counter_offer_id).first()
    if not co:
        raise AppError(404, "COUNTEROFFER_NOT_FOUND", "Counteroffer not found.")
    app_row = db.query(Application).filter(Application.id == co.application_id).first()
    job = db.query(Job).filter(Job.id == app_row.job_id).first() if app_row else None
    if not job or job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only respond to counteroffers on your own jobs.")
    if co.status != CounterOfferStatus.PENDING:
        raise AppError(409, "COUNTEROFFER_NOT_PENDING", f"This offer is already {co.status.value.lower()}.")

    co.status = CounterOfferStatus.REJECTED
    co.responded_at = utcnow()
    # Original application stays PENDING so original offered wage remains available if job is still open!
    notify(
        db,
        app_row.worker_id,
        "COUNTEROFFER_REJECTED",
        "Bhaav Lagao update",
        f"Your counteroffer for '{job.title}' was declined. Original offer of ₹{job.wage_per_day}/day remains open if you'd like to accept.",
        {"job_id": job.id, "application_id": app_row.id, "counter_offer_id": co.id},
    )
    write_audit(db, hirer.id, "COUNTEROFFER_REJECTED", "COUNTER_OFFER", co.id)
    db.commit()
    return serialize_application(db, app_row, include_worker=True)


@router.post("/counteroffers/{counter_offer_id}/withdraw")
def withdraw_counter_offer(
    counter_offer_id: str,
    worker: User = Depends(require_worker),
    db: Session = Depends(get_db),
):
    co = db.query(CounterOffer).filter(CounterOffer.id == counter_offer_id).first()
    if not co:
        raise AppError(404, "COUNTEROFFER_NOT_FOUND", "Counteroffer not found.")
    app_row = db.query(Application).filter(Application.id == co.application_id).first()
    if not app_row or app_row.worker_id != worker.id:
        raise AppError(403, "NOT_COUNTEROFFER_OWNER", "You can only withdraw your own counteroffer.")
    if co.status != CounterOfferStatus.PENDING:
        raise AppError(409, "COUNTEROFFER_NOT_PENDING", "Only pending counteroffers can be withdrawn.")
    co.status = CounterOfferStatus.WITHDRAWN
    co.responded_at = utcnow()
    db.commit()
    return serialize_counter_offer(co)


@router.post("/applications/{application_id}/hirer-counteroffer", status_code=201)
def hirer_send_counter_offer(
    application_id: str,
    payload: HirerCounterOfferIn,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    """Individual Hirer proposes adjusted wage + extras (e.g. ₹750 + Chai) to a worker."""
    app_row = db.query(Application).filter(Application.id == application_id).first()
    if not app_row:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Application not found.")
    job = db.query(Job).filter(Job.id == app_row.job_id).first()
    if not job or job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only bargain on your own job listings.")
    if job.hirer_type_snapshot != HirerType.INDIVIDUAL:
        raise AppError(403, "BARGAINING_DISABLED_FOR_CONTRACTOR", "Contractor jobs have fixed wages.")
    if job.status != JobStatus.OPEN or job.positions_remaining <= 0:
        raise AppError(409, "JOB_NOT_OPEN", "This job is no longer open.")
    if app_row.status not in (ApplicationStatus.PENDING, ApplicationStatus.ACCEPTED_AWAITING_CONFIRM):
        raise AppError(409, "INVALID_APPLICATION_STATE", "Cannot send counter-proposal in current state.")

    now = utcnow()
    for existing_co in app_row.counter_offers:
        if existing_co.status == CounterOfferStatus.PENDING:
            existing_co.status = CounterOfferStatus.REJECTED
            existing_co.responded_at = now

    unique_extras = list(dict.fromkeys([e.value for e in payload.extras]))
    co = CounterOffer(
        application_id=app_row.id,
        original_wage=job.wage_per_day,
        requested_wage=payload.offered_wage,
        extras=unique_extras,
        status=CounterOfferStatus.ACCEPTED,
        responded_at=now,
    )
    db.add(co)
    app_row.status = ApplicationStatus.ACCEPTED_AWAITING_CONFIRM

    booking = db.query(Booking).filter(Booking.application_id == app_row.id).first()
    if not booking:
        booking = Booking(
            job_id=job.id,
            application_id=app_row.id,
            worker_id=app_row.worker_id,
            hirer_id=hirer.id,
            group_size=app_row.group_size or 1,
            final_wage=payload.offered_wage,
            agreed_extras=unique_extras,
            status=BookingStatus.AWAITING_WORKER_CONFIRM,
        )
        db.add(booking)
        db.flush()
    else:
        booking.final_wage = payload.offered_wage
        booking.agreed_extras = unique_extras
        booking.status = BookingStatus.AWAITING_WORKER_CONFIRM

    extras_txt = f" + {', '.join(unique_extras)}" if unique_extras else ""
    notify(
        db,
        app_row.worker_id,
        "HIRER_COUNTEROFFER",
        "Hirer sent a counter-offer",
        f"Hirer offered ₹{payload.offered_wage}/day{extras_txt} for '{job.title}'. Confirm in Dihadi Graph to lock.",
        {"job_id": job.id, "booking_id": booking.id, "hirer_phone": hirer.phone},
    )
    write_audit(db, hirer.id, "HIRER_COUNTEROFFER", "BOOKING", booking.id, {"wage": payload.offered_wage})
    db.commit()
    return serialize_application(db, app_row, include_worker=True)


@router.post("/applications/{application_id}/request-call")
def request_call_discussion(
    application_id: str,
    hirer: User = Depends(require_hirer),
    db: Session = Depends(get_db),
):
    """Hirer wants to discuss/negotiate a Bhaav Lagao offer directly on call."""
    app_row = db.query(Application).filter(Application.id == application_id).first()
    if not app_row:
        raise AppError(404, "APPLICATION_NOT_FOUND", "Application not found.")
    job = db.query(Job).filter(Job.id == app_row.job_id).first()
    if not job or job.hirer_id != hirer.id:
        raise AppError(403, "NOT_JOB_OWNER", "You can only request a call for your own jobs.")
    notify(
        db,
        app_row.worker_id,
        "CALL_FOR_NEGOTIATION",
        "Hirer wants to discuss on call",
        f"Hirer wants to discuss wage/terms for '{job.title}' on call: {hirer.phone}",
        {"job_id": job.id, "application_id": app_row.id, "hirer_phone": hirer.phone},
    )
    db.commit()
    return {"ok": True, "message": "Worker notified to call and discuss terms."}
