import re
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator


def sanitize_plain_text(val: Optional[str]) -> Optional[str]:
    if val is None:
        return None
    # Strip HTML/script tags and control characters to prevent XSS/injection payloads
    cleaned = re.sub(r"<[^>]*>", "", val)
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", cleaned)
    return cleaned.strip()

from app.models.enums import (
    CounterOfferExtra,
    DurationUnit,
    HirerType,
    ProfileVisibility,
    ReportTargetType,
    UserRole,
)


# ---------- Auth ----------
class OtpRequestIn(BaseModel):
    phone: Optional[str] = Field(default=None, max_length=160)
    identifier: Optional[str] = Field(default=None, max_length=160)
    # Public role selection: ONLY WORKER or HIRER (ADMIN rejected server-side!)
    intended_role: Optional[UserRole] = None
    intended_hirer_type: Optional[HirerType] = None

    @field_validator("intended_role")
    @classmethod
    def forbid_admin_registration(cls, v):
        if v == UserRole.ADMIN:
            raise ValueError("Admin is not a public registration choice.")
        return v


class OtpVerifyIn(BaseModel):
    challenge_id: str
    phone: Optional[str] = Field(default=None, max_length=160)
    identifier: Optional[str] = Field(default=None, max_length=160)
    code: str = Field(..., min_length=4, max_length=8)
    role: Optional[UserRole] = None
    hirer_type: Optional[HirerType] = None
    display_name: Optional[str] = Field(default=None, max_length=100)
    service_area: Optional[str] = Field(default=None, max_length=120)
    area_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    area_lng: Optional[float] = Field(default=None, ge=-180, le=180)

    @field_validator("role")
    @classmethod
    def forbid_admin_role(cls, v):
        if v == UserRole.ADMIN:
            raise ValueError("Admin is not a public registration choice.")
        return v


class GoogleAuthIn(BaseModel):
    id_token: str = Field(..., min_length=20)
    role: Optional[UserRole] = None
    display_name: Optional[str] = Field(default=None, max_length=100)
    service_area: Optional[str] = Field(default=None, max_length=120)

    @field_validator("role")
    @classmethod
    def forbid_admin_google(cls, v):
        if v == UserRole.ADMIN:
            raise ValueError("Admin is not a public registration choice.")
        return v


class BookingCodeIn(BaseModel):
    code: Optional[str] = Field(default=None, min_length=4, max_length=6)


class RefreshIn(BaseModel):
    refresh_token: str


class AdminLoginIn(BaseModel):
    phone: str
    password: str = Field(..., min_length=6)


# ---------- Profiles ----------
class WorkerProfileUpdateIn(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    photo_url: Optional[str] = Field(default=None, max_length=500)
    work_description: Optional[str] = Field(default=None, max_length=500)
    service_area: Optional[str] = Field(default=None, max_length=120)
    area_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    area_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    languages: Optional[List[str]] = None
    experience_note: Optional[str] = Field(default=None, max_length=120)
    email: Optional[str] = Field(default=None, max_length=160)
    profile_visibility: Optional[ProfileVisibility] = None
    preferred_locale: Optional[str] = Field(default=None, pattern="^(en|hi)$")
    notifications_enabled: Optional[bool] = None

    @field_validator("email")
    @classmethod
    def validate_worker_email(cls, v):
        if not v:
            return None
        v = v.strip().lower()
        if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$", v):
            raise ValueError("Enter a valid email address.")
        return v


class HirerProfileUpdateIn(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    phone: Optional[str] = Field(default=None, max_length=20)
    photo_url: Optional[str] = Field(default=None, max_length=500)
    service_area: Optional[str] = Field(default=None, max_length=120)
    area_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    area_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    email: Optional[str] = Field(default=None, max_length=160)
    preferred_locale: Optional[str] = Field(default=None, pattern="^(en|hi)$")
    notifications_enabled: Optional[bool] = None

    @field_validator("display_name", "service_area", mode="before")
    @classmethod
    def clean_hirer_text(cls, v):
        return sanitize_plain_text(v)

    @field_validator("email")
    @classmethod
    def validate_email(cls, v):
        if not v:
            return None
        v = v.strip().lower()
        if not re.match(r"^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$", v):
            raise ValueError("Enter a valid email address.")
        return v


class EmailVerifyConfirmIn(BaseModel):
    email: str = Field(..., max_length=160)
    code: str = Field(..., min_length=4, max_length=8)


class DeleteAccountIn(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=300)


# ---------- Jobs (exact 7-field MVP form) ----------
class JobCreateIn(BaseModel):
    title: str = Field(..., min_length=2, max_length=60)
    description: str = Field(..., min_length=10, max_length=1000)
    media_ids: List[str] = Field(default_factory=list, max_length=5)
    workers_required: int = Field(..., ge=1, le=500)
    duration_value: int = Field(..., ge=1, le=365)
    duration_unit: DurationUnit
    wage_per_day: int = Field(..., ge=1)
    preferred_region: Optional[str] = Field(default=None, max_length=60)
    approximate_area: str = Field(..., min_length=2, max_length=140)
    exact_address: str = Field(..., min_length=4, max_length=400)
    contact_info: Optional[str] = Field(default=None, max_length=160)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    publish: bool = True

    @field_validator("title", "description", "preferred_region", "approximate_area", "exact_address", mode="before")
    @classmethod
    def clean_job_text(cls, v):
        return sanitize_plain_text(v)


class JobUpdateIn(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=60)
    description: Optional[str] = Field(default=None, min_length=10, max_length=1000)
    wage_per_day: Optional[int] = Field(default=None, ge=1)
    workers_required: Optional[int] = Field(default=None, ge=1, le=500)
    preferred_region: Optional[str] = Field(default=None, max_length=60)
    status: Optional[str] = Field(default=None, pattern="^(OPEN|PAUSED)$")


class ReasonIn(BaseModel):
    reason: str = Field(..., min_length=3, max_length=300)


# ---------- Applications & Bargaining (Bhaav Lagao) ----------
class ApplicationCreateIn(BaseModel):
    group_size: int = Field(default=1, ge=1, le=50)


class CounterOfferCreateIn(BaseModel):
    requested_wage: int = Field(..., ge=1)
    extras: List[CounterOfferExtra] = Field(default_factory=list)


class HirerCounterOfferIn(BaseModel):
    offered_wage: int = Field(..., ge=100, le=10000)
    extras: List[CounterOfferExtra] = Field(default_factory=list)


# ---------- Reviews ----------
class ReviewCreateIn(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    tags: List[str] = Field(default_factory=list, max_length=4)
    comment: Optional[str] = Field(default=None, max_length=500)


# ---------- Devices / Safety / Admin ----------
class DeviceTokenIn(BaseModel):
    token: str = Field(..., min_length=10, max_length=512)
    platform: str = Field(default="web", pattern="^(web|android|ios)$")


class ReportCreateIn(BaseModel):
    target_type: ReportTargetType
    target_id: str
    reason: str = Field(..., min_length=3, max_length=120)
    details: Optional[str] = Field(default=None, max_length=1000)


class BlockCreateIn(BaseModel):
    blocked_user_id: str


class AdminResolveReportIn(BaseModel):
    status: str = Field(..., pattern="^(REVIEWING|RESOLVED|DISMISSED)$")
    admin_action: str = Field(..., min_length=3, max_length=500)


class AdminSuspendIn(BaseModel):
    reason: str = Field(..., min_length=3, max_length=400)


class JobPhotoOut(BaseModel):
    id: str
    url: str
    sort_order: int


class TimestampMixin(BaseModel):
    created_at: datetime
