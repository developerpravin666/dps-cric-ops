from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db, set_tenant_context
from app.core.errors import AppError
from app.core.security import verify_whatsapp_signature
from app.schemas.notifications import WebhookAckResponse
from app.services.whatsapp_service import process_whatsapp_webhook

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


@router.get("/whatsapp")
async def verify_whatsapp_webhook(
    hub_mode: str = Query(default="", alias="hub.mode"),
    hub_verify_token: str = Query(default="", alias="hub.verify_token"),
    hub_challenge: str = Query(default="", alias="hub.challenge"),
) -> Response:
    settings = get_settings()
    if hub_mode == "subscribe" and hub_verify_token == settings.whatsapp_verify_token:
        return Response(content=hub_challenge, media_type="text/plain")
    raise AppError("WEBHOOK_INVALID_SIGNATURE", "Invalid verify token.", status_code=403)


@router.post("/whatsapp/{tenant_id}", response_model=WebhookAckResponse)
async def receive_whatsapp_webhook(
    tenant_id: str,
    request: Request,
    x_hub_signature_256: str | None = Header(default=None, alias="X-Hub-Signature-256"),
    session: AsyncSession = Depends(get_db),
) -> WebhookAckResponse:
    settings = get_settings()
    raw_body = await request.body()
    if not verify_whatsapp_signature(raw_body, x_hub_signature_256, settings.whatsapp_app_secret):
        raise AppError("WEBHOOK_INVALID_SIGNATURE", "Invalid X-Hub-Signature-256.", status_code=401)

    await set_tenant_context(session, tenant_id)
    payload = json.loads(raw_body.decode("utf-8"))
    processed, deduplicated = await process_whatsapp_webhook(session, tenant_id, payload)
    return WebhookAckResponse(status="ok", processed=processed, deduplicated=deduplicated)
