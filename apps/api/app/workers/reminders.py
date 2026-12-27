"""Scheduled reminder worker for 24h and 2h pre-slot WhatsApp + FCM notifications.

Run via cron / Render Cron / GitHub Actions:
    python -m app.workers.reminders
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, select

from app.core.database import get_session_factory
from app.core.logging import configure_logging
from app.models.booking import Booking, Slot
from app.models.tenant import User
from app.services.fcm_service import send_fcm_push
from app.services.whatsapp_service import send_whatsapp_template

logger = logging.getLogger(__name__)


async def dispatch_due_reminders() -> dict[str, int]:
    now = datetime.now(timezone.utc)
    counts = {"reminder_24h": 0, "reminder_2h": 0}
    factory = get_session_factory()

    async with factory() as session:
        result = await session.execute(
            select(Booking, Slot, User)
            .join(Slot, Booking.slot_id == Slot.id)
            .join(User, Booking.booked_by_user_id == User.id)
            .where(and_(Booking.status == "CONFIRMED", Slot.start_time > now))
        )
        rows = result.all()

        for booking, slot, user in rows:
            start = slot.start_time
            if start.tzinfo is None:
                start = start.replace(tzinfo=timezone.utc)
            delta = start - now

            if timedelta(hours=2) < delta <= timedelta(hours=24) and not booking.reminder_24h_sent:
                await send_whatsapp_template(
                    session,
                    booking.tenant_id,
                    user.phone,
                    "booking_reminder_24h_v1",
                    [user.full_name, start.strftime("%Y-%m-%d %H:%M UTC")],
                )
                await send_fcm_push(
                    session,
                    booking.tenant_id,
                    user.fcm_token,
                    "Match Slot Tomorrow",
                    f"Your cricket slot starts at {start.strftime('%H:%M UTC')}.",
                )
                booking.reminder_24h_sent = True
                counts["reminder_24h"] += 1

            elif timedelta(minutes=0) < delta <= timedelta(hours=2) and not booking.reminder_2h_sent:
                await send_whatsapp_template(
                    session,
                    booking.tenant_id,
                    user.phone,
                    "booking_reminder_2h_v1",
                    [user.full_name, start.strftime("%Y-%m-%d %H:%M UTC")],
                )
                await send_fcm_push(
                    session,
                    booking.tenant_id,
                    user.fcm_token,
                    "Match Slot in 2 Hours",
                    "Gear up! Your booked ground slot starts soon.",
                )
                booking.reminder_2h_sent = True
                counts["reminder_2h"] += 1

        await session.commit()

    logger.info("Reminder worker completed: %s", counts)
    return counts


if __name__ == "__main__":
    configure_logging()
    asyncio.run(dispatch_due_reminders())
