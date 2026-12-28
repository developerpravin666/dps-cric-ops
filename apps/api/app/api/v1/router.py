from __future__ import annotations

from fastapi import APIRouter

from app.api.v1 import admin, auth, bookings, health, players, scoring, teams, tenants, tournaments, webhooks

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(tenants.router)
api_router.include_router(bookings.router)
api_router.include_router(players.router)
api_router.include_router(teams.router)
api_router.include_router(tournaments.router)
api_router.include_router(scoring.router)
api_router.include_router(admin.router)
api_router.include_router(webhooks.router)
