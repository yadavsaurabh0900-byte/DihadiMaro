from fastapi import APIRouter, Depends, File, UploadFile
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.rate_limit import rate_limiter
from app.db.session import get_db
from app.models.entities import MediaAsset, User
from app.services.media import save_stripped_image

router = APIRouter(prefix="/media", tags=["Media"])


@router.post("/upload")
async def upload_image(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rate_limiter.check(f"media:{user.id}", 20, 60)
    content = await file.read()
    filename, safe_mime, size_bytes = save_stripped_image(content, file.content_type or "")
    url = f"/uploads/{filename}"
    asset = MediaAsset(
        owner_id=user.id,
        filename=filename,
        mime_type=safe_mime,
        size_bytes=size_bytes,
        url=url,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return {
        "id": asset.id,
        "url": asset.url,
        "mime_type": asset.mime_type,
        "size_bytes": asset.size_bytes,
        "exif_stripped": True,
    }
