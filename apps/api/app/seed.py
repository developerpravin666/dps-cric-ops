"""Idempotent seed script for local development and demo clubs.

Usage:
    python -m app.seed
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.core.database import get_session_factory, set_tenant_context
from app.core.security import hash_password
from app.models.booking import Ground, Slot
from app.models.tenant import Tenant, TenantMembership, User
from app.models.tournament import Match, Team, Tournament


async def seed_demo_data() -> None:
    factory = get_session_factory()
    async with factory() as session:
        existing = await session.execute(select(Tenant).where(Tenant.slug == "demo-club"))
        if existing.scalar_one_or_none() is not None:
            print("Demo tenant 'demo-club' already seeded.")
            return

        tenant = Tenant(slug="demo-club", name="DPS Cricket Club", timezone="Asia/Kolkata")
        session.add(tenant)
        await session.flush()
        await set_tenant_context(session, tenant.id)

        owner = User(
            email="admin@demo-club.local",
            full_name="Club Admin",
            phone="+919876543210",
            password_hash=hash_password("DemoPass123!"),
        )
        scorer = User(
            email="scorer@demo-club.local",
            full_name="Match Scorer",
            phone="+919876543211",
            password_hash=hash_password("DemoPass123!"),
        )
        session.add_all([owner, scorer])
        await session.flush()

        session.add_all(
            [
                TenantMembership(tenant_id=tenant.id, user_id=owner.id, role="tenant_owner"),
                TenantMembership(tenant_id=tenant.id, user_id=scorer.id, role="scorer"),
            ]
        )

        ground = Ground(
            tenant_id=tenant.id,
            name="DPS Turf Arena A",
            location="Sector 14, Sports Complex",
            surface="turf",
            hourly_rate=1800,
            currency="INR",
            has_floodlights=True,
        )
        session.add(ground)
        await session.flush()

        base = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) + timedelta(hours=4)
        for hour_offset in (0, 2, 4, 24):
            start = base + timedelta(hours=hour_offset)
            session.add(
                Slot(
                    tenant_id=tenant.id,
                    ground_id=ground.id,
                    start_time=start,
                    end_time=start + timedelta(hours=2),
                    price=3600,
                )
            )

        tournament = Tournament(
            tenant_id=tenant.id,
            name="Monsoon Corporate T20 Cup",
            format="round_robin",
            match_format="T20",
            overs_per_innings=20,
            balls_per_over=6,
            players_per_side=11,
        )
        session.add(tournament)
        await session.flush()

        team_a = Team(tenant_id=tenant.id, tournament_id=tournament.id, name="Royal Strikers", short_code="RST")
        team_b = Team(tenant_id=tenant.id, tournament_id=tournament.id, name="Thunder XI", short_code="TXI")
        session.add_all([team_a, team_b])
        await session.flush()

        match = Match(
            tenant_id=tenant.id,
            tournament_id=tournament.id,
            ground_id=ground.id,
            team_a_id=team_a.id,
            team_b_id=team_b.id,
            scheduled_at=base,
            status="LIVE",
            match_format="T20",
            overs_per_innings=20,
            balls_per_over=6,
            players_per_side=11,
            round_label="Match 1",
        )
        session.add(match)
        await session.commit()
        print(f"Seeded tenant='demo-club' match_id='{match.id}'")


if __name__ == "__main__":
    asyncio.run(seed_demo_data())
