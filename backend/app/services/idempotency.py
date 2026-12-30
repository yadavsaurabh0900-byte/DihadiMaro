from typing import Optional

from sqlalchemy.orm import Session

from app.models.entities import IdempotencyRecord


def get_cached_response(
    db: Session,
    user_id: str,
    endpoint: str,
    key: Optional[str],
) -> Optional[IdempotencyRecord]:
    if not key:
        return None
    return (
        db.query(IdempotencyRecord)
        .filter(
            IdempotencyRecord.user_id == user_id,
            IdempotencyRecord.endpoint == endpoint,
            IdempotencyRecord.key == key[:128],
        )
        .first()
    )


def save_cached_response(
    db: Session,
    user_id: str,
    endpoint: str,
    key: Optional[str],
    status_code: int,
    body: dict,
) -> None:
    if not key:
        return
    exists = get_cached_response(db, user_id, endpoint, key)
    if exists:
        return
    db.add(
        IdempotencyRecord(
            user_id=user_id,
            endpoint=endpoint,
            key=key[:128],
            status_code=status_code,
            response_body=body,
        )
    )
