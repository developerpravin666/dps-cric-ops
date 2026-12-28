"""Create tenant-scoped surfaces table and seed defaults (including 'ground') in existing tenant schemas.

Revision ID: 0005_tenant_surfaces
Revises: 0004_public_control_plane_only
Create Date: 2026-12-27
"""
from __future__ import annotations

import uuid
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0005_tenant_surfaces"
down_revision: Union[str, None] = "0004_public_control_plane_only"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_SURFACES = [
    ("turf", "Turf"),
    ("astro", "Astro"),
    ("mat", "Mat"),
    ("cement", "Cement"),
    ("ground", "Ground"),
]


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    tenants = bind.execute(text("SELECT id, schema_name FROM public.tenants WHERE schema_name IS NOT NULL")).fetchall()
    for tenant_id, schema_name in tenants:
        op.execute(
            f"""
            CREATE TABLE IF NOT EXISTS "{schema_name}".surfaces (
                id VARCHAR(36) PRIMARY KEY,
                tenant_id VARCHAR(36) NOT NULL,
                code VARCHAR(32) NOT NULL,
                label VARCHAR(80) NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT true,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                CONSTRAINT uq_surface_tenant_code UNIQUE (tenant_id, code)
            );
            """
        )
        op.execute(
            f'CREATE INDEX IF NOT EXISTS ix_surfaces_tenant_id ON "{schema_name}".surfaces (tenant_id);'
        )
        op.execute(
            f'CREATE INDEX IF NOT EXISTS ix_surfaces_code ON "{schema_name}".surfaces (code);'
        )
        for code, label in DEFAULT_SURFACES:
            bind.execute(
                text(
                    f"""
                    INSERT INTO "{schema_name}".surfaces (id, tenant_id, code, label, is_active, created_at, updated_at)
                    VALUES (:id, :tenant_id, :code, :label, true, NOW(), NOW())
                    ON CONFLICT (tenant_id, code) DO NOTHING
                    """
                ),
                {"id": str(uuid.uuid4()), "tenant_id": str(tenant_id), "code": code, "label": label},
            )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    tenants = bind.execute(text("SELECT schema_name FROM public.tenants WHERE schema_name IS NOT NULL")).fetchall()
    for (schema_name,) in tenants:
        op.execute(f'DROP TABLE IF EXISTS "{schema_name}".surfaces;')
