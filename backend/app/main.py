from contextlib import asynccontextmanager
import logging
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.db.session import Base, engine
import app.models  # noqa: F401

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    if not settings.is_production:
        Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title="DihadiMaro API",
    version="1.0.0",
    lifespan=lifespan,
    description=(
        "DihadiMaro — Direct-connection daily-wage labour marketplace API. "
        "Payments are settled directly between hirer and worker."
    ),
)

install_error_handlers(app)

app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def security_headers_middleware(request, call_next):
    content_length = request.headers.get("content-length")
    if content_length and content_length.isdigit() and int(content_length) > 15 * 1024 * 1024:
        from fastapi.responses import JSONResponse
        return JSONResponse(
            status_code=413,
            content={"error": {"code": "PAYLOAD_TOO_LARGE", "message": "Request body exceeds 15 MB limit."}},
        )

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Permissions-Policy"] = "geolocation=(self), microphone=(self), camera=(self)"
    response.headers["Content-Security-Policy"] = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self';"
    if settings.is_production:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/uploads/"):
        response.headers["Cache-Control"] = "public, max-age=604800, immutable"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

upload_path = Path(settings.UPLOAD_DIR)
upload_path.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(upload_path)), name="uploads")

app.include_router(api_router)


from fastapi.responses import HTMLResponse


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "env": settings.ENV,
        "otp_mode": "dev_echo" if (settings.DEV_OTP_ECHO and not settings.is_production) else "provider",
    }


@app.get("/privacy", response_class=HTMLResponse)
def privacy_policy():
    return """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>DihadiMaro — Privacy Policy</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 720px; margin: 0 auto; padding: 24px 18px; color: #0f1e2e; line-height: 1.6; background: #f6f4ef; }
    .card { background: #fff; border: 1px solid #d7dde3; border-radius: 12px; padding: 22px; }
    h1 { margin-top: 0; color: #0f1e2e; }
    h2 { margin-top: 22px; font-size: 18px; color: #0b7a69; }
    p, li { color: #2b3e52; font-size: 15px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Privacy Policy — DihadiMaro</h1>
    <p><strong>Effective Date:</strong> January 2027</p>
    <p>DihadiMaro connects daily-wage workers (Majdoors) and Hirers directly with zero middlemen. This policy explains what information we collect and how we protect it.</p>
    <h2>1. Information We Collect</h2>
    <ul>
      <li><strong>Account Details:</strong> Email address, display name, profile photo, and optional contact phone number provided during Google Sign-In, Email OTP login, or profile updates.</li>
      <li><strong>Location Data:</strong> Approximate area or GPS coordinates (only with your permission) to show nearby daily-wage work listings. Exact worksite addresses are revealed only after a booking is confirmed.</li>
      <li><strong>Media &amp; Audio:</strong> Worksite photos you choose to upload and microphone audio used solely for speech-to-text job descriptions.</li>
      <li><strong>Work Activity:</strong> Job postings, applications, bookings, ratings, reviews, and support reports.</li>
    </ul>
    <h2>2. How We Use Information</h2>
    <p>We use your data solely to operate DihadiMaro, verify accounts, match workers with nearby jobs, enable direct phone contact between confirmed parties, send notifications, and maintain platform safety. We never sell your personal data.</p>
    <h2>3. Data Security &amp; Retention</h2>
    <p>All network communication uses HTTPS encryption. Tokens and credentials are protected securely. Exact worksite addresses remain private until a booking is confirmed.</p>
    <h2>4. Account &amp; Data Deletion</h2>
    <p>You can delete your reviews anytime inside the app. To request complete account and data deletion, contact us at <a href="mailto:yadavsaurabh0900@gmail.com">yadavsaurabh0900@gmail.com</a> from your registered email address.</p>
    <h2>5. Contact Us</h2>
    <p>Email: <a href="mailto:yadavsaurabh0900@gmail.com">yadavsaurabh0900@gmail.com</a></p>
  </div>
</body>
</html>"""
