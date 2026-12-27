from __future__ import annotations

from sqlalchemy import String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TenantScopedMixin, TimestampMixin, new_uuid


class NotificationLog(Base, TenantScopedMixin, TimestampMixin):
    __tablename__ = "notification_logs"
    __table_args__ = (
        UniqueConstraint("provider_message_id", name="uq_notification_provider_msg_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    channel: Mapped[str] = mapped_column(String(24), index=True, nullable=False)  # whatsapp | fcm
    template_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    recipient_masked: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_message_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="queued", nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    payload_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
