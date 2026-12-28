"""Add optional cricket nickname column to players table in all tenant schemas.

Revision ID: 0007_player_nickname
Revises: 0006_booking_workflow
Create Date: 2026-12-28
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0007_player_nickname"
down_revision: Union[str, None] = "0006_booking_workflow"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    tenants = bind.execute(
        text("SELECT schema_name FROM public.tenants WHERE schema_name IS NOT NULL")
    ).fetchall()
    for (schema_name,) in tenants:
        op.execute(
            f'ALTER TABLE "{schema_name}".players ADD COLUMN IF NOT EXISTS nickname VARCHAR(80);'
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    tenants = bind.execute(
        text("SELECT schema_name FROM public.tenants WHERE schema_name IS NOT NULL")
    ).fetchall()
    for (schema_name,) in tenants:
        op.execute(
            f'ALTER TABLE "{schema_name}".players DROP COLUMN IF EXISTS nickname;'
        )
