from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_roles, resolve_public_tenant
from app.core.database import get_db
from app.core.errors import AppError
from app.models.booking import Booking, Ground, Slot, Surface
from app.models.tenant import Tenant
from app.schemas.booking import (
    BookingOut,
    BookingUpdateRequest,
    ConfirmBookingRequest,
    CustomTimeBookingRequest,
    GenerateSlotsRequest,
    GroundCreate,
    GroundOut,
    GroundUpdate,
    HoldBookingRequest,
    PaymentReceivedRequest,
    RefundBookingRequest,
    SlotOut,
    SurfaceCreate,
    SurfaceOut,
    SurfaceUpdate,
)
from app.services.booking_service import (
    ACTIVE_BOOKING_STATUSES,
    cancel_booking,
    confirm_booking,
    expire_stale_holds,
    hold_slot,
    mark_payment_received,
    refund_booking,
    update_booking,
)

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
    step_minutes = (
        payload.duration_minutes
        if payload.duration_minutes is not None
        else payload.duration_hours * 60
    )
    slot_price = (
        payload.price
        if payload.price is not None
        else round(float(ground.hourly_rate) * (step_minutes / 60.0), 2)
    )

    cur_min = payload.start_hour * 60
    end_min = payload.end_hour * 60
    while cur_min + step_minutes <= end_min:
        start_time = day + timedelta(minutes=cur_min)
        end_time = start_time + timedelta(minutes=step_minutes)
        existing = await session.execute(
            select(Slot).where(
                and_(
                    Slot.tenant_id == ctx.tenant_id,
                    Slot.ground_id == ground_id,
                    Slot.start_time < end_time,
                    Slot.end_time > start_time,
                )
            ).limit(1)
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
        cur_min += step_minutes

    await session.commit()
    return created


def _local_to_utc(date_str: str, hhmm: str, tz_offset_minutes: int = 0) -> datetime:
    """Convert browser-local YYYY-MM-DD + HH:MM (with JS getTimezoneOffset) to UTC datetime."""
    h, m = (int(x) for x in hhmm.split(":"))
    day = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    return day + timedelta(hours=h, minutes=m) + timedelta(minutes=tz_offset_minutes)


@router.get("/public/{tenant_slug}/grounds/{ground_id}/slots", response_model=list[SlotOut])
async def list_ground_slots(
    ground_id: str,
    date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    tz_offset_minutes: int = Query(default=0, ge=-840, le=840),
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[SlotOut]:
    await expire_stale_holds(session, tenant.id)
    now = datetime.now(timezone.utc)

    conditions = [Slot.tenant_id == tenant.id, Slot.ground_id == ground_id]
    if date:
        day_start = _local_to_utc(date, "00:00", tz_offset_minutes)
        day_end = day_start + timedelta(days=1)
        # True interval overlap so overnight bookings from the previous day appear on this date too
        conditions.extend([Slot.start_time < day_end, Slot.end_time > day_start])

    slot_res = await session.execute(select(Slot).where(and_(*conditions)).order_by(Slot.start_time.asc()))
    slots = list(slot_res.scalars().all())

    booking_res = await session.execute(
        select(Booking).where(
            and_(
                Booking.tenant_id == tenant.id,
                Booking.ground_id == ground_id,
                Booking.status.in_(ACTIVE_BOOKING_STATUSES),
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


def _serialize_booking(b: Booking, ground: Ground | None = None, slot: Slot | None = None) -> BookingOut:
    data = BookingOut.model_validate(b)
    if ground is not None:
        data.ground_name = ground.name
    if slot is not None:
        data.slot_start_time = slot.start_time
        data.slot_end_time = slot.end_time
    return data


@router.get("/me", response_model=list[BookingOut])
async def list_my_bookings(
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> list[BookingOut]:
    res = await session.execute(
        select(Booking, Ground, Slot)
        .join(Ground, Booking.ground_id == Ground.id)
        .join(Slot, Booking.slot_id == Slot.id)
        .where(and_(Booking.tenant_id == ctx.tenant_id, Booking.booked_by_user_id == ctx.user_id))
        .order_by(Slot.start_time.desc())
        .limit(100)
    )
    return [_serialize_booking(b, g, s) for b, g, s in res.all()]


@router.get("", response_model=list[BookingOut])
async def list_all_bookings(
    date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    status: str | None = Query(default=None),
    ground_id: str | None = Query(default=None),
    search: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> list[BookingOut]:
    await expire_stale_holds(session, ctx.tenant_id)
    is_admin = ctx.is_superadmin or ctx.role in ("platform_admin", "tenant_owner", "tenant_admin")

    conditions = [Booking.tenant_id == ctx.tenant_id]
    if not is_admin:
        conditions.append(Booking.booked_by_user_id == ctx.user_id)
    if status and status.upper() != "ALL":
        conditions.append(Booking.status == status.upper())
    if ground_id and ground_id != "ALL":
        conditions.append(Booking.ground_id == ground_id)
    if date:
        day_start = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        day_end = day_start + timedelta(days=1)
        conditions.extend([Slot.start_time >= day_start, Slot.start_time < day_end])
    if search and search.strip():
        q = f"%{search.strip().lower()}%"
        conditions.append(
            or_(
                func.lower(func.coalesce(Booking.booking_code, "")).like(q),
                func.lower(func.coalesce(Booking.customer_name, "")).like(q),
                func.lower(func.coalesce(Booking.customer_phone, "")).like(q),
                func.lower(func.coalesce(Booking.team_name, "")).like(q),
            )
        )

    res = await session.execute(
        select(Booking, Ground, Slot)
        .join(Ground, Booking.ground_id == Ground.id)
        .join(Slot, Booking.slot_id == Slot.id)
        .where(and_(*conditions))
        .order_by(Slot.start_time.asc())
        .limit(200)
    )
    return [_serialize_booking(b, g, s) for b, g, s in res.all()]


@router.get("/lookup-customer")
async def lookup_customer_by_phone(
    phone: str = Query(min_length=7, max_length=32),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> dict:
    """Lookup most recent booking customer details by phone number within the tenant."""
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 7:
        return {"found": False}
    tail = digits[-10:] if len(digits) >= 10 else digits

    res = await session.execute(
        select(Booking)
        .where(
            and_(
                Booking.tenant_id == ctx.tenant_id,
                Booking.customer_phone.is_not(None),
                Booking.customer_phone.ilike(f"%{tail}%"),
            )
        )
        .order_by(Booking.created_at.desc())
        .limit(1)
    )
    b = res.scalar_one_or_none()
    if b is None:
        return {"found": False}
    return {
        "found": True,
        "customer_name": b.customer_name or "",
        "customer_phone": b.customer_phone or "",
        "team_name": b.team_name or "",
    }


@router.get("/{booking_id}", response_model=BookingOut)
async def get_booking_detail(
    booking_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    res = await session.execute(
        select(Booking, Ground, Slot)
        .join(Ground, Booking.ground_id == Ground.id)
        .join(Slot, Booking.slot_id == Slot.id)
        .where(and_(Booking.tenant_id == ctx.tenant_id, Booking.id == booking_id))
    )
    row = res.first()
    if row is None:
        raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)
    return _serialize_booking(row[0], row[1], row[2])


@router.post("/hold", response_model=BookingOut, status_code=201)
async def create_hold(
    payload: HoldBookingRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    is_admin = ctx.is_superadmin or ctx.role in ("platform_admin", "tenant_owner", "tenant_admin")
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
        amount=payload.amount if is_admin else None,
        negotiation_note=payload.negotiation_note if is_admin else None,
    )
    return BookingOut.model_validate(booking)


@router.post("/custom", response_model=BookingOut, status_code=201)
async def create_custom_time_booking(
    payload: CustomTimeBookingRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    """Create a booking for an arbitrary user-entered time window (no pre-generated slots required)."""
    await expire_stale_holds(session, ctx.tenant_id)
    is_admin = ctx.is_superadmin or ctx.role in ("platform_admin", "tenant_owner", "tenant_admin")

    g_res = await session.execute(
        select(Ground).where(and_(Ground.tenant_id == ctx.tenant_id, Ground.id == payload.ground_id))
    )
    ground = g_res.scalar_one_or_none()
    if ground is None:
        raise AppError("GROUND_NOT_FOUND", "Ground not found.", status_code=404)

    try:
        start_dt = _local_to_utc(payload.date, payload.start_time, payload.tz_offset_minutes)
        end_dt = _local_to_utc(payload.date, payload.end_time, payload.tz_offset_minutes)
        if payload.ends_next_day or end_dt <= start_dt:
            if payload.ends_next_day:
                end_dt = end_dt + timedelta(days=1)
    except ValueError as exc:
        raise AppError("INVALID_TIME", "Enter valid start and end times.", status_code=400) from exc

    if end_dt <= start_dt:
        raise AppError(
            "INVALID_TIME_RANGE",
            "End time must be after start time (enable 'Ends next day' for past-midnight bookings).",
            status_code=400,
        )

    # Check overlapping slots on this ground
    ov_res = await session.execute(
        select(Slot).where(
            and_(
                Slot.tenant_id == ctx.tenant_id,
                Slot.ground_id == payload.ground_id,
                Slot.start_time < end_dt,
                Slot.end_time > start_dt,
            )
        )
    )
    overlapping = ov_res.scalars().all()
    if overlapping:
        ov_ids = [s.id for s in overlapping]
        b_res = await session.execute(
            select(Booking).where(
                and_(
                    Booking.tenant_id == ctx.tenant_id,
                    Booking.slot_id.in_(ov_ids),
                    Booking.status.in_(ACTIVE_BOOKING_STATUSES),
                )
            )
        )
        active_booking = b_res.scalars().first()
        if active_booking is not None:
            raise AppError(
                "SLOT_CONFLICT",
                "Selected time overlaps with an already booked or held slot.",
                status_code=409,
            )

    # Reuse exact slot if present; otherwise replace unbooked/unused overlapping slots
    exact_slot = next(
        (s for s in overlapping if s.start_time == start_dt and s.end_time == end_dt),
        None,
    )
    if exact_slot is not None:
        slot = exact_slot
    else:
        for old_slot in overlapping:
            ref_res = await session.execute(
                select(Booking.id).where(Booking.slot_id == old_slot.id).limit(1)
            )
            if ref_res.scalar_one_or_none() is None:
                await session.delete(old_slot)
        await session.flush()

        duration_hours = (end_dt - start_dt).total_seconds() / 3600.0
        slot_price = (
            payload.amount
            if payload.amount is not None and payload.amount > 0
            else round(float(ground.hourly_rate) * duration_hours, 2)
        )
        slot = Slot(
            tenant_id=ctx.tenant_id,
            ground_id=payload.ground_id,
            start_time=start_dt,
            end_time=end_dt,
            price=slot_price,
        )
        session.add(slot)
        await session.flush()

    key = idempotency_key or payload.idempotency_key
    booking = await hold_slot(
        session,
        ctx.tenant_id,
        ctx.user_id,
        payload.ground_id,
        slot.id,
        key,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        team_name=payload.team_name,
        notes=payload.notes,
        amount=payload.amount if (is_admin or payload.amount is not None) else None,
        negotiation_note=payload.negotiation_note if is_admin else None,
    )
    return BookingOut.model_validate(booking)


@router.put("/{booking_id}", response_model=BookingOut)
async def edit_booking(
    booking_id: str,
    payload: BookingUpdateRequest,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    is_admin = ctx.is_superadmin or ctx.role in ("platform_admin", "tenant_owner", "tenant_admin")

    # Optionally update booking date/time with cross-day overlap validation
    if payload.date and payload.start_time and payload.end_time:
        b_res = await session.execute(
            select(Booking).where(and_(Booking.tenant_id == ctx.tenant_id, Booking.id == booking_id))
        )
        existing_booking = b_res.scalar_one_or_none()
        if existing_booking is None:
            raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)

        try:
            start_dt = _local_to_utc(payload.date, payload.start_time, payload.tz_offset_minutes)
            end_dt = _local_to_utc(payload.date, payload.end_time, payload.tz_offset_minutes)
            if payload.ends_next_day:
                end_dt = end_dt + timedelta(days=1)
        except ValueError as exc:
            raise AppError("INVALID_TIME", "Enter valid start and end times.", status_code=400) from exc

        if end_dt <= start_dt:
            raise AppError(
                "INVALID_TIME_RANGE",
                "End time must be after start time (enable 'Ends next day' for past-midnight bookings).",
                status_code=400,
            )

        ov_res = await session.execute(
            select(Slot).where(
                and_(
                    Slot.tenant_id == ctx.tenant_id,
                    Slot.ground_id == existing_booking.ground_id,
                    Slot.id != existing_booking.slot_id,
                    Slot.start_time < end_dt,
                    Slot.end_time > start_dt,
                )
            )
        )
        other_slots = ov_res.scalars().all()
        if other_slots:
            other_ids = [s.id for s in other_slots]
            act_res = await session.execute(
                select(Booking).where(
                    and_(
                        Booking.tenant_id == ctx.tenant_id,
                        Booking.id != booking_id,
                        Booking.slot_id.in_(other_ids),
                        Booking.status.in_(ACTIVE_BOOKING_STATUSES),
                    )
                )
            )
            if act_res.scalars().first() is not None:
                raise AppError(
                    "SLOT_CONFLICT",
                    "Updated time overlaps with another booked or held slot.",
                    status_code=409,
                )
            for unused in other_slots:
                ref_res = await session.execute(
                    select(Booking.id).where(Booking.slot_id == unused.id).limit(1)
                )
                if ref_res.scalar_one_or_none() is None:
                    await session.delete(unused)
            await session.flush()

        slot_res = await session.execute(
            select(Slot).where(Slot.id == existing_booking.slot_id)
        )
        cur_slot = slot_res.scalar_one_or_none()
        if cur_slot is not None:
            cur_slot.start_time = start_dt
            cur_slot.end_time = end_dt
            if payload.amount is not None and payload.amount > 0 and is_admin:
                cur_slot.price = payload.amount
            await session.flush()

    booking = await update_booking(
        session,
        ctx.tenant_id,
        booking_id,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        team_name=payload.team_name,
        notes=payload.notes,
        amount=payload.amount,
        negotiation_note=payload.negotiation_note,
        payment_method=payload.payment_method,
        payment_ref=payload.payment_ref,
        allow_amount_edit=is_admin,
    )
    return BookingOut.model_validate(booking)


@router.post("/{booking_id}/confirm", response_model=BookingOut)
async def confirm(
    booking_id: str,
    payload: ConfirmBookingRequest | None = None,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    is_admin = ctx.is_superadmin or ctx.role in ("platform_admin", "tenant_owner", "tenant_admin")
    booking = await confirm_booking(
        session,
        ctx.tenant_id,
        booking_id,
        payment_ref=payload.payment_ref if payload else None,
        amount=payload.amount if payload else None,
        negotiation_note=payload.negotiation_note if payload else None,
        payment_method=payload.payment_method if payload else None,
        allow_amount_edit=is_admin,
    )
    return BookingOut.model_validate(booking)


@router.post("/{booking_id}/payment", response_model=BookingOut)
async def mark_paid(
    booking_id: str,
    payload: PaymentReceivedRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = await mark_payment_received(
        session,
        ctx.tenant_id,
        booking_id,
        payment_method=payload.payment_method,
        payment_ref=payload.payment_ref,
        amount=payload.amount,
        negotiation_note=payload.negotiation_note,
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


@router.post("/{booking_id}/refund", response_model=BookingOut)
async def refund(
    booking_id: str,
    payload: RefundBookingRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> BookingOut:
    booking = await refund_booking(
        session,
        ctx.tenant_id,
        booking_id,
        refund_amount=payload.refund_amount,
        refund_ref=payload.refund_ref,
        notes=payload.notes,
    )
    return BookingOut.model_validate(booking)
