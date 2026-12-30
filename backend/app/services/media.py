from io import BytesIO
from pathlib import Path
from typing import Tuple
import uuid

from PIL import Image, ImageOps

from app.core.config import get_settings
from app.core.errors import AppError

ALLOWED_MIME_TO_FORMAT = {
    "image/jpeg": ("JPEG", ".jpg"),
    "image/png": ("PNG", ".png"),
    "image/webp": ("WEBP", ".webp"),
}


def save_stripped_image(content: bytes, declared_mime: str) -> Tuple[str, str, int]:
    """Validate actual image bytes, strip EXIF/GPS metadata, compress, and store locally.
    Returns (stored_filename, safe_mime_type, final_size_bytes)."""
    settings = get_settings()
    if len(content) == 0:
        raise AppError(400, "EMPTY_IMAGE", "Uploaded image file is empty.")
    if len(content) > settings.MAX_PHOTO_SIZE_BYTES:
        raise AppError(
            400,
            "IMAGE_TOO_LARGE",
            f"Image must be {settings.MAX_PHOTO_SIZE_BYTES // (1024 * 1024)} MB or smaller.",
        )

    mime = (declared_mime or "").lower().split(";")[0].strip()
    if mime not in ALLOWED_MIME_TO_FORMAT:
        raise AppError(400, "INVALID_IMAGE_TYPE", "Only JPEG, PNG, and WebP images are allowed.")

    try:
        with Image.open(BytesIO(content)) as raw_img:
            detected_format = (raw_img.format or "").upper()
            if detected_format not in {"JPEG", "PNG", "WEBP"}:
                raise AppError(400, "INVALID_IMAGE_TYPE", "File contents are not a valid image.")
            # Apply orientation, then copy pixel data into a clean image without EXIF/metadata
            oriented = ImageOps.exif_transpose(raw_img)
            oriented.thumbnail((1400, 1400))
            if detected_format == "JPEG" and oriented.mode not in ("RGB", "L"):
                oriented = oriented.convert("RGB")
            elif detected_format in ("PNG", "WEBP") and oriented.mode == "P":
                oriented = oriented.convert("RGBA")

            clean = Image.new(oriented.mode, oriented.size)
            clean.paste(oriented)

            out = BytesIO()
            if detected_format == "JPEG":
                clean.save(out, format="JPEG", quality=82, optimize=True)
                ext, safe_mime = ".jpg", "image/jpeg"
            elif detected_format == "WEBP":
                clean.save(out, format="WEBP", quality=82, method=4)
                ext, safe_mime = ".webp", "image/webp"
            else:
                clean.save(out, format="PNG", optimize=True)
                ext, safe_mime = ".png", "image/png"
    except AppError:
        raise
    except Exception:
        raise AppError(400, "INVALID_IMAGE", "Could not process image. Please choose a valid photo.")

    upload_dir = Path(settings.UPLOAD_DIR)
    upload_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{ext}"
    data = out.getvalue()
    (upload_dir / filename).write_bytes(data)
    return filename, safe_mime, len(data)
