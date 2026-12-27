from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.core.errors import AppError
from app.models.booking import Ground, Slot
from app.models.tenant import Tenant, User
from app.services.booking_service import cancel_booking, confirm_booking, hold_slot


@pytest.mark.asyncio
async def test_booking_hold_confirm_double_book_and_cancel(db_session) -> None:
    tenant = Tenant(slug="test-club", name="Test Club")
    user1 = User(email="u1@test.local", full_name="User One", password_hash="x")
    user2 = User(email="u2@test.local", full_name="User Two", password_hash="x")
    db_session.add_all([tenant, user1, user2])
    await db_session.flush()

    ground = Ground(tenant_id=tenant.id, name="Turf 1", location="City", hourly_rate=1000)
    db_session.add(ground)
    await db_session.flush()

    start = datetime.now(timezone.utc) + timedelta(hours=5)
    slot = Slot(tenant_id=tenant.id, ground_id=ground.id, start_time=start, end_time=start + timedelta(hours=1), price=1000)
    db_session.add(slot)
    await db_session.commit()

    # Hold slot
    b1 = await hold_slot(db_session, tenant.id, user1.id, ground.id, slot.id, "idem-1")
    assert b1.status == "HELD"

    # Idempotent replay returns same booking
    b1_replay = await hold_slot(db_session, tenant.id, user1.id, ground.id, slot.id, "idem-1")
    assert b1_replay.id == b1.id

    # Second user cannot double-hold same slot
    with pytest.raises(AppError) as exc:
        await hold_slot(db_session, tenant.id, user2.id, ground.id, slot.id, "idem-2")
    assert exc.value.code == "SLOT_ALREADY_HELD"

    # Confirm booking
    confirmed = await confirm_booking(db_session, tenant.id, b1.id)
    assert confirmed.status == "CONFIRMED"

    # Cancel triggers refund hook stub
    cancelled = await cancel_booking(db_session, tenant.id, b1.id)
    assert cancelled.status == "CANCELLED"
    assert cancelled.refund_status == "PENDING_REFUND_HOOK"
