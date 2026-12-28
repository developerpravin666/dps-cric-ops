from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache
from app.core.config import get_settings
from app.core.errors import AppError
from app.models.booking import Booking, Slot
from app.services.fcm_service import send_fcm_push
from app.services.whatsapp_service import send_whatsapp_template

ACTIVE_BOOKING_STATUSES = ["HELD", "PENDING", "CONFIRMED", "PAYMENT_RECEIVED"]


def _generate_booking_code() -> str:
    year = datetime.now(timezone.utc).year
    suffix = secrets.token_hex(2).upper()
    return f"DPS-{year}-{suffix}"


def _apply_negotiated_amount(
    booking: Booking,
    new_amount: float | None,
    negotiation_note: str | None = None,
) -> None:
    if new_amount is not None:
        base = float(booking.original_amount) if booking.original_amount is not None else float(booking.amount)
        booking.original_amount = base
        booking.amount = float(new_amount)
        booking.discount_amount = round(max(0.0, base - float(new_amount)), 2)
    if negotiation_note is not None:
        booking.negotiation_note = negotiation_note.strip() or None


async def expire_stale_holds(session: AsyncSession, tenant_id: str, slot_id: str | None = None) -> None:
    now = datetime.now(timezone.utc)
    conditions = [
        Booking.tenant_id == tenant_id,
        Booking.status == "HELD",
        Booking.hold_expires_at.is_not(None),
        Booking.hold_expires_at <= now,
    ]
    if slot_id is not None:
        conditions.append(Booking.slot_id == slot_id)
    result = await session.execute(select(Booking).where(and_(*conditions)))
    stale = result.scalars().all()
    for booking in stale:
        booking.status = "EXPIRED"
    if stale:
        await session.flush()


async def hold_slot(
    session: AsyncSession,
    tenant_id: str,
    user_id: str,
    ground_id: str,
    slot_id: str,
    idempotency_key: str,
    customer_name: str | None = None,
    customer_phone: str | None = None,
    team_name: str | None = None,
    notes: str | None = None,
    amount: float | None = None,
    negotiation_note: str | None = None,
) -> Booking:
    """Atomically hold/create a pending booking using lock + idempotency + active-booking check."""
    existing_idem = await session.execute(
        select(Booking).where(
            and_(Booking.tenant_id == tenant_id, Booking.idempotency_key == idempotency_key)
        )
    )
    idem_booking = existing_idem.scalar_one_or_none()
    if idem_booking is not None:
        return idem_booking

    lock_key = f"lock:slot:{tenant_id}:{slot_id}"
    acquired = await cache.acquire_lock(lock_key, ttl_seconds=10)
    if not acquired:
        raise AppError("SLOT_ALREADY_HELD", "Slot is currently being held by another request.", status_code=409)

    try:
        slot_res = await session.execute(
            select(Slot).where(
                and_(Slot.tenant_id == tenant_id, Slot.id == slot_id, Slot.ground_id == ground_id)
            )
        )
        slot = slot_res.scalar_one_or_none()
        if slot is None or slot.is_blocked:
            raise AppError("SLOT_NOT_FOUND", "Slot is not available for booking.", status_code=404)

        await expire_stale_holds(session, tenant_id, slot_id)

        active_res = await session.execute(
            select(Booking).where(
                and_(
                    Booking.tenant_id == tenant_id,
                    Booking.slot_id == slot_id,
                    Booking.status.in_(ACTIVE_BOOKING_STATUSES),
                )
            )
        )
        active = active_res.scalar_one_or_none()
        if active is not None:
            code = "SLOT_ALREADY_BOOKED" if active.status in ("CONFIRMED", "PAYMENT_RECEIVED") else "SLOT_ALREADY_HELD"
            raise AppError(code, f"Slot is already {active.status.lower()}.", status_code=409)

        base_price = float(slot.price)
        final_amount = float(amount) if amount is not None else base_price
        discount = round(max(0.0, base_price - final_amount), 2)

        ttl = get_settings().booking_hold_ttl_minutes
        booking = Booking(
            tenant_id=tenant_id,
            ground_id=ground_id,
            slot_id=slot_id,
            booked_by_user_id=user_id,
            status="HELD",
            amount=final_amount,
            original_amount=base_price,
            discount_amount=discount,
            currency="INR",
            booking_code=_generate_booking_code(),
            customer_name=customer_name,
            customer_phone=customer_phone,
            team_name=team_name,
            notes=notes,
            negotiation_note=negotiation_note,
            hold_expires_at=datetime.now(timezone.utc) + timedelta(minutes=ttl),
            idempotency_key=idempotency_key,
        )
        session.add(booking)
        await session.flush()
        await session.refresh(booking)
        await session.commit()
        return booking
    finally:
        await cache.release_lock(lock_key)


async def update_booking(
    session: AsyncSession,
    tenant_id: str,
    booking_id: str,
    customer_name: str | None = None,
    customer_phone: str | None = None,
    team_name: str | None = None,
    notes: str | None = None,
    amount: float | None = None,
    negotiation_note: str | None = None,
    payment_method: str | None = None,
    payment_ref: str | None = None,
    allow_amount_edit: bool = True,
) -> Booking:
    res = await session.execute(
        select(Booking).where(and_(Booking.tenant_id == tenant_id, Booking.id == booking_id))
    )
    booking = res.scalar_one_or_none()
    if booking is None:
        raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)

    if customer_name is not None:
        booking.customer_name = customer_name.strip() or None
    if customer_phone is not None:
        booking.customer_phone = customer_phone.strip() or None
    if team_name is not None:
        booking.team_name = team_name.strip() or None
    if notes is not None:
        booking.notes = notes.strip() or None
    if payment_method is not None:
        booking.payment_method = payment_method.strip() or None
    if payment_ref is not None:
        booking.payment_ref = payment_ref.strip() or None
    if allow_amount_edit:
        _apply_negotiated_amount(booking, amount, negotiation_note)

    await session.flush()
    await session.refresh(booking)
    await session.commit()
    return booking


async def confirm_booking(
    session: AsyncSession,
    tenant_id: str,
    booking_id: str,
    payment_ref: str | None = None,
    amount: float | None = None,
    negotiation_note: str | None = None,
    payment_method: str | None = None,
    allow_amount_edit: bool = True,
) -> Booking:
    res = await session.execute(
        select(Booking).where(and_(Booking.tenant_id == tenant_id, Booking.id == booking_id))
    )
    booking = res.scalar_one_or_none()
    if booking is None:
        raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)
    if booking.status in ("CONFIRMED", "PAYMENT_RECEIVED"):
        if allow_amount_edit and (amount is not None or negotiation_note is not None):
            _apply_negotiated_amount(booking, amount, negotiation_note)
            await session.flush()
            await session.refresh(booking)
            await session.commit()
        return booking
    if booking.status not in ("HELD", "PENDING"):
        raise AppError(
            "INVALID_BOOKING_TRANSITION",
            f"Cannot confirm booking in status {booking.status}.",
            status_code=409,
        )

    now = datetime.now(timezone.utc)
    if booking.status == "HELD" and booking.hold_expires_at:
        exp = booking.hold_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= now:
            booking.status = "EXPIRED"
            await session.commit()
            raise AppError("INVALID_BOOKING_TRANSITION", "Booking hold has expired.", status_code=409)

    if allow_amount_edit:
        _apply_negotiated_amount(booking, amount, negotiation_note)
    if payment_method:
        booking.payment_method = payment_method.strip()

    booking.status = "CONFIRMED"
    booking.confirmed_at = now
    if payment_ref:
        booking.payment_ref = payment_ref.strip()
    if not booking.booking_code:
        booking.booking_code = _generate_booking_code()

    await send_whatsapp_template(
        session,
        tenant_id,
        booking.customer_phone,
        "booking_confirmed_v1",
        [booking.customer_name or "Player", booking.booking_code, f"INR {booking.amount}"],
    )
    await send_fcm_push(
        session,
        tenant_id,
        None,
        "Booking Confirmed",
        f"Slot booking {booking.booking_code} is confirmed (INR {booking.amount}).",
    )

    await session.flush()
    await session.refresh(booking)
    await session.commit()
    return booking


async def mark_payment_received(
    session: AsyncSession,
    tenant_id: str,
    booking_id: str,
    payment_method: str,
    payment_ref: str | None = None,
    amount: float | None = None,
    negotiation_note: str | None = None,
) -> Booking:
    res = await session.execute(
        select(Booking).where(and_(Booking.tenant_id == tenant_id, Booking.id == booking_id))
    )
    booking = res.scalar_one_or_none()
    if booking is None:
        raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)
    if booking.status not in ("HELD", "PENDING", "CONFIRMED", "PAYMENT_RECEIVED"):
        raise AppError(
            "INVALID_BOOKING_TRANSITION",
            f"Cannot record payment in status {booking.status}.",
            status_code=409,
        )

    _apply_negotiated_amount(booking, amount, negotiation_note)
    now = datetime.now(timezone.utc)
    if booking.confirmed_at is None:
        booking.confirmed_at = now
    booking.status = "PAYMENT_RECEIVED"
    booking.payment_method = payment_method.strip().upper()
    booking.payment_ref = (payment_ref or "").strip() or f"PAY-{secrets.token_hex(3).upper()}"
    booking.payment_received_at = now

    await session.flush()
    await session.refresh(booking)
    await session.commit()
    return booking


async def cancel_booking(session: AsyncSession, tenant_id: str, booking_id: str) -> Booking:
    res = await session.execute(
        select(Booking).where(and_(Booking.tenant_id == tenant_id, Booking.id == booking_id))
    )
    booking = res.scalar_one_or_none()
    if booking is None:
        raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)
    if booking.status == "CANCELLED":
        return booking
    if booking.status not in ("HELD", "PENDING", "CONFIRMED", "PAYMENT_RECEIVED"):
        raise AppError(
            "INVALID_BOOKING_TRANSITION",
            f"Cannot cancel booking in status {booking.status}.",
            status_code=409,
        )

    was_paid = booking.status == "PAYMENT_RECEIVED"
    was_confirmed = booking.status == "CONFIRMED"
    booking.status = "CANCELLED"
    booking.cancelled_at = datetime.now(timezone.utc)
    booking.refund_status = (
        "PENDING_REFUND_HOOK" if (was_paid or was_confirmed) else "NOT_APPLICABLE"
    )
    await session.flush()
    await session.refresh(booking)
    await session.commit()
    return booking


async def refund_booking(
    session: AsyncSession,
    tenant_id: str,
    booking_id: str,
    refund_amount: float,
    refund_ref: str | None = None,
    notes: str | None = None,
) -> Booking:
    res = await session.execute(
        select(Booking).where(and_(Booking.tenant_id == tenant_id, Booking.id == booking_id))
    )
    booking = res.scalar_one_or_none()
    if booking is None:
        raise AppError("BOOKING_NOT_FOUND", "Booking not found.", status_code=404)
    if booking.status not in ("CANCELLED", "PAYMENT_RECEIVED", "CONFIRMED"):
        raise AppError(
            "INVALID_BOOKING_TRANSITION",
            f"Cannot refund booking in status {booking.status}.",
            status_code=409,
        )

    now = datetime.now(timezone.utc)
    booking.status = "REFUNDED"
    booking.refund_status = "REFUNDED"
    booking.refund_amount = float(refund_amount)
    booking.refund_ref = (refund_ref or "").strip() or f"REF-{secrets.token_hex(3).upper()}"
    booking.refunded_at = now
    if notes:
        booking.notes = notes.strip()

    await session.flush()
    await session.refresh(booking)
    await session.commit()
    return booking
