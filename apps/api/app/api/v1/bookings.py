from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, resolve_public_tenant
from app.core.database import get_db
from app.models.booking import Booking, Ground, Slot
from app.models.tenant import Tenant
from app.schemas.booking import BookingOut, GroundOut, HoldBookingRequest, SlotOut
from app.services.booking_service import cancel_booking, confirm_booking, hold_slot

router = APIRouter(prefix="/bookings", tags=["bookings"])


@router.get("/public/{tenant_slug}/grounds", response_model=list[GroundOut])
async def list_public_grounds(
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[GroundOut]:
    res = await session.execute(
        select(Ground).where(and_(Ground.tenant_id == tenant.id, Ground.is_published.is_(True)))
    )
    return [GroundOut.model_validate(g) for g in res.scalars().all()]


@router.get("/public/{tenant_slug}/grounds/{ground_id}/slots", response_model=list[SlotOut])
async def list_ground_slots(
    ground_id: str,
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[SlotOut]:
    now = datetime.now(timezone.utc)
    slot_res = await session.execute(
        select(Slot)
        .where(and_(Slot.tenant_id == tenant.id, Slot.ground_id == ground_id))
        .order_by(Slot.start_time.asc())
    )
    slots = slot_res.scalars().all()

    booking_res = await session.execute(
        select(Booking).where(
            and_(
                Booking.tenant_id == tenant.id,
                Booking.ground_id == ground_id,
                Booking.status.in_(["HELD", "CONFIRMED"]),
            )
        )
    )
    active_by_slot: dict[str, str] = {}
    for b in booking_res.scalars().all():
        if b.status == "HELD" and b.hold_expires_at:
            exp = b.hold_expires_at if b.hold_expires_at.tzinfo else b.hold_expires_at.replace(tzinfo=timezone.utc)
            if exp <= now:
                continue
        active_by_slot[b.slot_id] = b.status

    out: list[SlotOut] = []
    for s in slots:
        status = active_by_slot.get(s.id)
        out.append(
            SlotOut(
                id=s.id,
                ground_id=s.ground_id,
                start_time=s.start_time,
                end_time=s.end_time,
                price=float(s.price),
                is_available=(not s.is_blocked and status is None),
                active_booking_status=status,
            )
        )
    return out


@router.post("/hold", response_model=BookingOut, status_code=201)
async def create_hold(
    payload: HoldBookingRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    key = idempotency_key or payload.idempotency_key
    booking = await hold_slot(session, ctx.tenant_id, ctx.user_id, payload.ground_id, payload.slot_id, key)
    return BookingOut.model_validate(booking)


@router.post("/{booking_id}/confirm", response_model=BookingOut)
async def confirm(
    booking_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = await confirm_booking(session, ctx.tenant_id, booking_id)
    return BookingOut.model_validate(booking)


@router.post("/{booking_id}/cancel", response_model=BookingOut)
async def cancel(
    booking_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = await cancel_booking(session, ctx.tenant_id, booking_id)
    return BookingOut.model_validate(booking)
