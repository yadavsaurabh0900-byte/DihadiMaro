import re
from typing import Any, Optional

from typing import Optional
from sqlalchemy.orm import Session

from app.models.entities import AuditLog, Notification, User, UserBlock


def normalize_indian_phone(raw: str) -> str:
    digits = re.sub(r"\D+", "", raw or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] not in "6789":
        raise ValueError("Enter a valid 10-digit Indian mobile number.")
    return f"+91{digits}"


def notify(
    db: Session,
    user_id: str,
    notif_type: str,
    title: str,
    body: str,
    payload: Optional[dict[str, Any]] = None,
) -> Notification:
    """Persist in-app notification (source of truth). Never include exact addresses in push/body."""
    safe_payload = dict(payload or {})
    for forbidden in ("exact_address_private", "exact_lat_private", "exact_lng_private", "phone"):
        safe_payload.pop(forbidden, None)

    record = Notification(
        user_id=user_id,
        type=notif_type,
        title=title[:120],
        body=body[:300],
        payload=safe_payload,
    )
    db.add(record)
    return record


def write_audit(
    db: Session,
    actor_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> AuditLog:
    entry = AuditLog(
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        metadata_json=dict(metadata or {}),
    )
    db.add(entry)
    return entry


def get_blocked_user_ids(db: Session, user_id: str) -> set[str]:
    rows = (
        db.query(UserBlock)
        .filter((UserBlock.blocker_id == user_id) | (UserBlock.blocked_id == user_id))
        .all()
    )
    blocked: set[str] = set()
    for row in rows:
        if row.blocker_id == user_id:
            blocked.add(row.blocked_id)
        else:
            blocked.add(row.blocker_id)
    return blocked


def is_blocked_between(db: Session, user_a: str, user_b: str) -> bool:
    return (
        db.query(UserBlock.id)
        .filter(
            ((UserBlock.blocker_id == user_a) & (UserBlock.blocked_id == user_b))
            | ((UserBlock.blocker_id == user_b) & (UserBlock.blocked_id == user_a))
        )
        .first()
        is not None
    )


def display_name_for_user(user: User, preferred_role: Optional[str] = None) -> str:
    role = preferred_role or (user.role.value if user.role else None)
    if role == "HIRER":
        if user.hirer_profile and user.hirer_profile.display_name:
            return user.hirer_profile.display_name
        if user.worker_profile and user.worker_profile.display_name:
            return user.worker_profile.display_name
    else:
        if user.worker_profile and user.worker_profile.display_name:
            return user.worker_profile.display_name
        if user.hirer_profile and user.hirer_profile.display_name:
            return user.hirer_profile.display_name
    return "Dihadi Mart User"
