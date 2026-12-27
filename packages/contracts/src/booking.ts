export type BookingStatus = "HELD" | "CONFIRMED" | "CANCELLED" | "EXPIRED";

export interface Ground {
  id: string;
  tenant_id: string;
  name: string;
  location: string;
  surface: "turf" | "mat" | "astro" | "cement";
  hourly_rate: number;
  currency: string;
  has_floodlights: boolean;
}

export interface Slot {
  id: string;
  ground_id: string;
  start_time: string;
  end_time: string;
  price: number;
  is_available: boolean;
  active_booking_status?: BookingStatus | null;
}

export interface Booking {
  id: string;
  tenant_id: string;
  ground_id: string;
  slot_id: string;
  booked_by_user_id: string;
  status: BookingStatus;
  amount: number;
  currency: string;
  hold_expires_at?: string | null;
  confirmed_at?: string | null;
  cancelled_at?: string | null;
  refund_status?: string | null;
  idempotency_key: string;
}
