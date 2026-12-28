"""Create match_score table in all existing tenant schemas to persist full match score JSON snapshots.

Revision ID: 0008_match_score
Revises: 0007_player_nickname
Create Date: 2026-12-28
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0008_match_score"
down_revision: Union[str, None] = "0007_player_nickname"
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
            f"""
            CREATE TABLE IF NOT EXISTS "{schema_name}".match_score (
                id VARCHAR(36) PRIMARY KEY,
                tenant_id VARCHAR(36) NOT NULL REFERENCES public.tenants(id),
                match_id VARCHAR(36) NOT NULL REFERENCES "{schema_name}".matches(id) ON DELETE CASCADE,
                status VARCHAR(24) NOT NULL DEFAULT 'LIVE',
                current_innings INTEGER NOT NULL DEFAULT 1,
                result_text VARCHAR(255),
                innings_1_runs INTEGER NOT NULL DEFAULT 0,
                innings_1_wickets INTEGER NOT NULL DEFAULT 0,
                innings_1_overs VARCHAR(16) NOT NULL DEFAULT '0.0',
                innings_2_runs INTEGER NOT NULL DEFAULT 0,
                innings_2_wickets INTEGER NOT NULL DEFAULT 0,
                innings_2_overs VARCHAR(16) NOT NULL DEFAULT '0.0',
                event_count INTEGER NOT NULL DEFAULT 0,
                snapshot_json JSONB NOT NULL DEFAULT '{{}}'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                CONSTRAINT uq_match_score_tenant_match UNIQUE (tenant_id, match_id)
            );
            """
        )
        op.execute(
            f'CREATE INDEX IF NOT EXISTS ix_match_score_tenant_id ON "{schema_name}".match_score (tenant_id);'
        )
        op.execute(
            f'CREATE INDEX IF NOT EXISTS ix_match_score_match_id ON "{schema_name}".match_score (match_id);'
        )
        op.execute(f'ALTER TABLE "{schema_name}".match_score ENABLE ROW LEVEL SECURITY;')
        op.execute(f'ALTER TABLE "{schema_name}".match_score FORCE ROW LEVEL SECURITY;')
        op.execute(f'DROP POLICY IF EXISTS p_match_score_tenant ON "{schema_name}".match_score;')
        op.execute(
            f"""
            CREATE POLICY p_match_score_tenant ON "{schema_name}".match_score
                USING (tenant_id = current_setting('app.tenant_id', true))
                WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    tenants = bind.execute(
        text("SELECT schema_name FROM public.tenants WHERE schema_name IS NOT NULL")
    ).fetchall()
    for (schema_name,) in tenants:
        op.execute(f'DROP TABLE IF EXISTS "{schema_name}".match_score;')
