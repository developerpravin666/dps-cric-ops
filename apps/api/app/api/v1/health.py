from __future__ import annotations

from fastapi import APIRouter

from app.core.cache import cache

router = APIRouter(tags=["health"])


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/health/ready")
async def readiness() -> dict[str, object]:
    redis_ok = await cache.is_redis_connected()
    return {
        "status": "ready",
        "redis_connected": redis_ok,
        "cache_mode": "redis" if redis_ok else "in_memory_fallback",
    }
