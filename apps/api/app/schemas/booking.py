from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class GroundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    name: str
    location: str
    surface: str
    hourly_rate: float
    currency: str
    has_floodlights: bool


class SlotOut(BaseModel):
    id: str
    ground_id: str
    start_time: datetime
    end_time: datetime
    price: float
    is_available: bool
    active_booking_status: str | None = None


class HoldBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ground_id: str = Field(min_length=1)
    slot_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=4, max_length=128)


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    ground_id: str
    slot_id: str
    booked_by_user_id: str
    status: str
    amount: float
    currency: str
    hold_expires_at: datetime | None = None
    confirmed_at: datetime | None = None
    cancelled_at: datetime | None = None
    refund_status: str | None = None
    idempotency_key: str
