"""Schema-per-tenant provisioning helper.

Every ground owner (tenant) gets an isolated PostgreSQL schema named `tenant_<slug>`.
Global control-plane tables (`tenants`, `users`, `tenant_memberships`) live in `public`.
Tenant-owned tables (`grounds`, `slots`, `bookings`, `tournaments`, `teams`, `players`,
`matches`, `ball_events`, `notification_logs`) are created inside each tenant's schema.
"""
from __future__ import annotations

import logging
import re

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Base

logger = logging.getLogger(__name__)

_SAFE_SCHEMA_RE = re.compile(r"^[a-z][a-z0-9_]{2,62}$")

TENANT_SCOPED_TABLE_NAMES = [
    "surfaces",
    "grounds",
    "slots",
    "bookings",
    "tournaments",
    "teams",
    "players",
    "matches",
    "ball_events",
    "notification_logs",
]

DEFAULT_SURFACES = [
    ("turf", "Turf"),
    ("astro", "Astro"),
    ("mat", "Mat"),
    ("cement", "Cement"),
    ("ground", "Ground"),
]


def slug_to_schema_name(slug: str) -> str:
    """Convert a tenant slug (e.g. 'demo-club') into a safe PostgreSQL schema name ('tenant_demo_club')."""
    normalized = re.sub(r"[^a-z0-9]+", "_", slug.lower().strip()).strip("_")
    schema_name = f"tenant_{normalized}"[:63]
    return validate_schema_name(schema_name)


def validate_schema_name(schema_name: str) -> str:
    if not schema_name or not _SAFE_SCHEMA_RE.match(schema_name):
        raise ValueError(f"Invalid tenant schema name: {schema_name!r}")
    return schema_name


async def seed_default_surfaces(session: AsyncSession, tenant_id: str, schema_name: str) -> None:
    """Idempotently seed default playing surface options (including 'ground') in a tenant schema."""
    safe_schema = validate_schema_name(schema_name)
    dialect = session.bind.dialect.name if session.bind is not None else "postgresql"
    if dialect != "postgresql":
        return

    from app.models.base import new_uuid

    await session.execute(text(f'SET LOCAL search_path TO "{safe_schema}", public'))
    for code, label in DEFAULT_SURFACES:
        await session.execute(
            text(
                f"""
                INSERT INTO "{safe_schema}".surfaces (id, tenant_id, code, label, is_active, created_at, updated_at)
                VALUES (:id, :tenant_id, :code, :label, true, NOW(), NOW())
                ON CONFLICT (tenant_id, code) DO NOTHING
                """
            ),
            {"id": new_uuid(), "tenant_id": tenant_id, "code": code, "label": label},
        )
    await session.execute(text("SET LOCAL search_path TO public"))


async def provision_tenant_schema(
    session: AsyncSession,
    schema_name: str,
    tenant_id: str | None = None,
) -> None:
    """Create the tenant's isolated PostgreSQL schema and all tenant-owned tables inside it.

    Important PostgreSQL details handled here:
    1. Checks `information_schema.tables` specifically for `table_schema = :schema_name`
       instead of SQLAlchemy's `checkfirst=True`, which would falsely match tables in `public`.
    2. Uses `SET LOCAL search_path TO "<safe_schema>", public` WITHOUT `schema_translate_map`,
       so new tables are created in `<safe_schema>` while foreign keys to `tenants`/`users`
       continue to resolve to `public.tenants` and `public.users`.
    3. Resets `search_path` back to `public` after provisioning.

    On SQLite (unit tests), this safely no-ops because SQLite uses a single in-memory catalog.
    """
    safe_schema = validate_schema_name(schema_name)
    dialect = session.bind.dialect.name if session.bind is not None else "postgresql"
    if dialect != "postgresql":
        logger.debug("Skipping CREATE SCHEMA for non-PostgreSQL dialect (%s).", dialect)
        return

    # 1. Create schema
    await session.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{safe_schema}"'))

    # 2. Check which tenant-scoped tables already exist *inside this exact schema*
    existing_res = await session.execute(
        text(
            """
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = :schema_name
            """
        ),
        {"schema_name": safe_schema},
    )
    existing_tables = {row[0] for row in existing_res.all()}
    missing_tables = [
        Base.metadata.tables[name]
        for name in TENANT_SCOPED_TABLE_NAMES
        if name not in existing_tables
    ]

    # 3. Create missing tables inside <safe_schema> while keeping public visible for FK resolution
    if missing_tables:
        await session.execute(text(f'SET LOCAL search_path TO "{safe_schema}", public'))
        conn = await session.connection()

        def _create_tables(sync_conn) -> None:
            Base.metadata.create_all(bind=sync_conn, tables=missing_tables, checkfirst=False)

        await conn.run_sync(_create_tables)

    # 4. Ensure GiST overlap & double-booking constraints exist inside <safe_schema>
    await session.execute(
        text(
            f"""
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'
                ) AND NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'ex_slots_no_overlap'
                      AND connamespace = (SELECT oid FROM pg_namespace WHERE nspname = '{safe_schema}')
                ) THEN
                    ALTER TABLE "{safe_schema}".slots
                    ADD CONSTRAINT ex_slots_no_overlap
                    EXCLUDE USING gist (
                        ground_id WITH =,
                        tstzrange(start_time, end_time, '[)') WITH &&
                    );
                END IF;
            END $$;
            """
        )
    )
    await session.execute(
        text(
            f"""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_active_booking_per_slot
            ON "{safe_schema}".bookings (tenant_id, slot_id)
            WHERE status IN ('HELD', 'PENDING', 'CONFIRMED', 'PAYMENT_RECEIVED');
            """
        )
    )

    # 5. Seed default surfaces if tenant_id is provided
    if tenant_id:
        await seed_default_surfaces(session, tenant_id, safe_schema)

    # 6. Reset search_path back to public
    await session.execute(text("SET LOCAL search_path TO public"))
    logger.info("Provisioned isolated PostgreSQL schema %r.", safe_schema)
