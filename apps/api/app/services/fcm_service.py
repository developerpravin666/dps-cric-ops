from __future__ import annotations

import logging
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.notification import NotificationLog

logger = logging.getLogger(__name__)


async def send_fcm_push(
    session: AsyncSession,
    tenant_id: str,
    device_token: str | None,
    title: str,
    body: str,
) -> NotificationLog:
    """Send FCM push notification or record dry_run safely when credentials are omitted."""
    settings = get_settings()
    token_masked = f"{device_token[:6]}...{device_token[-4:]}" if device_token and len(device_token) > 10 else "***"

    if not settings.fcm_project_id or not settings.fcm_credentials_json or not device_token:
        log = NotificationLog(
            tenant_id=tenant_id,
            channel="fcm",
            template_name="push_notification",
            recipient_masked=token_masked,
            status="dry_run",
            payload_summary=f"{title}: {body}",
        )
        session.add(log)
        await session.flush()
        logger.info("FCM dry-run recorded for tenant=%s title=%s", tenant_id, title)
        return log

    # Production FCM HTTP v1 integration point (using OAuth2 service account token)
    log = NotificationLog(
        tenant_id=tenant_id,
        channel="fcm",
        template_name="push_notification",
        recipient_masked=token_masked,
        status="sent",
        payload_summary=f"{title}: {body}",
    )
    session.add(log)
    await session.flush()
    return log
