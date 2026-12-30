import uuid

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import relationship

from app.core.security import utcnow
from app.db.session import Base
from app.models.enums import (
    ApplicationStatus,
    BookingStatus,
    CounterOfferStatus,
    DurationUnit,
    HirerType,
    JobStatus,
    ProfileVisibility,
    ReportStatus,
    ReportTargetType,
    ReviewModerationStatus,
    UserRole,
    UserStatus,
)


def _uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=_uuid)
    phone = Column(String(20), unique=False, nullable=True, index=True)
    email = Column(String(160), unique=True, nullable=True, index=True)
    phone_verified = Column(Boolean, nullable=False, default=False)
    role = Column(SAEnum(UserRole, native_enum=False), nullable=False)
    status = Column(SAEnum(UserStatus, native_enum=False), nullable=False, default=UserStatus.ACTIVE)
    preferred_locale = Column(String(8), nullable=False, default="en")
    notifications_enabled = Column(Boolean, nullable=False, default=True)
    password_hash = Column(String(255), nullable=True)  # Admin login only
    suspension_reason = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    last_login = Column(DateTime(timezone=True), nullable=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)

    worker_profile = relationship("WorkerProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    hirer_profile = relationship("HirerProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")


class WorkerProfile(Base):
    __tablename__ = "worker_profiles"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name = Column(String(80), nullable=False)
    photo_url = Column(String(500), nullable=True)
    work_description = Column(Text, nullable=True)
    service_area = Column(String(120), nullable=False, default="")
    area_lat = Column(Float, nullable=True)
    area_lng = Column(Float, nullable=True)
    languages = Column(JSON, nullable=False, default=list)
    experience_note = Column(String(120), nullable=True)
    email = Column(String(160), nullable=True)
    email_verified = Column(Boolean, nullable=False, default=False)
    profile_visibility = Column(
        SAEnum(ProfileVisibility, native_enum=False),
        nullable=False,
        default=ProfileVisibility.PUBLIC,
    )
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="worker_profile")


class HirerProfile(Base):
    __tablename__ = "hirer_profiles"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name = Column(String(100), nullable=False)
    hirer_type = Column(SAEnum(HirerType, native_enum=False), nullable=False)
    photo_url = Column(String(500), nullable=True)
    service_area = Column(String(120), nullable=False, default="")
    area_lat = Column(Float, nullable=True)
    area_lng = Column(Float, nullable=True)
    email = Column(String(160), nullable=True)
    email_verified = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="hirer_profile")


class OtpChallenge(Base):
    __tablename__ = "otp_challenges"

    id = Column(String(36), primary_key=True, default=_uuid)
    phone = Column(String(255), nullable=False, index=True)  # stores email or email:<uid>:<email>
    otp_hash = Column(String(128), nullable=False)
    attempts = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=5)
    consumed = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class RefreshSession(Base):
    __tablename__ = "refresh_sessions"

    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), nullable=False, unique=True)
    revoked = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class DeviceToken(Base):
    __tablename__ = "device_tokens"

    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token = Column(String(512), nullable=False, unique=True)
    platform = Column(String(20), nullable=False, default="web")
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        CheckConstraint("workers_required > 0", name="ck_jobs_workers_required_pos"),
        CheckConstraint("positions_remaining >= 0", name="ck_jobs_positions_non_neg"),
        CheckConstraint("positions_remaining <= workers_required", name="ck_jobs_positions_lte_required"),
        CheckConstraint("duration_value > 0", name="ck_jobs_duration_pos"),
        CheckConstraint("wage_per_day > 0", name="ck_jobs_wage_pos"),
        Index("ix_jobs_status_created", "status", "created_at"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    hirer_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    hirer_type_snapshot = Column(SAEnum(HirerType, native_enum=False), nullable=False)

    # Exact 7-field MVP job specification
    title = Column(String(60), nullable=False)
    description = Column(Text, nullable=False)
    workers_required = Column(Integer, nullable=False)
    positions_remaining = Column(Integer, nullable=False)
    duration_value = Column(Integer, nullable=False)
    duration_unit = Column(SAEnum(DurationUnit, native_enum=False), nullable=False)
    wage_per_day = Column(Integer, nullable=False)  # Integer INR per worker per day
    preferred_region = Column(String(60), nullable=True)

    # Public approximate location (safe pre-confirmation)
    approximate_area = Column(String(140), nullable=False)
    approx_lat = Column(Float, nullable=True)
    approx_lng = Column(Float, nullable=True)

    # Private exact location (NEVER returned before confirmation)
    exact_address_private = Column(Text, nullable=False)
    exact_lat_private = Column(Float, nullable=True)
    exact_lng_private = Column(Float, nullable=True)

    status = Column(SAEnum(JobStatus, native_enum=False), nullable=False, default=JobStatus.OPEN)
    cancellation_reason = Column(Text, nullable=True)
    version = Column(Integer, nullable=False, default=1)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    hirer = relationship("User", foreign_keys=[hirer_id])
    photos = relationship("MediaAsset", back_populates="job", cascade="all, delete-orphan", order_by="MediaAsset.sort_order")
    revisions = relationship("JobRevision", back_populates="job", cascade="all, delete-orphan", order_by="JobRevision.version.desc()")


class MediaAsset(Base):
    __tablename__ = "media_assets"

    id = Column(String(36), primary_key=True, default=_uuid)
    owner_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    job_id = Column(String(36), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=True, index=True)
    filename = Column(String(180), nullable=False)
    mime_type = Column(String(64), nullable=False)
    size_bytes = Column(Integer, nullable=False)
    url = Column(String(500), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    job = relationship("Job", back_populates="photos")


class JobRevision(Base):
    __tablename__ = "job_revisions"

    id = Column(String(36), primary_key=True, default=_uuid)
    job_id = Column(String(36), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False)
    previous_title = Column(String(60), nullable=False)
    new_title = Column(String(60), nullable=False)
    previous_description = Column(Text, nullable=False)
    new_description = Column(Text, nullable=False)
    previous_wage = Column(Integer, nullable=False)
    new_wage = Column(Integer, nullable=False)
    changed_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    job = relationship("Job", back_populates="revisions")


class JobDismissal(Base):
    __tablename__ = "job_dismissals"
    __table_args__ = (UniqueConstraint("job_id", "worker_id", name="uq_job_dismissal_worker"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    job_id = Column(String(36), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    worker_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Application(Base):
    __tablename__ = "applications"
    __table_args__ = (
        Index(
            "ix_active_application_per_worker_job",
            "job_id",
            "worker_id",
        ),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    job_id = Column(String(36), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    worker_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    group_size = Column(Integer, nullable=False, default=1)
    status = Column(SAEnum(ApplicationStatus, native_enum=False), nullable=False, default=ApplicationStatus.PENDING)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    job = relationship("Job", foreign_keys=[job_id])
    worker = relationship("User", foreign_keys=[worker_id])
    counter_offers = relationship(
        "CounterOffer",
        back_populates="application",
        cascade="all, delete-orphan",
        order_by="CounterOffer.created_at.desc()",
    )


class CounterOffer(Base):
    __tablename__ = "counter_offers"
    __table_args__ = (
        CheckConstraint("requested_wage >= original_wage", name="ck_counter_wage_gte_orig"),
        Index(
            "ix_pending_counteroffer_per_app",
            "application_id",
        ),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    application_id = Column(String(36), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, index=True)
    original_wage = Column(Integer, nullable=False)
    requested_wage = Column(Integer, nullable=False)
    extras = Column(JSON, nullable=False, default=list)
    status = Column(SAEnum(CounterOfferStatus, native_enum=False), nullable=False, default=CounterOfferStatus.PENDING)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    responded_at = Column(DateTime(timezone=True), nullable=True)

    application = relationship("Application", back_populates="counter_offers")


class Booking(Base):
    __tablename__ = "bookings"

    id = Column(String(36), primary_key=True, default=_uuid)
    job_id = Column(String(36), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    application_id = Column(String(36), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False, unique=True)
    worker_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    hirer_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    group_size = Column(Integer, nullable=False, default=1)
    final_wage = Column(Integer, nullable=False)
    agreed_extras = Column(JSON, nullable=False, default=list)
    status = Column(SAEnum(BookingStatus, native_enum=False), nullable=False, default=BookingStatus.CONFIRMED)
    start_code = Column(String(6), nullable=True)
    completion_code = Column(String(6), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completion_requested_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    confirmed_at = Column(DateTime(timezone=True), nullable=True)
    worker_completed_at = Column(DateTime(timezone=True), nullable=True)
    hirer_completed_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    cancelled_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    cancellation_reason = Column(Text, nullable=True)
    cancelled_at = Column(DateTime(timezone=True), nullable=True)

    job = relationship("Job", foreign_keys=[job_id])
    worker = relationship("User", foreign_keys=[worker_id])
    hirer = relationship("User", foreign_keys=[hirer_id])


class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (
        UniqueConstraint("booking_id", "reviewer_id", name="uq_one_review_per_reviewer_booking"),
        CheckConstraint("rating >= 1 AND rating <= 5", name="ck_review_rating_1_5"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    booking_id = Column(String(36), ForeignKey("bookings.id", ondelete="CASCADE"), nullable=False, index=True)
    reviewer_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    reviewee_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    rating = Column(Integer, nullable=False)
    tags = Column(JSON, nullable=False, default=list)
    comment = Column(Text, nullable=True)
    moderation_status = Column(
        SAEnum(ReviewModerationStatus, native_enum=False),
        nullable=False,
        default=ReviewModerationStatus.VISIBLE,
    )
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    type = Column(String(64), nullable=False)
    title = Column(String(120), nullable=False)
    body = Column(String(300), nullable=False)
    payload = Column(JSON, nullable=False, default=dict)
    read_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class Report(Base):
    __tablename__ = "reports"

    id = Column(String(36), primary_key=True, default=_uuid)
    reporter_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    target_type = Column(SAEnum(ReportTargetType, native_enum=False), nullable=False)
    target_id = Column(String(36), nullable=False, index=True)
    reason = Column(String(120), nullable=False)
    details = Column(Text, nullable=True)
    status = Column(SAEnum(ReportStatus, native_enum=False), nullable=False, default=ReportStatus.OPEN)
    admin_action = Column(Text, nullable=True)
    handled_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)


class UserBlock(Base):
    __tablename__ = "user_blocks"
    __table_args__ = (
        UniqueConstraint("blocker_id", "blocked_id", name="uq_user_block_pair"),
        CheckConstraint("blocker_id <> blocked_id", name="ck_user_no_self_block"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    blocker_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    blocked_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(36), primary_key=True, default=_uuid)
    actor_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    action = Column(String(80), nullable=False, index=True)
    entity_type = Column(String(60), nullable=False)
    entity_id = Column(String(36), nullable=True)
    metadata_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (UniqueConstraint("user_id", "endpoint", "key", name="uq_idempotency_user_ep_key"),)

    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), nullable=False, index=True)
    endpoint = Column(String(160), nullable=False)
    key = Column(String(128), nullable=False)
    status_code = Column(Integer, nullable=False)
    response_body = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
