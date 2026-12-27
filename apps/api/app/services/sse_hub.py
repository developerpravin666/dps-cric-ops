from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from collections.abc import AsyncGenerator
from typing import Any


class LiveScoreSSEHub:
    """Lightweight in-process SSE fan-out hub for free-tier live scoreboard streaming."""

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)

    async def publish(self, match_id: str, snapshot: dict[str, Any]) -> None:
        payload = json.dumps(snapshot, default=str)
        dead: list[asyncio.Queue[str]] = []
        for queue in self._subscribers.get(match_id, set()):
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:
                dead.append(queue)
        for q in dead:
            self._subscribers[match_id].discard(q)

    async def subscribe(self, match_id: str) -> AsyncGenerator[str, None]:
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=32)
        self._subscribers[match_id].add(queue)
        try:
            yield ": connected\n\n"
            while True:
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield f"event: snapshot\ndata: {data}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            self._subscribers[match_id].discard(queue)


sse_hub = LiveScoreSSEHub()
