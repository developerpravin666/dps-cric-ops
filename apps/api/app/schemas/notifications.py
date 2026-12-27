from __future__ import annotations

from pydantic import BaseModel


class WebhookAckResponse(BaseModel):
    status: str
    processed: int
    deduplicated: int
