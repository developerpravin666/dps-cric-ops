"""Add schema-per-tenant support (tenants.schema_name) and users.is_superadmin.

Revision ID: 0003_schema_per_tenant
Revises: 0002_e2e_scoring_booking
Create Date: 2026-12-27
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_schema_per_tenant"
down_revision: Union[str, None] = "0002_e2e_scoring_booking"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("tenants", sa.Column("schema_name", sa.String(length=63), nullable=True))
    op.create_index("ix_tenants_schema_name", "tenants", ["schema_name"], unique=True)

    op.add_column(
        "users",
        sa.Column("is_superadmin", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )

    # Backfill schema_name for any existing tenant rows using safe lowercase slug format
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute(
            """
            UPDATE tenants
            SET schema_name = 'tenant_' || regexp_replace(lower(slug), '[^a-z0-9]+', '_', 'g')
            WHERE schema_name IS NULL;
            """
        )


def downgrade() -> None:
    op.drop_column("users", "is_superadmin")
    op.drop_index("ix_tenants_schema_name", table_name="tenants")
    op.drop_column("tenants", "schema_name")
