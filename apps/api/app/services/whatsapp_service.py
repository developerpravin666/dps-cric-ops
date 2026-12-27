from __future__ import annotations

import logging
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.logging import mask_phone
from app.models.notification import NotificationLog

logger = logging.getLogger(__name__)

APPROVED_TEMPLATES = {
    "booking_confirmed_v1",
    "booking_reminder_24h_v1",
    "booking_reminder_2h_v1",
    "match_live_alert_v1",
}


async def send_whatsapp_template(
    session: AsyncSession,
    tenant_id: str,
    to_phone: str | None,
    template_name: str,
    parameters: list[str],
    language_code: str = "en",
) -> NotificationLog:
    settings = get_settings()
    masked = mask_phone(to_phone)

    if not settings.whatsapp_access_token or not settings.whatsapp_phone_number_id or not to_phone:
        log = NotificationLog(
            tenant_id=tenant_id,
            channel="whatsapp",
            template_name=template_name,
            recipient_masked=masked,
            status="dry_run",
            payload_summary=f"template={template_name} params={parameters}",
        )
        session.add(log)
        await session.flush()
        return log

    url = (
        f"https://graph.facebook.com/{settings.whatsapp_api_version}/"
        f"{settings.whatsapp_phone_number_id}/messages"
    )
    payload = {
        "messaging_product": "whatsapp",
        "to": to_phone,
        "type": "template",
        "template": {
            "name": template_name,
            "language": {"code": language_code},
            "components": [
                {
                    "type": "body",
                    "parameters": [{"type": "text", "text": p} for p in parameters],
                }
            ],
        },
    }
    headers = {"Authorization": f"Bearer {settings.whatsapp_access_token}"}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(url, json=payload, headers=headers)
        data = resp.json() if resp.content else {}

    wamid = None
    messages = data.get("messages") or []
    if messages and isinstance(messages, list):
        wamid = messages[0].get("id")

    log = NotificationLog(
        tenant_id=tenant_id,
        channel="whatsapp",
        template_name=template_name,
        recipient_masked=masked,
        provider_message_id=wamid,
        status="sent" if resp.is_success else "failed",
        error_message=None if resp.is_success else str(data)[:500],
        payload_summary=f"template={template_name}",
    )
    session.add(log)
    await session.flush()
    return log


async def process_whatsapp_webhook(
    session: AsyncSession,
    tenant_id: str,
    payload: dict[str, Any],
) -> tuple[int, int]:
    """Process Meta WhatsApp webhook statuses/messages with strict wamid deduplication."""
    processed = 0
    deduplicated = 0

    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value = change.get("value", {})
            items = list(value.get("statuses", [])) + list(value.get("messages", []))
            for item in items:
                wamid = item.get("id")
                if not wamid:
                    continue
                existing = await session.execute(
                    select(NotificationLog).where(NotificationLog.provider_message_id == wamid)
                )
                if existing.scalar_one_or_none() is not None:
                    deduplicated += 1
                    continue

                status = item.get("status", "delivered")
                recipient = item.get("recipient_id") or item.get("from")
                log = NotificationLog(
                    tenant_id=tenant_id,
                    channel="whatsapp",
                    template_name="webhook_event",
                    recipient_masked=mask_phone(recipient),
                    provider_message_id=wamid,
                    status=status,
                    payload_summary=f"webhook status={status}",
                )
                session.add(log)
                await session.flush()
                processed += 1

    await session.commit()
    return processed, deduplicated
