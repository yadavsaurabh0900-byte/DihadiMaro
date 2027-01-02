import logging
import smtplib
from email.message import EmailMessage

import httpx

from app.core.config import get_settings
from app.core.errors import AppError

logger = logging.getLogger(__name__)


def send_email_otp(to_email: str, code: str) -> bool:
    """Send real 6-digit OTP via Gmail SMTP (auto-tries STARTTLS 587 and SSL 465).
    No third-party email API required."""
    s = get_settings()
    smtp_password = (s.SMTP_PASSWORD or "").replace(" ", "").strip()
    if not (s.SMTP_HOST and s.SMTP_USER and smtp_password):
        return False

    msg = EmailMessage()
    msg["Subject"] = f"{code} is your DihadiMaro verification code"
    msg["From"] = s.SMTP_FROM or s.SMTP_USER
    msg["To"] = to_email
    msg.set_content(
        f"Your DihadiMaro OTP is: {code}\n\n"
        f"This code expires in {s.OTP_EXPIRE_SECONDS // 60} minutes. "
        "Do not share it with anyone."
    )

    last_exc: Exception | None = None
    attempts = [(s.SMTP_PORT, s.SMTP_PORT == 465)]
    if s.SMTP_PORT != 465:
        attempts.append((465, True))
    elif s.SMTP_PORT != 587:
        attempts.append((587, False))

    for port, use_ssl in attempts:
        try:
            if use_ssl:
                with smtplib.SMTP_SSL(s.SMTP_HOST, port, timeout=15) as server:
                    server.login(s.SMTP_USER, smtp_password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(s.SMTP_HOST, port, timeout=15) as server:
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                    server.login(s.SMTP_USER, smtp_password)
                    server.send_message(msg)
            logger.info("OTP email sent to %s via %s:%s (ssl=%s)", to_email, s.SMTP_HOST, port, use_ssl)
            return True
        except Exception as exc:
            last_exc = exc
            logger.warning("SMTP OTP send failed on %s:%s (ssl=%s): %s", s.SMTP_HOST, port, use_ssl, exc)

    logger.error("All SMTP attempts failed for %s: %s", to_email, last_exc)
    raise AppError(502, "EMAIL_DELIVERY_FAILED", "Could not send OTP email. Check SMTP settings.")


def send_sms_otp(to_phone: str, code: str) -> bool:
    """Send real 6-digit OTP via MSG91 or Twilio if configured. Returns True if sent externally."""
    s = get_settings()
    provider = (s.SMS_PROVIDER or "none").lower()
    if provider == "none":
        return False

    if provider == "msg91":
        if not (s.MSG91_AUTH_KEY and s.MSG91_TEMPLATE_ID):
            raise AppError(500, "SMS_CONFIG_MISSING", "MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required.")
        mobile = to_phone.lstrip("+")
        try:
            resp = httpx.post(
                "https://control.msg91.com/api/v5/otp",
                headers={"authkey": s.MSG91_AUTH_KEY, "Content-Type": "application/json"},
                json={"template_id": s.MSG91_TEMPLATE_ID, "mobile": mobile, "otp": code},
                timeout=10,
            )
            if resp.status_code >= 400:
                raise AppError(502, "SMS_DELIVERY_FAILED", "MSG91 rejected the OTP request.")
            return True
        except AppError:
            raise
        except Exception as exc:
            logger.exception("MSG91 OTP failed: %s", exc)
            raise AppError(502, "SMS_DELIVERY_FAILED", "Could not reach SMS provider.")

    if provider == "twilio":
        if not (s.TWILIO_ACCOUNT_SID and s.TWILIO_AUTH_TOKEN and s.TWILIO_FROM):
            raise AppError(500, "SMS_CONFIG_MISSING", "Twilio credentials are required in .env.")
        try:
            resp = httpx.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{s.TWILIO_ACCOUNT_SID}/Messages.json",
                auth=(s.TWILIO_ACCOUNT_SID, s.TWILIO_AUTH_TOKEN),
                data={
                    "From": s.TWILIO_FROM,
                    "To": to_phone,
                    "Body": f"Your DihadiMaro OTP is {code}. Valid for 5 minutes.",
                },
                timeout=10,
            )
            if resp.status_code >= 400:
                raise AppError(502, "SMS_DELIVERY_FAILED", "Twilio rejected the SMS request.")
            return True
        except AppError:
            raise
        except Exception as exc:
            logger.exception("Twilio OTP failed: %s", exc)
            raise AppError(502, "SMS_DELIVERY_FAILED", "Could not reach Twilio SMS provider.")

    raise AppError(500, "UNSUPPORTED_SMS_PROVIDER", f"Unsupported SMS_PROVIDER: {provider}")
