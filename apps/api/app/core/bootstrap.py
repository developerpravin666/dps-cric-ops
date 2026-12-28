"""Automatic database creation and Alembic migration bootstrap.

Usage:
    python -m app.core.bootstrap

Ensures that:
1. The target PostgreSQL database exists (creates it if missing, using safe identifier validation).
2. Required extensions (pgcrypto, btree_gist) are enabled when permitted.
3. Pending Alembic migrations are applied (`alembic upgrade head`).
"""
from __future__ import annotations

import asyncio
import logging
import re
from pathlib import Path
from urllib.parse import unquote

import asyncpg
from sqlalchemy.engine import make_url

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_SAFE_DB_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]{0,62}$")


def validate_db_name(db_name: str) -> str:
    """Validate PostgreSQL database identifier to prevent SQL injection."""
    if not db_name or not _SAFE_DB_NAME_RE.match(db_name):
        raise ValueError(f"Unsafe or invalid database name: {db_name!r}")
    return db_name


def _asyncpg_connect_kwargs(database_url: str, target_db: str) -> tuple[str, dict]:
    url = make_url(database_url)
    host = url.host or "localhost"
    port = url.port or 5432
    user = unquote(url.username) if url.username else None
    password = unquote(url.password) if url.password else None
    ssl_mode = url.query.get("ssl") or url.query.get("sslmode")

    kwargs: dict = {
        "host": host,
        "port": port,
        "user": user,
        "password": password,
        "database": target_db,
        "timeout": 10.0,
    }
    if ssl_mode in ("require", "verify-ca", "verify-full"):
        kwargs["ssl"] = "require"
    return (url.database or ""), kwargs


async def ensure_database_exists(database_url: str | None = None) -> bool:
    """Create the PostgreSQL database if it does not already exist.

    Returns True if the database was newly created, False if it already existed or was skipped.
    """
    db_url = database_url or get_settings().database_url
    if not db_url.startswith("postgresql"):
        logger.debug("Skipping PostgreSQL database creation for non-Postgres URL.")
        return False

    raw_db_name, connect_kwargs = _asyncpg_connect_kwargs(db_url, target_db="postgres")
    if not raw_db_name or raw_db_name == "postgres":
        return False

    db_name = validate_db_name(raw_db_name)

    try:
        # First check if the target database is already reachable
        target_kwargs = dict(connect_kwargs)
        target_kwargs["database"] = db_name
        conn = await asyncpg.connect(**target_kwargs)
        try:
            await _ensure_extensions(conn)
        finally:
            await conn.close()
        return False
    except asyncpg.InvalidCatalogNameError:
        logger.info("Database %r does not exist; creating it automatically...", db_name)
    except Exception as exc:
        logger.warning("Could not pre-check database %r (%s); continuing.", db_name, exc)
        return False

    # Connect to the maintenance 'postgres' database to create the missing database
    admin_conn = await asyncpg.connect(**connect_kwargs)
    try:
        exists = await admin_conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            db_name,
        )
        if not exists:
            # Safe: db_name passed strict _SAFE_DB_NAME_RE validation
            await admin_conn.execute(f'CREATE DATABASE "{db_name}"')
            logger.info("Created PostgreSQL database %r.", db_name)
            created = True
        else:
            created = False
    except Exception as exc:
        logger.warning("Could not create database %r (%s). Ensure the role has CREATEDB.", db_name, exc)
        return False
    finally:
        await admin_conn.close()

    # Enable extensions in the newly created database
    try:
        target_kwargs = dict(connect_kwargs)
        target_kwargs["database"] = db_name
        conn = await asyncpg.connect(**target_kwargs)
        try:
            await _ensure_extensions(conn)
        finally:
            await conn.close()
    except Exception as exc:
        logger.warning("Could not initialize extensions on %r (%s).", db_name, exc)

    return created


async def _ensure_extensions(conn: asyncpg.Connection) -> None:
    for ext in ("pgcrypto", "btree_gist"):
        try:
            await conn.execute(f'CREATE EXTENSION IF NOT EXISTS "{ext}"')
        except Exception as exc:
            logger.warning("Could not ensure extension %r (%s).", ext, exc)


def run_alembic_upgrade_head() -> None:
    """Run `alembic upgrade head` programmatically."""
    from alembic import command
    from alembic.config import Config

    api_root = Path(__file__).resolve().parents[2]
    alembic_ini = api_root / "alembic.ini"
    cfg = Config(str(alembic_ini))
    cfg.set_main_option("script_location", str(api_root / "alembic"))
    url = get_settings().database_url.replace("%", "%%")
    cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(cfg, "head")


async def seed_default_superadmin() -> bool:
    """Idempotently create the default platform superadmin from config."""
    from sqlalchemy import select

    from app.core.database import get_session_factory
    from app.core.security import hash_password
    from app.models.tenant import User

    settings = get_settings()
    email = settings.superadmin_email.lower().strip()
    if not email or not settings.superadmin_password:
        logger.warning("SUPERADMIN_EMAIL or SUPERADMIN_PASSWORD not set; skipping superadmin seed.")
        return False

    factory = get_session_factory()
    async with factory() as session:
        existing = await session.execute(select(User).where(User.email == email))
        user = existing.scalar_one_or_none()
        if user is not None:
            if not user.is_superadmin:
                user.is_superadmin = True
                await session.commit()
            return False

        admin = User(
            email=email,
            full_name=settings.superadmin_full_name,
            password_hash=hash_password(settings.superadmin_password),
            is_superadmin=True,
            is_active=True,
        )
        session.add(admin)
        await session.commit()
        logger.info("Seeded default platform superadmin: %s", email)
        return True


async def bootstrap_database(run_migrations: bool = True) -> None:
    """Ensure the database exists, extensions are installed, migrations are at head, and superadmin exists."""
    await ensure_database_exists()
    if run_migrations:
        await asyncio.to_thread(run_alembic_upgrade_head)
        try:
            await seed_default_superadmin()
        except Exception as exc:
            logger.warning("Could not seed default superadmin (%s).", exc)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(bootstrap_database(run_migrations=True))
