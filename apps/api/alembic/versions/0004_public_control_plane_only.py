"""Keep only global control-plane tables in public schema.

In schema-per-tenant architecture:
- `public` holds ONLY: `tenants`, `users`, `tenant_memberships` (plus `alembic_version`).
- Each `tenant_<slug>` schema holds: `grounds`, `slots`, `bookings`, `tournaments`,
  `teams`, `players`, `matches`, `ball_events`, `notification_logs`.

Revision ID: 0004_public_control_plane_only
Revises: 0003_schema_per_tenant
Create Date: 2026-12-27
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "0004_public_control_plane_only"
down_revision: Union[str, None] = "0003_schema_per_tenant"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TENANT_TABLES_DROP_ORDER = [
    "notification_logs",
    "ball_events",
    "matches",
    "players",
    "teams",
    "tournaments",
    "bookings",
    "slots",
    "grounds",
]


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    for table_name in TENANT_TABLES_DROP_ORDER:
        op.execute(f'DROP TABLE IF EXISTS public."{table_name}" CASCADE;')


def downgrade() -> None:
    # Tenant tables belong in per-tenant schemas (`tenant_<slug>`), not `public`.
    # Use `provision_tenant_schema` to create them for any tenant.
    pass
