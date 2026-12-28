"""Idempotent seed script for local development and demo clubs.

Usage:
    python -m app.seed
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.core.bootstrap import bootstrap_database
from app.core.database import get_session_factory, set_tenant_context
from app.core.security import hash_password
from app.core.tenant_schema import provision_tenant_schema, slug_to_schema_name
from app.models.booking import Ground, Slot
from app.models.scoring import BallEvent
from app.models.tenant import Tenant, TenantMembership, User
from app.models.tournament import Match, Team, Tournament


async def seed_demo_data() -> None:
    await bootstrap_database(run_migrations=True)
    factory = get_session_factory()
    async with factory() as session:
        existing = await session.execute(select(Tenant).where(Tenant.slug == "demo-club"))
        if existing.scalar_one_or_none() is not None:
            print("Demo tenant 'demo-club' already seeded.")
            return

        schema_name = slug_to_schema_name("demo-club")
        tenant = Tenant(
            slug="demo-club",
            schema_name=schema_name,
            name="DPS Cricket Club",
            timezone="Asia/Kolkata",
        )
        session.add(tenant)
        await session.flush()
        await provision_tenant_schema(session, schema_name, tenant_id=tenant.id)
        await set_tenant_context(session, tenant.id, schema_name=schema_name)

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

        ground_a = Ground(
            tenant_id=tenant.id,
            name="DPS Turf Arena A",
            location="Sector 14, Sports Complex",
            surface="turf",
            hourly_rate=1800,
            currency="INR",
            has_floodlights=True,
        )
        ground_b = Ground(
            tenant_id=tenant.id,
            name="DPS Box Cricket Court B",
            location="Sector 14, Floodlit Roof",
            surface="astro",
            hourly_rate=1200,
            currency="INR",
            has_floodlights=True,
        )
        session.add_all([ground_a, ground_b])
        await session.flush()

        today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        for day_offset in (0, 1):
            day = today + timedelta(days=day_offset)
            for h in (6, 8, 16, 18, 20):
                st = day + timedelta(hours=h)
                session.add(
                    Slot(
                        tenant_id=tenant.id,
                        ground_id=ground_a.id,
                        start_time=st,
                        end_time=st + timedelta(hours=2),
                        price=3600 if h < 18 else 4200,
                    )
                )
                session.add(
                    Slot(
                        tenant_id=tenant.id,
                        ground_id=ground_b.id,
                        start_time=st,
                        end_time=st + timedelta(hours=2),
                        price=2400,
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
        team_c = Team(tenant_id=tenant.id, tournament_id=tournament.id, name="Spartans CC", short_code="SPA")
        team_d = Team(tenant_id=tenant.id, tournament_id=tournament.id, name="Metro Knights", short_code="MKN")
        session.add_all([team_a, team_b, team_c, team_d])
        await session.flush()

        match = Match(
            tenant_id=tenant.id,
            tournament_id=tournament.id,
            ground_id=ground_a.id,
            team_a_id=team_a.id,
            team_b_id=team_b.id,
            team_a_name=team_a.name,
            team_b_name=team_b.name,
            venue_name=ground_a.name,
            scheduled_at=today + timedelta(hours=18),
            status="LIVE",
            match_format="T20",
            overs_per_innings=20,
            balls_per_over=6,
            players_per_side=11,
            round_label="Match 1",
            toss_winner_team_id=team_a.id,
            toss_decision="bat",
            batting_first_team_id=team_a.id,
        )
        session.add(match)
        await session.flush()

        # Seed a few initial Stumps-style deliveries so the live scoreboard opens populated
        opening_balls = [
            ("seed-1", 1, "R. Sharma", "V. Iyer", "M. Siraj", 1, "NONE", 0, False),
            ("seed-2", 2, "V. Iyer", "R. Sharma", "M. Siraj", 4, "NONE", 0, False),
            ("seed-3", 3, "V. Iyer", "R. Sharma", "M. Siraj", 0, "WIDE", 0, False),
            ("seed-4", 4, "V. Iyer", "R. Sharma", "M. Siraj", 6, "NONE", 0, False),
        ]
        for cid, seq, striker, non_striker, bowler, runs, ext, ext_runs, wkt in opening_balls:
            session.add(
                BallEvent(
                    tenant_id=tenant.id,
                    match_id=match.id,
                    client_event_id=cid,
                    sequence_no=seq,
                    event_type="DELIVERY",
                    innings_number=1,
                    striker_id=striker,
                    non_striker_id=non_striker,
                    bowler_id=bowler,
                    runs_off_bat=runs,
                    extra_type=ext,
                    extra_runs=ext_runs,
                    is_wicket=wkt,
                    recorded_by_user_id=scorer.id,
                )
            )

        await session.commit()
        print(f"Seeded tenant='demo-club' match_id='{match.id}'")


if __name__ == "__main__":
    asyncio.run(seed_demo_data())
