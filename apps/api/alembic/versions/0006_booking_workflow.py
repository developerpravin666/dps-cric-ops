"""Add full booking workflow columns (negotiation amount, payment received, refund) to all tenant schemas.

Revision ID: 0006_booking_workflow
Revises: 0005_tenant_surfaces
Create Date: 2026-12-28
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0006_booking_workflow"
down_revision: Union[str, None] = "0005_tenant_surfaces"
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
            ALTER TABLE "{schema_name}".bookings
                ADD COLUMN IF NOT EXISTS original_amount NUMERIC(10, 2),
                ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
                ADD COLUMN IF NOT EXISTS negotiation_note VARCHAR(500),
                ADD COLUMN IF NOT EXISTS payment_method VARCHAR(32),
                ADD COLUMN IF NOT EXISTS payment_received_at TIMESTAMPTZ,
                ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10, 2),
                ADD COLUMN IF NOT EXISTS refund_ref VARCHAR(120),
                ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;
            """
        )
        op.execute(
            f"""
            UPDATE "{schema_name}".bookings
            SET original_amount = amount
            WHERE original_amount IS NULL;
            """
        )
        op.execute(f'DROP INDEX IF EXISTS "{schema_name}".uq_active_booking_per_slot;')
        op.execute(
            f"""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_active_booking_per_slot
            ON "{schema_name}".bookings (tenant_id, slot_id)
            WHERE status IN ('HELD', 'PENDING', 'CONFIRMED', 'PAYMENT_RECEIVED');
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
        op.execute(
            f"""
            ALTER TABLE "{schema_name}".bookings
                DROP COLUMN IF EXISTS refunded_at,
                DROP COLUMN IF EXISTS refund_ref,
                DROP COLUMN IF EXISTS refund_amount,
                DROP COLUMN IF EXISTS payment_received_at,
                DROP COLUMN IF EXISTS payment_method,
                DROP COLUMN IF EXISTS negotiation_note,
                DROP COLUMN IF EXISTS discount_amount,
                DROP COLUMN IF EXISTS original_amount;
            """
        )
