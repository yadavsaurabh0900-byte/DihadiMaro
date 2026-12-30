import enum


class UserRole(str, enum.Enum):
    WORKER = "WORKER"
    HIRER = "HIRER"
    ADMIN = "ADMIN"


class UserStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    SUSPENDED = "SUSPENDED"
    DELETED = "DELETED"


class HirerType(str, enum.Enum):
    INDIVIDUAL = "INDIVIDUAL"
    CONTRACTOR = "CONTRACTOR"


class ProfileVisibility(str, enum.Enum):
    PUBLIC = "PUBLIC"
    HIDDEN = "HIDDEN"


class DurationUnit(str, enum.Enum):
    HOURS = "HOURS"
    DAYS = "DAYS"
    WEEKS = "WEEKS"


class JobStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    OPEN = "OPEN"
    PAUSED = "PAUSED"
    FILLED = "FILLED"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"
    HIDDEN = "HIDDEN"


class ApplicationStatus(str, enum.Enum):
    PENDING = "PENDING"
    ACCEPTED_AWAITING_CONFIRM = "ACCEPTED_AWAITING_CONFIRM"
    CONFIRMED = "CONFIRMED"
    REJECTED = "REJECTED"
    WITHDRAWN = "WITHDRAWN"
    EXPIRED = "EXPIRED"


class CounterOfferStatus(str, enum.Enum):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    WITHDRAWN = "WITHDRAWN"
    EXPIRED = "EXPIRED"


class CounterOfferExtra(str, enum.Enum):
    CHAI = "CHAI"
    LUNCH = "LUNCH"
    DRINKING_WATER = "DRINKING_WATER"
    TRANSPORT_ALLOWANCE = "TRANSPORT_ALLOWANCE"
    VIMAL = "VIMAL"
    CIGARETTE = "CIGARETTE"


class BookingStatus(str, enum.Enum):
    AWAITING_WORKER_CONFIRM = "AWAITING_WORKER_CONFIRM"
    CONFIRMED = "CONFIRMED"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETION_REQUESTED = "COMPLETION_REQUESTED"
    WORKER_MARKED_COMPLETE = "WORKER_MARKED_COMPLETE"
    HIRER_MARKED_COMPLETE = "HIRER_MARKED_COMPLETE"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class ReviewModerationStatus(str, enum.Enum):
    VISIBLE = "VISIBLE"
    FLAGGED = "FLAGGED"
    HIDDEN = "HIDDEN"
    APPEALED = "APPEALED"


class ReportTargetType(str, enum.Enum):
    JOB = "JOB"
    USER = "USER"
    REVIEW = "REVIEW"


class ReportStatus(str, enum.Enum):
    OPEN = "OPEN"
    REVIEWING = "REVIEWING"
    RESOLVED = "RESOLVED"
    DISMISSED = "DISMISSED"


ALLOWED_REVIEW_TAGS = [
    "Work Quality",
    "Punctuality",
    "Communication",
    "Reliability",
]

ALLOWED_EXTRAS_LABELS = {
    CounterOfferExtra.CHAI: "Chai",
    CounterOfferExtra.LUNCH: "Lunch",
    CounterOfferExtra.DRINKING_WATER: "Drinking Water",
    CounterOfferExtra.TRANSPORT_ALLOWANCE: "Transport Allowance",
    CounterOfferExtra.VIMAL: "Vimal",
    CounterOfferExtra.CIGARETTE: "Cigarette",
}
