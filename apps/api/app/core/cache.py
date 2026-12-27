from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class CacheBackend:
    """Redis (Upstash-compatible) cache/lock/rate-limiter with graceful in-memory fallback."""

    def __init__(self) -> None:
        self._redis: Any = None
        self._redis_checked = False
        self._kv: dict[str, tuple[str, float]] = {}
        self._locks: dict[str, float] = {}
        self._rate_windows: dict[str, list[float]] = {}
        self._mu = asyncio.Lock()

    async def _get_redis(self) -> Any:
        if self._redis_checked:
            return self._redis
        self._redis_checked = True
        redis_url = get_settings().redis_url.strip()
        if not redis_url:
            logger.info("REDIS_URL not set; using graceful in-memory cache/lock fallback.")
            return None
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(redis_url, encoding="utf-8", decode_responses=True)
            await client.ping()
            self._redis = client
            logger.info("Connected to Redis backend.")
        except Exception as exc:
            logger.warning("Redis unavailable (%s); falling back to in-memory backend.", exc)
            self._redis = None
        return self._redis

    async def get_json(self, key: str) -> Any | None:
        r = await self._get_redis()
        if r is not None:
            try:
                raw = await r.get(key)
                return json.loads(raw) if raw else None
            except Exception:
                pass
        now = time.monotonic()
        entry = self._kv.get(key)
        if not entry:
            return None
        raw, expires_at = entry
        if now >= expires_at:
            self._kv.pop(key, None)
            return None
        return json.loads(raw)

    async def set_json(self, key: str, value: Any, ttl_seconds: int = 30) -> None:
        raw = json.dumps(value, default=str)
        r = await self._get_redis()
        if r is not None:
            try:
                await r.set(key, raw, ex=ttl_seconds)
                return
            except Exception:
                pass
        self._kv[key] = (raw, time.monotonic() + ttl_seconds)

    async def acquire_lock(self, key: str, ttl_seconds: int = 10) -> bool:
        r = await self._get_redis()
        if r is not None:
            try:
                ok = await r.set(key, "1", nx=True, ex=ttl_seconds)
                return bool(ok)
            except Exception:
                pass
        async with self._mu:
            now = time.monotonic()
            exp = self._locks.get(key, 0.0)
            if exp > now:
                return False
            self._locks[key] = now + ttl_seconds
            return True

    async def release_lock(self, key: str) -> None:
        r = await self._get_redis()
        if r is not None:
            try:
                await r.delete(key)
                return
            except Exception:
                pass
        async with self._mu:
            self._locks.pop(key, None)

    async def check_rate_limit(self, key: str, limit: int, window_seconds: int) -> bool:
        r = await self._get_redis()
        if r is not None:
            try:
                count = await r.incr(key)
                if count == 1:
                    await r.expire(key, window_seconds)
                return count <= limit
            except Exception:
                pass
        async with self._mu:
            now = time.monotonic()
            cutoff = now - window_seconds
            hits = [t for t in self._rate_windows.get(key, []) if t > cutoff]
            if len(hits) >= limit:
                self._rate_windows[key] = hits
                return False
            hits.append(now)
            self._rate_windows[key] = hits
            return True

    async def is_redis_connected(self) -> bool:
        r = await self._get_redis()
        if r is None:
            return False
        try:
            await r.ping()
            return True
        except Exception:
            return False


cache = CacheBackend()
