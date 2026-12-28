from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_roles
from app.core.cache import cache
from app.core.database import get_db
from app.models.booking import Booking, Ground, Slot
from app.models.notification import NotificationLog
from app.models.tournament import Match, Tournament

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/overview")
async def get_admin_overview(
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    grounds_count = int(
        (await session.execute(select(func.count(Ground.id)).where(Ground.tenant_id == ctx.tenant_id))).scalar_one()
    )
    slots_count = int(
        (await session.execute(select(func.count(Slot.id)).where(Slot.tenant_id == ctx.tenant_id))).scalar_one()
    )
    confirmed_bookings = int(
        (
            await session.execute(
                select(func.count(Booking.id)).where(
                    and_(Booking.tenant_id == ctx.tenant_id, Booking.status == "CONFIRMED")
                )
            )
        ).scalar_one()
    )
    held_bookings = int(
        (
            await session.execute(
                select(func.count(Booking.id)).where(
                    and_(Booking.tenant_id == ctx.tenant_id, Booking.status == "HELD")
                )
            )
        ).scalar_one()
    )
    revenue = float(
        (
            await session.execute(
                select(func.coalesce(func.sum(Booking.amount), 0)).where(
                    and_(Booking.tenant_id == ctx.tenant_id, Booking.status == "CONFIRMED")
                )
            )
        ).scalar_one()
    )
    tournaments_count = int(
        (
            await session.execute(
                select(func.count(Tournament.id)).where(Tournament.tenant_id == ctx.tenant_id)
            )
        ).scalar_one()
    )
    live_matches = int(
        (
            await session.execute(
                select(func.count(Match.id)).where(
                    and_(Match.tenant_id == ctx.tenant_id, Match.status == "LIVE")
                )
            )
        ).scalar_one()
    )
    redis_ok = await cache.is_redis_connected()

    return {
        "tenant_id": ctx.tenant_id,
        "grounds_count": grounds_count,
        "slots_count": slots_count,
        "confirmed_bookings": confirmed_bookings,
        "held_bookings": held_bookings,
        "revenue_confirmed": revenue,
        "tournaments_count": tournaments_count,
        "live_matches": live_matches,
        "cache_mode": "redis" if redis_ok else "in_memory_fallback",
    }


@router.get("/notifications")
async def list_notification_logs(
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(
        select(NotificationLog)
        .where(NotificationLog.tenant_id == ctx.tenant_id)
        .order_by(NotificationLog.created_at.desc())
        .limit(50)
    )
    return [
        {
            "id": n.id,
            "channel": n.channel,
            "template_name": n.template_name,
            "recipient_masked": n.recipient_masked,
            "status": n.status,
            "payload_summary": n.payload_summary,
            "created_at": n.created_at,
        }
        for n in res.scalars().all()
    ]
