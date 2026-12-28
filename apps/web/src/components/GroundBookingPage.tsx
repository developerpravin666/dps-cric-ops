import { useCallback, useEffect, useState } from "react";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { confirmBookingSchema, holdBookingSchema, parseOrThrow } from "../lib/schemas";

interface GroundItem {
  id: string;
  name: string;
  location: string;
  surface: string;
  hourly_rate: number;
  currency: string;
  has_floodlights: boolean;
}

interface SlotItem {
  id: string;
  ground_id: string;
  start_time: string;
  end_time: string;
  price: number;
  is_available: boolean;
  active_booking_status?: string | null;
  active_booking_id?: string | null;
  active_booking_code?: string | null;
}

interface BookingItem {
  id: string;
  ground_id: string;
  slot_id: string;
  status: string;
  amount: number;
  currency: string;
  booking_code?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  team_name?: string | null;
  payment_ref?: string | null;
  refund_status?: string | null;
}

function fmtWindow(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  return `${s.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} – ${e.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function GroundBookingPage({ session, onRequireAuth }: Props) {
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const todayStr = new Date().toISOString().slice(0, 10);

  const [grounds, setGrounds] = useState<GroundItem[]>([]);
  const [selectedGroundId, setSelectedGroundId] = useState<string>("");
  const [date, setDate] = useState<string>(todayStr);
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [myBookings, setMyBookings] = useState<BookingItem[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("+919876543210");
  const [teamName, setTeamName] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [activeHold, setActiveHold] = useState<BookingItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadGrounds = useCallback(async () => {
    try {
      const list = await apiRequest<GroundItem[]>(`/bookings/public/${tenantSlug}/grounds`);
      setGrounds(list);
      if (list.length > 0 && !selectedGroundId) {
        setSelectedGroundId(list[0].id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load grounds");
    }
  }, [tenantSlug, selectedGroundId]);

  const loadSlots = useCallback(async () => {
    if (!selectedGroundId) return;
    try {
      const list = await apiRequest<SlotItem[]>(
        `/bookings/public/${tenantSlug}/grounds/${selectedGroundId}/slots?date=${date}`
      );
      setSlots(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load slots");
    }
  }, [tenantSlug, selectedGroundId, date]);

  const loadMyBookings = useCallback(async () => {
    if (!session) return;
    try {
      const list = await apiRequest<BookingItem[]>("/bookings/me", {}, session.access_token);
      setMyBookings(list);
    } catch {
      // ignore if unauthorized
    }
  }, [session]);

  useEffect(() => {
    void loadGrounds();
  }, [loadGrounds]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  useEffect(() => {
    void loadMyBookings();
  }, [loadMyBookings]);

  const handleHoldSlot = async (slot: SlotItem) => {
    if (!session) {
      onRequireAuth();
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      const body = parseOrThrow(holdBookingSchema, {
        ground_id: slot.ground_id,
        slot_id: slot.id,
        idempotency_key: `hold-${slot.id}-${Date.now()}`,
        customer_name: customerName || session.full_name,
        customer_phone: customerPhone,
        team_name: teamName || null,
      });
      const booking = await apiRequest<BookingItem>(
        "/bookings/hold",
        {
          method: "POST",
          headers: { "Idempotency-Key": body.idempotency_key },
          body: JSON.stringify(body),
        },
        session.access_token
      );
      setActiveHold(booking);
      setMsg(`Slot held! Code: ${booking.booking_code}. Confirm below within 10 minutes.`);
      await Promise.all([loadSlots(), loadMyBookings()]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Hold failed");
    }
  };

  const handleConfirm = async (bookingId: string) => {
    if (!session) return;
    setErr(null);
    try {
      const body = parseOrThrow(confirmBookingSchema, { payment_ref: paymentRef || null });
      const confirmed = await apiRequest<BookingItem>(
        `/bookings/${bookingId}/confirm`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
        session.access_token
      );
      setActiveHold(null);
      setPaymentRef("");
      setMsg(
        `Confirmed! Code: ${confirmed.booking_code} • Payment Ref: ${confirmed.payment_ref}. WhatsApp & FCM confirmation logged.`
      );
      await Promise.all([loadSlots(), loadMyBookings()]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Confirmation failed");
    }
  };

  const handleCancel = async (bookingId: string) => {
    if (!session) return;
    setErr(null);
    try {
      const cancelled = await apiRequest<BookingItem>(
        `/bookings/${bookingId}/cancel`,
        { method: "POST" },
        session.access_token
      );
      if (activeHold?.id === bookingId) setActiveHold(null);
      setMsg(`Cancelled booking ${cancelled.booking_code || bookingId} • Refund: ${cancelled.refund_status}`);
      await Promise.all([loadSlots(), loadMyBookings()]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Cancel failed");
    }
  };

  return (
    <section>
      <div className="card">
        <h2>End-to-End Ground Booking</h2>
        {err && <div className="alert error">{err}</div>}
        {msg && <div className="alert success">{msg}</div>}

        <div className="grid-4" style={{ marginTop: 12 }}>
          <label className="field">
            <span>Select Ground</span>
            <select value={selectedGroundId} onChange={(e) => setSelectedGroundId(e.target.value)}>
              {grounds.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.surface})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Customer / Contact Name</span>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={session?.full_name || "Your name"}
            />
          </label>
          <label className="field">
            <span>Phone (WhatsApp reminder)</span>
            <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
          </label>
        </div>
        <label className="field" style={{ marginTop: 10, maxWidth: 320 }}>
          <span>Team Name (optional)</span>
          <input value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. Royal Strikers" />
        </label>
      </div>

      {/* Hold Confirmation Box */}
      {activeHold && (
        <div className="card" style={{ borderColor: "var(--warn)" }}>
          <div className="row-between">
            <div>
              <div className="kpi-label">Active Slot Hold</div>
              <div style={{ fontWeight: 800, marginTop: 4 }}>
                {activeHold.booking_code} • {activeHold.currency} {activeHold.amount}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input
                placeholder="Payment Ref / UPI ID (optional)"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
              />
              <button
                type="button"
                className="pad-btn primary"
                onClick={() => void handleConfirm(activeHold.id)}
              >
                Confirm Booking
              </button>
              <button
                type="button"
                className="pad-btn danger"
                onClick={() => void handleCancel(activeHold.id)}
              >
                Release Hold
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slots Grid */}
      <div className="card">
        <h3>Slots for {date}</h3>
        {slots.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>
            No slots generated for this date yet. Use Tenant Admin → Generate Slots to add slots.
          </p>
        ) : (
          <div className="grid-2">
            {slots.map((slot) => (
              <button
                key={slot.id}
                type="button"
                disabled={!slot.is_available}
                className={`slot-btn ${
                  slot.active_booking_status === "CONFIRMED"
                    ? "booked"
                    : slot.active_booking_status === "HELD"
                    ? "held"
                    : ""
                }`}
                onClick={() => void handleHoldSlot(slot)}
              >
                <div style={{ fontWeight: 700 }}>{fmtWindow(slot.start_time, slot.end_time)}</div>
                <div style={{ color: "var(--muted)", fontSize: "0.85rem", marginTop: 4 }}>
                  INR {slot.price} • {slot.is_available ? "AVAILABLE (Click to hold)" : slot.active_booking_status}
                  {slot.active_booking_code ? ` • ${slot.active_booking_code}` : ""}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* My Bookings Table */}
      <div className="card table-wrap">
        <h3>My Bookings</h3>
        {!session ? (
          <p style={{ color: "var(--muted)" }}>Sign in to view and manage your bookings.</p>
        ) : myBookings.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>You have no bookings yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Status</th>
                <th>Amount</th>
                <th>Team / Contact</th>
                <th>Payment / Refund</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {myBookings.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.booking_code || b.id.slice(0, 8)}</strong></td>
                  <td>{b.status}</td>
                  <td>{b.currency} {b.amount}</td>
                  <td>{b.team_name || b.customer_name || "—"}</td>
                  <td>{b.refund_status || b.payment_ref || "—"}</td>
                  <td style={{ display: "flex", gap: 6 }}>
                    {b.status === "HELD" && (
                      <button
                        type="button"
                        className="ball-edit-btn"
                        onClick={() => void handleConfirm(b.id)}
                      >
                        Confirm
                      </button>
                    )}
                    {(b.status === "HELD" || b.status === "CONFIRMED") && (
                      <button
                        type="button"
                        className="ball-edit-btn"
                        style={{ color: "#fca5a5" }}
                        onClick={() => void handleCancel(b.id)}
                      >
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
