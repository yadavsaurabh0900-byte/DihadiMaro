from fastapi import APIRouter

from app.api.v1 import (
    applications,
    auth,
    bargaining,
    bookings,
    jobs,
    media,
    notifications,
    profiles,
    reviews,
    safety_admin,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(profiles.router)
api_router.include_router(media.router)
api_router.include_router(jobs.router)
api_router.include_router(applications.router)
api_router.include_router(bargaining.router)
api_router.include_router(bookings.router)
api_router.include_router(reviews.router)
api_router.include_router(notifications.router)
api_router.include_router(safety_admin.router)
