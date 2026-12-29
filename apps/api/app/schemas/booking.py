from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class SurfaceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=2, max_length=32, pattern=r"^[a-z0-9_]+$")
    label: str = Field(min_length=2, max_length=80)


class SurfaceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(min_length=2, max_length=80)
    is_active: bool = True


class SurfaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    code: str
    label: str
    is_active: bool


class GroundCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=160)
    location: str = Field(min_length=2, max_length=240)
    surface: str = Field(default="ground", min_length=2, max_length=32, pattern=r"^[a-z0-9_]+$")
    hourly_rate: float = Field(gt=0)
    currency: str = Field(default="INR", max_length=8)
    has_floodlights: bool = True


class GroundUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=160)
    location: str = Field(min_length=2, max_length=240)
    surface: str = Field(min_length=2, max_length=32, pattern=r"^[a-z0-9_]+$")
    hourly_rate: float = Field(gt=0)
    has_floodlights: bool = True
    is_published: bool = True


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
    is_published: bool = True


class GenerateSlotsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    start_hour: int = Field(default=6, ge=0, le=22)
    end_hour: int = Field(default=22, ge=1, le=24)
    duration_hours: int = Field(default=2, ge=1, le=6)
    duration_minutes: int | None = Field(default=None, ge=15, le=360)
    price: float | None = Field(default=None, gt=0)


class SlotOut(BaseModel):
    id: str
    ground_id: str
    start_time: datetime
    end_time: datetime
    price: float
    is_available: bool
    active_booking_status: str | None = None
    active_booking_id: str | None = None
    active_booking_code: str | None = None


class HoldBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ground_id: str = Field(min_length=1)
    slot_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=4, max_length=128)
    customer_name: str | None = Field(default=None, max_length=160)
    customer_phone: str | None = Field(default=None, max_length=32)
    team_name: str | None = Field(default=None, max_length=140)
    notes: str | None = Field(default=None, max_length=500)
    amount: float | None = Field(default=None, ge=0)
    negotiation_note: str | None = Field(default=None, max_length=500)


class CustomTimeBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ground_id: str = Field(min_length=1)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    tz_offset_minutes: int = Field(default=0, ge=-840, le=840)
    ends_next_day: bool = False
    idempotency_key: str = Field(min_length=4, max_length=128)
    customer_name: str | None = Field(default=None, max_length=160)
    customer_phone: str | None = Field(default=None, max_length=32)
    team_name: str | None = Field(default=None, max_length=140)
    notes: str | None = Field(default=None, max_length=500)
    amount: float | None = Field(default=None, ge=0)
    negotiation_note: str | None = Field(default=None, max_length=500)


class BookingUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    start_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    end_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    tz_offset_minutes: int = Field(default=0, ge=-840, le=840)
    ends_next_day: bool = False
    customer_name: str | None = Field(default=None, max_length=160)
    customer_phone: str | None = Field(default=None, max_length=32)
    team_name: str | None = Field(default=None, max_length=140)
    notes: str | None = Field(default=None, max_length=500)
    amount: float | None = Field(default=None, ge=0)
    negotiation_note: str | None = Field(default=None, max_length=500)
    payment_method: str | None = Field(default=None, max_length=32)
    payment_ref: str | None = Field(default=None, max_length=120)


class ConfirmBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount: float | None = Field(default=None, ge=0)
    negotiation_note: str | None = Field(default=None, max_length=500)
    payment_method: str | None = Field(default=None, max_length=32)
    payment_ref: str | None = Field(default=None, max_length=120)


class PaymentReceivedRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    payment_method: str = Field(default="UPI", min_length=2, max_length=32)
    payment_ref: str | None = Field(default=None, max_length=120)
    amount: float | None = Field(default=None, ge=0)
    negotiation_note: str | None = Field(default=None, max_length=500)


class RefundBookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    refund_amount: float = Field(ge=0)
    refund_ref: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=500)


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    ground_id: str
    ground_name: str | None = None
    slot_id: str
    slot_start_time: datetime | None = None
    slot_end_time: datetime | None = None
    booked_by_user_id: str
    status: str
    amount: float
    original_amount: float | None = None
    discount_amount: float = 0
    currency: str
    booking_code: str | None = None
    customer_name: str | None = None
    customer_phone: str | None = None
    team_name: str | None = None
    notes: str | None = None
    negotiation_note: str | None = None
    payment_ref: str | None = None
    payment_method: str | None = None
    payment_received_at: datetime | None = None
    hold_expires_at: datetime | None = None
    confirmed_at: datetime | None = None
    cancelled_at: datetime | None = None
    refund_status: str | None = None
    refund_amount: float | None = None
    refund_ref: str | None = None
    refunded_at: datetime | None = None
    idempotency_key: str
