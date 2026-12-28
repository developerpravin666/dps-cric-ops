from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_roles, resolve_public_tenant
from app.core.database import get_db
from app.core.errors import AppError
from app.models.booking import Booking, Ground, Slot, Surface
from app.models.tenant import Tenant
from app.schemas.booking import (
    BookingOut,
    ConfirmBookingRequest,
    GenerateSlotsRequest,
    GroundCreate,
    GroundOut,
    GroundUpdate,
    HoldBookingRequest,
    SlotOut,
    SurfaceCreate,
    SurfaceOut,
    SurfaceUpdate,
)
from app.services.booking_service import cancel_booking, confirm_booking, expire_stale_holds, hold_slot

router = APIRouter(prefix="/bookings", tags=["bookings"])


@router.get("/public/{tenant_slug}/surfaces", response_model=list[SurfaceOut])
async def list_public_surfaces(
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[SurfaceOut]:
    res = await session.execute(
        select(Surface)
        .where(and_(Surface.tenant_id == tenant.id, Surface.is_active.is_(True)))
        .order_by(Surface.label.asc())
    )
    return [SurfaceOut.model_validate(s) for s in res.scalars().all()]


@router.post("/surfaces", response_model=SurfaceOut, status_code=201)
async def create_surface(
    payload: SurfaceCreate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> SurfaceOut:
    existing = await session.execute(
        select(Surface).where(and_(Surface.tenant_id == ctx.tenant_id, Surface.code == payload.code))
    )
    if existing.scalar_one_or_none() is not None:
        raise AppError("SURFACE_EXISTS", f"Surface code '{payload.code}' already exists.", status_code=409)

    surface = Surface(
        tenant_id=ctx.tenant_id,
        code=payload.code,
        label=payload.label,
        is_active=True,
    )
    session.add(surface)
    await session.flush()
    await session.refresh(surface)
    out = SurfaceOut.model_validate(surface)
    await session.commit()
    return out


@router.put("/surfaces/{surface_id}", response_model=SurfaceOut)
async def update_surface(
    surface_id: str,
    payload: SurfaceUpdate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> SurfaceOut:
    res = await session.execute(
        select(Surface).where(and_(Surface.tenant_id == ctx.tenant_id, Surface.id == surface_id))
    )
    surface = res.scalar_one_or_none()
    if surface is None:
        raise AppError("SURFACE_NOT_FOUND", "Surface not found.", status_code=404)

    surface.label = payload.label
    surface.is_active = payload.is_active
    await session.flush()
    await session.refresh(surface)
    out = SurfaceOut.model_validate(surface)
    await session.commit()
    return out


@router.get("/surfaces", response_model=list[SurfaceOut])
async def list_all_surfaces(
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> list[SurfaceOut]:
    res = await session.execute(
        select(Surface)
        .where(Surface.tenant_id == ctx.tenant_id)
        .order_by(Surface.label.asc())
    )
    return [SurfaceOut.model_validate(s) for s in res.scalars().all()]


@router.delete("/surfaces/{surface_id}")
async def delete_surface(
    surface_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Surface).where(and_(Surface.tenant_id == ctx.tenant_id, Surface.id == surface_id))
    )
    surface = res.scalar_one_or_none()
    if surface is None:
        raise AppError("SURFACE_NOT_FOUND", "Surface not found.", status_code=404)
    await session.delete(surface)
    await session.commit()
    return {"deleted": True, "id": surface_id}


@router.get("/grounds", response_model=list[GroundOut])
async def list_all_grounds(
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> list[GroundOut]:
    res = await session.execute(
        select(Ground)
        .where(Ground.tenant_id == ctx.tenant_id)
        .order_by(Ground.created_at.desc())
    )
    return [GroundOut.model_validate(g) for g in res.scalars().all()]


@router.get("/public/{tenant_slug}/grounds", response_model=list[GroundOut])
async def list_public_grounds(
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[GroundOut]:
    res = await session.execute(
        select(Ground)
        .where(and_(Ground.tenant_id == tenant.id, Ground.is_published.is_(True)))
        .order_by(Ground.created_at.asc())
    )
    return [GroundOut.model_validate(g) for g in res.scalars().all()]


@router.post("/grounds", response_model=GroundOut, status_code=201)
async def create_ground(
    payload: GroundCreate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> GroundOut:
    # Case-insensitive duplicate ground name check within the tenant schema
    dup_res = await session.execute(
        select(Ground).where(
            and_(
                Ground.tenant_id == ctx.tenant_id,
                func.lower(Ground.name) == payload.name.strip().lower(),
            )
        )
    )
    if dup_res.scalar_one_or_none() is not None:
        raise AppError(
            "GROUND_EXISTS",
            f"Ground '{payload.name.strip()}' already exists.",
            status_code=409,
        )

    ground = Ground(
        tenant_id=ctx.tenant_id,
        name=payload.name.strip(),
        location=payload.location.strip(),
        surface=payload.surface,
        hourly_rate=payload.hourly_rate,
        currency=payload.currency,
        has_floodlights=payload.has_floodlights,
        is_published=True,
    )
    session.add(ground)
    await session.flush()
    await session.refresh(ground)
    out = GroundOut.model_validate(ground)
    await session.commit()
    return out


@router.put("/grounds/{ground_id}", response_model=GroundOut)
async def update_ground(
    ground_id: str,
    payload: GroundUpdate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> GroundOut:
    res = await session.execute(
        select(Ground).where(and_(Ground.tenant_id == ctx.tenant_id, Ground.id == ground_id))
    )
    ground = res.scalar_one_or_none()
    if ground is None:
        raise AppError("GROUND_NOT_FOUND", "Ground not found.", status_code=404)

    # Check duplicate name against other grounds
    dup_res = await session.execute(
        select(Ground).where(
            and_(
                Ground.tenant_id == ctx.tenant_id,
                Ground.id != ground_id,
                func.lower(Ground.name) == payload.name.strip().lower(),
            )
        )
    )
    if dup_res.scalar_one_or_none() is not None:
        raise AppError(
            "GROUND_EXISTS",
            f"Ground '{payload.name.strip()}' already exists.",
            status_code=409,
        )

    ground.name = payload.name.strip()
    ground.location = payload.location.strip()
    ground.surface = payload.surface
    ground.hourly_rate = payload.hourly_rate
    ground.has_floodlights = payload.has_floodlights
    ground.is_published = payload.is_published
    await session.flush()
    await session.refresh(ground)
    out = GroundOut.model_validate(ground)
    await session.commit()
    return out


@router.delete("/grounds/{ground_id}")
async def delete_ground(
    ground_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Ground).where(and_(Ground.tenant_id == ctx.tenant_id, Ground.id == ground_id))
    )
    ground = res.scalar_one_or_none()
    if ground is None:
        raise AppError("GROUND_NOT_FOUND", "Ground not found.", status_code=404)

    has_bookings = (
        await session.execute(
            select(Booking.id).where(and_(Booking.tenant_id == ctx.tenant_id, Booking.ground_id == ground_id)).limit(1)
        )
    ).scalar_one_or_none()
    if has_bookings is not None:
        ground.is_published = False
        await session.commit()
        return {"deleted": False, "deactivated": True, "id": ground_id}

    await session.delete(ground)
    await session.commit()
    return {"deleted": True, "deactivated": False, "id": ground_id}


@router.post("/grounds/{ground_id}/slots/generate", response_model=list[SlotOut], status_code=201)
async def generate_slots(
    ground_id: str,
    payload: GenerateSlotsRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> list[SlotOut]:
    g_res = await session.execute(
        select(Ground).where(and_(Ground.tenant_id == ctx.tenant_id, Ground.id == ground_id))
    )
    ground = g_res.scalar_one_or_none()
    if ground is None:
        raise AppError("GROUND_NOT_FOUND", "Ground not found.", status_code=404)

    day = datetime.strptime(payload.date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    created: list[SlotOut] = []
    slot_price = payload.price if payload.price is not None else float(ground.hourly_rate) * payload.duration_hours

    hour = payload.start_hour
    while hour + payload.duration_hours <= payload.end_hour:
        start_time = day + timedelta(hours=hour)
        end_time = start_time + timedelta(hours=payload.duration_hours)
        existing = await session.execute(
            select(Slot).where(
                and_(
                    Slot.tenant_id == ctx.tenant_id,
                    Slot.ground_id == ground_id,
                    Slot.start_time == start_time,
                    Slot.end_time == end_time,
                )
            )
        )
        slot = existing.scalar_one_or_none()
        if slot is None:
            slot = Slot(
                tenant_id=ctx.tenant_id,
                ground_id=ground_id,
                start_time=start_time,
                end_time=end_time,
                price=slot_price,
            )
            session.add(slot)
            await session.flush()
            created.append(
                SlotOut(
                    id=slot.id,
                    ground_id=slot.ground_id,
                    start_time=slot.start_time,
                    end_time=slot.end_time,
                    price=float(slot.price),
                    is_available=True,
                )
            )
        hour += payload.duration_hours

    await session.commit()
    return created


@router.get("/public/{tenant_slug}/grounds/{ground_id}/slots", response_model=list[SlotOut])
async def list_ground_slots(
    ground_id: str,
    date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[SlotOut]:
    await expire_stale_holds(session, tenant.id)
    now = datetime.now(timezone.utc)

    conditions = [Slot.tenant_id == tenant.id, Slot.ground_id == ground_id]
    if date:
        day_start = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        day_end = day_start + timedelta(days=1)
        conditions.extend([Slot.start_time >= day_start, Slot.start_time < day_end])

    slot_res = await session.execute(select(Slot).where(and_(*conditions)).order_by(Slot.start_time.asc()))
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
    active_by_slot: dict[str, Booking] = {}
    for b in booking_res.scalars().all():
        if b.status == "HELD" and b.hold_expires_at:
            exp = b.hold_expires_at if b.hold_expires_at.tzinfo else b.hold_expires_at.replace(tzinfo=timezone.utc)
            if exp <= now:
                continue
        active_by_slot[b.slot_id] = b

    out: list[SlotOut] = []
    for s in slots:
        active = active_by_slot.get(s.id)
        out.append(
            SlotOut(
                id=s.id,
                ground_id=s.ground_id,
                start_time=s.start_time,
                end_time=s.end_time,
                price=float(s.price),
                is_available=(not s.is_blocked and active is None),
                active_booking_status=active.status if active else None,
                active_booking_id=active.id if active else None,
                active_booking_code=active.booking_code if active else None,
            )
        )
    return out


@router.get("/me", response_model=list[BookingOut])
async def list_my_bookings(
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> list[BookingOut]:
    res = await session.execute(
        select(Booking)
        .where(and_(Booking.tenant_id == ctx.tenant_id, Booking.booked_by_user_id == ctx.user_id))
        .order_by(Booking.created_at.desc())
        .limit(100)
    )
    return [BookingOut.model_validate(b) for b in res.scalars().all()]


@router.get("", response_model=list[BookingOut])
async def list_all_bookings(
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> list[BookingOut]:
    res = await session.execute(
        select(Booking)
        .where(Booking.tenant_id == ctx.tenant_id)
        .order_by(Booking.created_at.desc())
        .limit(200)
    )
    return [BookingOut.model_validate(b) for b in res.scalars().all()]


@router.post("/hold", response_model=BookingOut, status_code=201)
async def create_hold(
    payload: HoldBookingRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    key = idempotency_key or payload.idempotency_key
    booking = await hold_slot(
        session,
        ctx.tenant_id,
        ctx.user_id,
        payload.ground_id,
        payload.slot_id,
        key,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        team_name=payload.team_name,
        notes=payload.notes,
    )
    return BookingOut.model_validate(booking)


@router.post("/{booking_id}/confirm", response_model=BookingOut)
async def confirm(
    booking_id: str,
    payload: ConfirmBookingRequest | None = None,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = await confirm_booking(
        session,
        ctx.tenant_id,
        booking_id,
        payment_ref=payload.payment_ref if payload else None,
    )
    return BookingOut.model_validate(booking)


@router.post("/{booking_id}/cancel", response_model=BookingOut)
async def cancel(
    booking_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = await cancel_booking(session, ctx.tenant_id, booking_id)
    return BookingOut.model_validate(booking)
