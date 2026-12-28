from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import get_db
from app.core.security import hash_password
from app.main import create_app
from app.models import Base
from app.models.tenant import Tenant, TenantMembership, User


@pytest.mark.asyncio
async def test_end_to_end_booking_scoring_and_admin_flow() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with factory() as session:
        tenant = Tenant(slug="demo-club", name="Demo Club")
        user = User(
            email="admin@demo-club.local",
            full_name="Club Admin",
            phone="+919876543210",
            password_hash=hash_password("DemoPass123!"),
        )
        session.add_all([tenant, user])
        await session.flush()
        session.add(TenantMembership(tenant_id=tenant.id, user_id=user.id, role="tenant_owner"))
        await session.commit()

    app = create_app()

    async def _override_get_db():
        async with factory() as session:
            yield session

    app.dependency_overrides[get_db] = _override_get_db

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Login
        login = await client.post(
            "/api/v1/auth/login",
            json={
                "tenant_slug": "demo-club",
                "email": "admin@demo-club.local",
                "password": "DemoPass123!",
            },
        )
        assert login.status_code == 200
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 2. Booking E2E: Create ground -> Generate slots -> Hold -> Confirm -> Cancel
        g_resp = await client.post(
            "/api/v1/bookings/grounds",
            headers=headers,
            json={"name": "Arena X", "location": "Sector 1", "surface": "turf", "hourly_rate": 1500},
        )
        assert g_resp.status_code == 201
        ground_id = g_resp.json()["id"]

        slots_resp = await client.post(
            f"/api/v1/bookings/grounds/{ground_id}/slots/generate",
            headers=headers,
            json={"date": "2026-12-30", "start_hour": 6, "end_hour": 10, "duration_hours": 2},
        )
        assert slots_resp.status_code == 201
        slot_id = slots_resp.json()[0]["id"]

        hold_resp = await client.post(
            "/api/v1/bookings/hold",
            headers=headers,
            json={
                "ground_id": ground_id,
                "slot_id": slot_id,
                "idempotency_key": "e2e-hold-1",
                "customer_name": "Pravin",
                "customer_phone": "+919876543210",
                "team_name": "DPS XI",
            },
        )
        assert hold_resp.status_code == 201
        booking_id = hold_resp.json()["id"]
        assert hold_resp.json()["booking_code"].startswith("DPS-")

        conf_resp = await client.post(
            f"/api/v1/bookings/{booking_id}/confirm",
            headers=headers,
            json={"payment_ref": "UPI-123"},
        )
        assert conf_resp.status_code == 200
        assert conf_resp.json()["status"] == "CONFIRMED"

        # 3. Admin overview & notification logs populated
        ov = await client.get("/api/v1/admin/overview", headers=headers)
        assert ov.status_code == 200
        assert ov.json()["confirmed_bookings"] == 1
        assert ov.json()["revenue_confirmed"] == 3000.0

        logs = await client.get("/api/v1/admin/notifications", headers=headers)
        assert logs.status_code == 200
        assert len(logs.json()) == 2  # WhatsApp + FCM dry-run

        # 4. Stumps-Style Scoring E2E: Create match -> Score 4, Wd, NB -> Undo -> Edit
        m_resp = await client.post(
            "/api/v1/scoring/matches",
            headers=headers,
            json={
                "team_a_name": "Royal Strikers",
                "team_b_name": "Thunder XI",
                "match_format": "T20",
                "overs_per_innings": 20,
                "balls_per_over": 6,
                "players_per_side": 11,
                "toss_winner": "team_a",
                "toss_decision": "bat",
            },
        )
        assert m_resp.status_code == 201
        match_id = m_resp.json()["id"]

        b1 = await client.post(
            f"/api/v1/scoring/matches/{match_id}/events",
            headers=headers,
            json={
                "client_event_id": "e2e-b1",
                "innings_number": 1,
                "striker_id": "R. Sharma",
                "non_striker_id": "V. Iyer",
                "bowler_id": "M. Siraj",
                "runs_off_bat": 4,
            },
        )
        assert b1.status_code == 200
        assert b1.json()["snapshot"]["innings"][0]["runs"] == 4
        b1_id = b1.json()["event_id"]

        b2 = await client.post(
            f"/api/v1/scoring/matches/{match_id}/events",
            headers=headers,
            json={
                "client_event_id": "e2e-b2",
                "innings_number": 1,
                "striker_id": "R. Sharma",
                "non_striker_id": "V. Iyer",
                "bowler_id": "M. Siraj",
                "extra_type": "NO_BALL",
            },
        )
        assert b2.status_code == 200
        assert b2.json()["snapshot"]["innings"][0]["is_free_hit"] is True
        assert b2.json()["snapshot"]["innings"][0]["runs"] == 5

        undo = await client.post(f"/api/v1/scoring/matches/{match_id}/undo", headers=headers)
        assert undo.status_code == 200
        assert undo.json()["snapshot"]["innings"][0]["runs"] == 4

        edit = await client.post(
            f"/api/v1/scoring/matches/{match_id}/events",
            headers=headers,
            json={
                "client_event_id": "e2e-b1-edit",
                "event_type": "EDIT",
                "replaces_event_id": b1_id,
                "innings_number": 1,
                "striker_id": "R. Sharma",
                "non_striker_id": "V. Iyer",
                "bowler_id": "M. Siraj",
                "runs_off_bat": 6,
            },
        )
        assert edit.status_code == 200
        assert edit.json()["snapshot"]["innings"][0]["runs"] == 6

    await engine.dispose()
