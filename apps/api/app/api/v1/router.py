from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import auth, bookings, health, scoring, tournaments, webhooks

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(bookings.router)
api_router.include_router(tournaments.router)
api_router.include_router(scoring.router)
api_router.include_router(webhooks.router)
