from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "Dihadi Mart"
    ENV: str = "development"
    DEBUG: bool = True
    SECRET_KEY: str = "dev-only-insecure-change-me-in-production-the-hadi-mart-2026"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'hadimart_dev.db').as_posix()}"

    CORS_ORIGINS: str = (
        "https://localhost,http://localhost,"
        "http://localhost:5173,http://localhost:5174,"
        "http://127.0.0.1:5173,http://127.0.0.1:5174,"
        "http://localhost:4173,http://localhost:4174"
    )

    # OTP settings
    OTP_PROVIDER: str = "dev_local"
    DEV_OTP_ECHO: bool = True
    OTP_EXPIRE_SECONDS: int = 300
    OTP_RESEND_SECONDS: int = 30
    OTP_MAX_ATTEMPTS: int = 5
    OTP_RATE_LIMIT_PER_HOUR: int = 8

    # Real Email OTP (SMTP — e.g. Gmail App Password)
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    # Real SMS OTP (msg91 | twilio | none)
    SMS_PROVIDER: str = "none"
    MSG91_AUTH_KEY: str = ""
    MSG91_TEMPLATE_ID: str = ""
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_FROM: str = ""

    # Google Sign-In (OAuth2 Client ID)
    GOOGLE_CLIENT_ID: str = ""

    # Business rules (baseline approved in Phase 0)
    WAGE_MIN_INR: int = 100
    WAGE_MAX_INR: int = 10000
    BHAAV_MAX_INCREASE_INR: int = 300
    BHAAV_MAX_INCREASE_PCT: int = 50
    BHAAV_STEP_INR: int = 10
    JOB_EXPIRY_DAYS: int = 14
    REVIEW_MIN_THRESHOLD: int = 1
    MAX_WORKERS_INDIVIDUAL: int = 10
    MAX_WORKERS_CONTRACTOR: int = 100
    MAX_JOB_PHOTOS: int = 5
    MAX_PHOTO_SIZE_BYTES: int = 5 * 1024 * 1024  # 5 MB

    UPLOAD_DIR: str = str(BASE_DIR / "uploads")
    PUBLIC_BASE_URL: str = "http://localhost:8000"

    # Rate limits (per user / IP window)
    RATE_LIMIT_WINDOW_SECONDS: int = 60
    RATE_LIMIT_DEFAULT_MAX: int = 120
    RATE_LIMIT_WRITE_MAX: int = 30

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.ENV.lower() in {"prod", "production"}


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.is_production:
        if "dev-only-insecure" in settings.SECRET_KEY:
            raise RuntimeError("SECRET_KEY must be set in production!")
        if settings.DEV_OTP_ECHO:
            raise RuntimeError("DEV_OTP_ECHO must be false in production!")
    return settings
