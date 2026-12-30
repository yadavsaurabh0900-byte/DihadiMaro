from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.core.errors import AppError
from app.core.rate_limit import rate_limiter
from app.core.security import utcnow
from app.db.session import get_db
from app.models.entities import (
    AuditLog,
    Booking,
    Job,
    RefreshSession,
    Report,
    Review,
    User,
    UserBlock,
)
from app.models.enums import JobStatus, ReportStatus, ReviewModerationStatus, UserStatus
from app.schemas.api import (
    AdminResolveReportIn,
    AdminSuspendIn,
    BlockCreateIn,
    ReportCreateIn,
)
from app.services.helpers import display_name_for_user, notify, write_audit

router = APIRouter(tags=["Safety & Admin"])


# ---------- User Safety Endpoints ----------
@router.post("/reports", status_code=201)
def create_report(
    payload: ReportCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rate_limiter.check(f"report:{user.id}", 15, 3600)
    rep = Report(
        reporter_id=user.id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        reason=payload.reason.strip(),
        details=(payload.details or "").strip() or None,
        status=ReportStatus.OPEN,
    )
    db.add(rep)
    db.flush()
    write_audit(
        db,
        user.id,
        "REPORT_CREATED",
        payload.target_type.value,
        payload.target_id,
        {"reason": rep.reason},
    )
    db.commit()
    return {
        "id": rep.id,
        "status": rep.status.value,
        "message": "Report submitted. Our team will review it safely.",
    }


@router.get("/blocks")
def list_blocks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(UserBlock).filter(UserBlock.blocker_id == user.id).order_by(UserBlock.created_at.desc()).all()
    items = []
    for r in rows:
        blocked = db.query(User).filter(User.id == r.blocked_id).first()
        items.append(
            {
                "id": r.id,
                "blocked_user_id": r.blocked_id,
                "display_name": display_name_for_user(blocked) if blocked else "User",
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
        )
    return {"items": items}


@router.post("/blocks", status_code=201)
def block_user(
    payload: BlockCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.blocked_user_id == user.id:
        raise AppError(400, "CANNOT_BLOCK_SELF", "You cannot block yourself.")
    target = db.query(User).filter(User.id == payload.blocked_user_id).first()
    if not target:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    existing = (
        db.query(UserBlock)
        .filter(UserBlock.blocker_id == user.id, UserBlock.blocked_id == payload.blocked_user_id)
        .first()
    )
    if existing:
        return {"id": existing.id, "blocked_user_id": existing.blocked_id}
    row = UserBlock(blocker_id=user.id, blocked_id=payload.blocked_user_id)
    db.add(row)
    db.flush()
    write_audit(db, user.id, "USER_BLOCKED", "USER", payload.blocked_user_id)
    db.commit()
    return {"id": row.id, "blocked_user_id": row.blocked_id}


@router.delete("/blocks/{blocked_user_id}")
def unblock_user(
    blocked_user_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(UserBlock).filter(
        UserBlock.blocker_id == user.id,
        UserBlock.blocked_id == blocked_user_id,
    ).delete()
    db.commit()
    return {"ok": True}


# ---------- Admin Console Endpoints ----------
@router.get("/admin/metrics")
def admin_metrics(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    active_jobs = db.query(Job).filter(Job.status == JobStatus.OPEN).count()
    open_reports = db.query(Report).filter(Report.status.in_([ReportStatus.OPEN, ReportStatus.REVIEWING])).count()
    suspended_accounts = db.query(User).filter(User.status == UserStatus.SUSPENDED).count()
    total_users = db.query(User).filter(User.status != UserStatus.DELETED).count()
    completed_bookings = db.query(Booking).filter(Booking.status == "COMPLETED").count()
    recent_logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(10).all()

    return {
        "active_jobs": active_jobs,
        "open_reports": open_reports,
        "suspended_accounts": suspended_accounts,
        "total_users": total_users,
        "completed_bookings": completed_bookings,
        "recent_activity": [
            {
                "id": log.id,
                "action": log.action,
                "entity_type": log.entity_type,
                "entity_id": log.entity_id,
                "metadata": log.metadata_json or {},
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in recent_logs
        ],
    }


@router.get("/admin/reports")
def admin_list_reports(
    status: Optional[str] = Query(default=None),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.query(Report)
    if status:
        q = q.filter(Report.status == ReportStatus(status.upper()))
    reports = q.order_by(Report.created_at.desc()).all()
    items = []
    for r in reports:
        reporter = db.query(User).filter(User.id == r.reporter_id).first()
        items.append(
            {
                "id": r.id,
                "reporter_id": r.reporter_id,
                "reporter_name": display_name_for_user(reporter) if reporter else "User",
                "target_type": r.target_type.value,
                "target_id": r.target_id,
                "reason": r.reason,
                "details": r.details or "",
                "status": r.status.value,
                "admin_action": r.admin_action or "",
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
            }
        )
    return {"items": items, "total": len(items)}


@router.post("/admin/reports/{report_id}/resolve")
def admin_resolve_report(
    report_id: str,
    payload: AdminResolveReportIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rep = db.query(Report).filter(Report.id == report_id).first()
    if not rep:
        raise AppError(404, "REPORT_NOT_FOUND", "Report not found.")
    rep.status = ReportStatus(payload.status)
    rep.admin_action = payload.admin_action.strip()
    rep.handled_by = admin.id
    if rep.status in (ReportStatus.RESOLVED, ReportStatus.DISMISSED):
        rep.resolved_at = utcnow()
    write_audit(
        db,
        admin.id,
        "REPORT_MODERATED",
        "REPORT",
        rep.id,
        {"status": rep.status.value, "action": rep.admin_action},
    )
    db.commit()
    return {"ok": True, "id": rep.id, "status": rep.status.value}


@router.get("/admin/users")
def admin_search_users(
    q: Optional[str] = Query(default=None),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(User)
    if q and q.strip():
        term = q.strip()
        query = query.filter(or_(User.id == term, User.phone.ilike(f"%{term}%")))
    users = query.order_by(User.created_at.desc()).limit(50).all()
    write_audit(db, admin.id, "ADMIN_SEARCH_USERS", "USER", None, {"query": q or ""})
    db.commit()
    return {
        "items": [
            {
                "id": u.id,
                "phone": u.phone,
                "phone_verified": u.phone_verified,
                "role": u.role.value,
                "hirer_type": u.hirer_profile.hirer_type.value if u.hirer_profile else None,
                "display_name": display_name_for_user(u),
                "status": u.status.value,
                "suspension_reason": u.suspension_reason or "",
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users
        ]
    }


@router.get("/admin/jobs")
def admin_search_jobs(
    q: Optional[str] = Query(default=None),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(Job)
    if q and q.strip():
        term = q.strip()
        query = query.filter(or_(Job.id == term, Job.title.ilike(f"%{term}%"), Job.approximate_area.ilike(f"%{term}%")))
    jobs = query.order_by(Job.created_at.desc()).limit(50).all()
    write_audit(db, admin.id, "ADMIN_SEARCH_JOBS", "JOB", None, {"query": q or ""})
    db.commit()
    return {
        "items": [
            {
                "id": j.id,
                "hirer_id": j.hirer_id,
                "hirer_name": display_name_for_user(j.hirer) if j.hirer else "",
                "hirer_type": j.hirer_type_snapshot.value,
                "title": j.title,
                "wage_per_day": j.wage_per_day,
                "workers_required": j.workers_required,
                "positions_remaining": j.positions_remaining,
                "approximate_area": j.approximate_area,
                "status": j.status.value,
                "created_at": j.created_at.isoformat() if j.created_at else None,
            }
            for j in jobs
        ]
    }


@router.post("/admin/jobs/{job_id}/hide")
def admin_hide_job(
    job_id: str,
    payload: AdminSuspendIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    job = db.query(Job).filter(Job.id == job_id).first()
    if not job:
        raise AppError(404, "JOB_NOT_FOUND", "Job not found.")
    job.status = JobStatus.HIDDEN
    job.cancellation_reason = payload.reason.strip()
    notify(
        db,
        job.hirer_id,
        "JOB_HIDDEN",
        "Job listing hidden by moderation",
        f"Your listing '{job.title}' was hidden: {job.cancellation_reason}",
        {"job_id": job.id},
    )
    write_audit(db, admin.id, "JOB_HIDDEN", "JOB", job.id, {"reason": job.cancellation_reason})
    db.commit()
    return {"ok": True, "id": job.id, "status": job.status.value}


@router.post("/admin/users/{user_id}/suspend")
def admin_suspend_user(
    user_id: str,
    payload: AdminSuspendIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    if user.id == admin.id:
        raise AppError(400, "CANNOT_SUSPEND_SELF", "Cannot suspend your own admin account.")
    user.status = UserStatus.SUSPENDED
    user.suspension_reason = payload.reason.strip()
    db.query(RefreshSession).filter(RefreshSession.user_id == user.id).update({"revoked": True})
    write_audit(db, admin.id, "USER_SUSPENDED", "USER", user.id, {"reason": user.suspension_reason})
    db.commit()
    return {"ok": True, "id": user.id, "status": user.status.value}


@router.post("/admin/users/{user_id}/restore")
def admin_restore_user(
    user_id: str,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise AppError(404, "USER_NOT_FOUND", "User not found.")
    user.status = UserStatus.ACTIVE
    user.suspension_reason = None
    write_audit(db, admin.id, "USER_RESTORED", "USER", user.id)
    db.commit()
    return {"ok": True, "id": user.id, "status": user.status.value}


@router.post("/admin/reviews/{review_id}/hide")
def admin_hide_review(
    review_id: str,
    payload: AdminSuspendIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rev = db.query(Review).filter(Review.id == review_id).first()
    if not rev:
        raise AppError(404, "REVIEW_NOT_FOUND", "Review not found.")
    rev.moderation_status = ReviewModerationStatus.HIDDEN
    write_audit(db, admin.id, "REVIEW_HIDDEN", "REVIEW", rev.id, {"reason": payload.reason.strip()})
    db.commit()
    return {"ok": True, "id": rev.id, "moderation_status": rev.moderation_status.value}


@router.get("/admin/audit-logs")
def admin_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    return {
        "items": [
            {
                "id": l.id,
                "actor_id": l.actor_id,
                "action": l.action,
                "entity_type": l.entity_type,
                "entity_id": l.entity_id,
                "metadata": l.metadata_json or {},
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ]
    }
