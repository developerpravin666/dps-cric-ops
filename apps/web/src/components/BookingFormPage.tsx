import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { customBookingSchema, updateBookingSchema, validateForm } from "../lib/schemas";
import { SearchableSelect } from "./SearchableSelect";
import type { BookingItem } from "./BookingListPage";

interface GroundItem {
  id: string;
  name: string;
  surface: string;
  hourly_rate?: number;
}

interface SlotItem {
  id: string;
  ground_id: string;
  start_time: string;
  end_time: string;
  price: number;
  is_available: boolean;
  active_booking_status?: string | null;
}

function fmtCompactTime(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const t1 = s.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  const t2 = e.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  return `${t1} – ${t2}`;
}

function addMinutesToHHMM(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const total = Math.min(h * 60 + m + mins, 23 * 60 + 59);
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

function defaultStartHHMM(): string {
  const now = new Date();
  const rounded = Math.ceil((now.getMinutes() + 1) / 30) * 30;
  const total = Math.min(now.getHours() * 60 + rounded, 21 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function toLocalDateInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function toLocalTimeInput(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function diffHours(startHHMM: string, endHHMM: string, endsNextDay = false): number {
  const [sh, sm] = startHHMM.split(":").map(Number);
  const [eh, em] = endHHMM.split(":").map(Number);
  if (![sh, sm, eh, em].every(Number.isFinite)) return 0;
  let delta = eh * 60 + em - (sh * 60 + sm);
  if (endsNextDay) delta += 24 * 60;
  return delta / 60;
}

const COUNTRY_CODES = [
  { code: "+91", label: "🇮🇳 India (+91)" },
  { code: "+1", label: "🇺🇸 USA / Canada (+1)" },
  { code: "+44", label: "🇬🇧 United Kingdom (+44)" },
  { code: "+971", label: "🇦🇪 UAE (+971)" },
  { code: "+61", label: "🇦🇺 Australia (+61)" },
  { code: "+65", label: "🇸🇬 Singapore (+65)" },
  { code: "+64", label: "🇳🇿 New Zealand (+64)" },
  { code: "+27", label: "🇿🇦 South Africa (+27)" },
];

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function BookingFormPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const isAdmin = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)
  );
  const todayStr = new Date().toISOString().slice(0, 10);

  const [grounds, setGrounds] = useState<GroundItem[]>([]);
  const [selectedGroundId, setSelectedGroundId] = useState("");
  const [date, setDate] = useState(todayStr);
  const [startTime, setStartTime] = useState<string>(() => defaultStartHHMM());
  const [endTime, setEndTime] = useState<string>(() => addMinutesToHHMM(defaultStartHHMM(), 120));
  const [endsNextDay, setEndsNextDay] = useState(false);
  const [slots, setSlots] = useState<SlotItem[]>([]);
  // Blank & mandatory by default
  const [countryCode] = useState("+91");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [lookupHint, setLookupHint] = useState<string | null>(null);
  const [teamName, setTeamName] = useState("");
  const [notes, setNotes] = useState("");
  const [amount, setAmount] = useState("");
  const [negotiationNote, setNegotiationNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  const bookedSlots = useMemo(() => slots.filter((s) => !s.is_available), [slots]);

  const loadGrounds = useCallback(async () => {
    try {
      const list = await apiRequest<GroundItem[]>(`/bookings/public/${tenantSlug}/grounds`);
      setGrounds(list);
      if (!isEdit && list.length > 0 && !selectedGroundId) {
        setSelectedGroundId(list[0].id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load grounds");
    }
  }, [tenantSlug, isEdit, selectedGroundId]);

  const loadBookedSlots = useCallback(
    async (groundId: string, d: string) => {
      if (!groundId || !d) return;
      setLoadingSlots(true);
      try {
        const tz = new Date().getTimezoneOffset();
        const list = await apiRequest<SlotItem[]>(
          `/bookings/public/${tenantSlug}/grounds/${groundId}/slots?date=${d}&tz_offset_minutes=${tz}`
        );
        setSlots(list);
      } catch {
        setSlots([]);
      } finally {
        setLoadingSlots(false);
      }
    },
    [tenantSlug]
  );

  useEffect(() => {
    void loadGrounds();
  }, [loadGrounds]);

  useEffect(() => {
    if (selectedGroundId) {
      void loadBookedSlots(selectedGroundId, date);
    }
  }, [selectedGroundId, date, loadBookedSlots]);

  useEffect(() => {
    if (!isEdit || !id || !session) return;
    apiRequest<BookingItem>(`/bookings/${id}`, {}, session.access_token)
      .then((b) => {
        setSelectedGroundId(b.ground_id);
        if (b.slot_start_time && b.slot_end_time) {
          const sd = toLocalDateInput(b.slot_start_time);
          const ed = toLocalDateInput(b.slot_end_time);
          setDate(sd);
          setStartTime(toLocalTimeInput(b.slot_start_time));
          setEndTime(toLocalTimeInput(b.slot_end_time));
          setEndsNextDay(ed !== sd);
        }
        setCustomerName(b.customer_name || "");
        const rawPhone = (b.customer_phone || "").trim();
        setCustomerPhone(rawPhone.startsWith("+91") ? rawPhone.slice(3).trim() : rawPhone);
        setTeamName(b.team_name || "");
        setNotes(b.notes || "");
        setAmount(String(b.amount));
        setNegotiationNote(b.negotiation_note || "");
        setPaymentMethod(b.payment_method || "");
        setPaymentRef(b.payment_ref || "");
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load booking"));
  }, [isEdit, id, session]);

  const applyDuration = (mins: number) => {
    const [sh, sm] = startTime.split(":").map(Number);
    const total = (sh || 0) * 60 + (sm || 0) + mins;
    const wraps = total >= 24 * 60;
    const wrapped = total % (24 * 60);
    setEndTime(
      `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`
    );
    setEndsNextDay(wraps);
    const ground = grounds.find((g) => g.id === selectedGroundId);
    if (ground?.hourly_rate) {
      setAmount(String(Math.round(ground.hourly_rate * (mins / 60))));
    }
  };

  const lookupCustomer = useCallback(
    async (rawPhone: string) => {
      if (!session || isEdit) return;
      const digits = rawPhone.replace(/\D/g, "");
      if (digits.length < 10) {
        setLookupHint(null);
        return;
      }
      const fullPhone = `${countryCode}${digits}`;
      try {
        const res = await apiRequest<{
          found: boolean;
          customer_name?: string;
          team_name?: string;
        }>(
          `/bookings/lookup-customer?phone=${encodeURIComponent(fullPhone)}`,
          {},
          session.access_token
        );
        if (res.found) {
          if (res.customer_name) setCustomerName(res.customer_name);
          if (res.team_name) setTeamName(res.team_name);
          setLookupHint("Returning customer found — details auto-filled!");
        } else {
          setLookupHint(null);
        }
      } catch {
        setLookupHint(null);
      }
    },
    [session, isEdit, countryCode]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setFieldErrors({});

    const cleanedPhone = customerPhone.trim();
    const fullPhone = cleanedPhone
      ? cleanedPhone.startsWith("+")
        ? cleanedPhone
        : `${countryCode}${cleanedPhone.replace(/\s+/g, "")}`
      : "";

    const tzOffset = new Date().getTimezoneOffset();
    const hrs = diffHours(startTime, endTime, endsNextDay);
    if (hrs <= 0) {
      setFieldErrors({
        end_time: "End time must be after start time (check 'Ends next day' for past-midnight)",
      });
      return;
    }

    if (isEdit && id) {
      const { data, fieldErrors: nextErrors } = validateForm(updateBookingSchema, {
        date,
        start_time: startTime,
        end_time: endTime,
        tz_offset_minutes: tzOffset,
        ends_next_day: endsNextDay,
        customer_name: customerName,
        customer_phone: fullPhone,
        team_name: teamName || null,
        notes: notes || null,
        amount,
        negotiation_note: negotiationNote || null,
        payment_method: paymentMethod || null,
        payment_ref: paymentRef || null,
      });
      if (!data) {
        setFieldErrors(nextErrors);
        return;
      }
      try {
        await apiRequest(
          `/bookings/${id}`,
          { method: "PUT", body: JSON.stringify(data) },
          session.access_token
        );
        navigate("/booking");
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed to update booking");
      }
      return;
    }

    const { data, fieldErrors: nextErrors } = validateForm(customBookingSchema, {
      ground_id: selectedGroundId,
      date,
      start_time: startTime,
      end_time: endTime,
      tz_offset_minutes: tzOffset,
      ends_next_day: endsNextDay,
      idempotency_key: `web-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      customer_name: customerName,
      customer_phone: fullPhone,
      team_name: teamName || null,
      notes: notes || null,
      amount,
      negotiation_note: negotiationNote || null,
    });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }

    try {
      await apiRequest(
        "/bookings/custom",
        {
          method: "POST",
          headers: { "Idempotency-Key": data.idempotency_key },
          body: JSON.stringify(data),
        },
        session.access_token
      );
      navigate("/booking");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create booking");
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>{isEdit ? "Edit Booking" : "New Booking"}</h3>
        <button type="button" className="pad-btn primary" onClick={onRequireAuth}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <section className="card">
      <div className="row-between" style={{ marginBottom: 14 }}>
        <h3 style={{ margin: 0 }}>{isEdit ? "Edit Booking" : "New Ground Booking"}</h3>
        <button type="button" className="pad-btn" onClick={() => navigate("/booking")}>
          ← Back to Bookings
        </button>
      </div>

      {err && <div className="alert error">{err}</div>}

      <form noValidate onSubmit={handleSubmit} className="form-grid">
        <div className="grid-2">
          <div className="field">
            <span>Ground *</span>
            <SearchableSelect
              disabled={isEdit}
              className={fieldErrors.ground_id ? "input-error" : ""}
              value={selectedGroundId}
              onChange={setSelectedGroundId}
              placeholder="Select Ground"
              searchPlaceholder="Search grounds..."
              options={grounds.map((g) => ({
                value: g.id,
                label: g.name,
                sublabel: g.surface,
              }))}
            />
            {fieldErrors.ground_id && <span className="field-error">{fieldErrors.ground_id}</span>}
          </div>

          <label className="field">
            <span>Date *</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        {/* Already Booked / Held Slots for Selected Date (includes overnight spillover) */}
        <div className="kpi">
          <div className="row-between" style={{ marginBottom: 8 }}>
            <span className="kpi-label">Booked Slots on {date}</span>
            <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
              {loadingSlots ? "Checking..." : `${bookedSlots.length} booked`}
            </span>
          </div>
          {bookedSlots.length === 0 ? (
            <div style={{ fontSize: "0.84rem", color: "var(--accent)", fontWeight: 600 }}>
              No bookings yet for this date — all timings are currently open.
            </div>
          ) : (
            <div className="slot-grid">
              {bookedSlots.map((s) => {
                const isHeld =
                  s.active_booking_status === "HELD" || s.active_booking_status === "PENDING";
                return (
                  <div key={s.id} className={`slot-tile ${isHeld ? "held" : "booked"}`}>
                    <div className="slot-tile-time">{fmtCompactTime(s.start_time, s.end_time)}</div>
                    <span className={`slot-badge ${isHeld ? "held" : "booked"}`}>
                      {isHeld ? "HELD" : "BOOKED"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Direct Custom Start / End Time Entry */}
        <div className="grid-2">
          <label className="field">
            <span>Start Time *</span>
            <input
              type="time"
              className={fieldErrors.start_time ? "input-error" : ""}
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
            {fieldErrors.start_time && (
              <span className="field-error">{fieldErrors.start_time}</span>
            )}
          </label>
          <label className="field">
            <span>End Time *</span>
            <input
              type="time"
              className={fieldErrors.end_time ? "input-error" : ""}
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
            {fieldErrors.end_time && (
              <span className="field-error">{fieldErrors.end_time}</span>
            )}
          </label>
        </div>

        <div className="row-between">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: "0.78rem", color: "var(--muted)", marginRight: 4 }}>
              Quick Duration:
            </span>
            {[
              { mins: 60, label: "1 hr" },
              { mins: 90, label: "1.5 hr" },
              { mins: 120, label: "2 hr" },
              { mins: 180, label: "3 hr" },
            ].map((d) => (
              <button
                key={d.mins}
                type="button"
                className="ball-edit-btn"
                onClick={() => applyDuration(d.mins)}
              >
                {d.label}
              </button>
            ))}
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={endsNextDay}
              onChange={(e) => setEndsNextDay(e.target.checked)}
            />
            Ends next day (past midnight)
          </label>
        </div>

        {/* Delay Notice */}
        <div className="alert warn" style={{ marginBottom: 0 }}>
          ⏱ <strong>Note:</strong> There may be a <strong>15–30 minute delay</strong> in
          timing if the previous match does not finish on time.
        </div>

        <div className="grid-2">
          <div className="field">
            <span>Phone Number (WhatsApp Reminder) *</span>
            <div style={{ display: "flex", gap: 8 }}>
              <select
                value={countryCode}
                disabled
                aria-label="Country code"
                style={{ width: 150, flexShrink: 0, opacity: 0.78, cursor: "not-allowed" }}
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="tel"
                inputMode="numeric"
                className={fieldErrors.customer_phone ? "input-error" : ""}
                placeholder="9876543210"
                value={customerPhone}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomerPhone(val);
                  if (val.replace(/\D/g, "").length >= 10) {
                    void lookupCustomer(val);
                  } else {
                    setLookupHint(null);
                  }
                }}
                onBlur={() => void lookupCustomer(customerPhone)}
                style={{ flex: 1 }}
              />
            </div>
            {lookupHint && (
              <span style={{ fontSize: "0.76rem", color: "var(--accent)", fontWeight: 600 }}>
                ✓ {lookupHint}
              </span>
            )}
            {fieldErrors.customer_phone && (
              <span className="field-error">{fieldErrors.customer_phone}</span>
            )}
          </div>
          <label className="field">
            <span>Customer Name *</span>
            <input
              className={fieldErrors.customer_name ? "input-error" : ""}
              placeholder="Enter customer name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            {fieldErrors.customer_name && (
              <span className="field-error">{fieldErrors.customer_name}</span>
            )}
          </label>
        </div>

        <div className="grid-2">
          <label className="field">
            <span>Price / Final Amount (INR) *</span>
            <input
              type="text"
              inputMode="decimal"
              className={fieldErrors.amount ? "input-error" : ""}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Enter total price"
            />
            {fieldErrors.amount && <span className="field-error">{fieldErrors.amount}</span>}
          </label>
          <label className="field">
            <span>Team Name (optional)</span>
            <input
              placeholder="e.g. Royal Strikers"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
            />
          </label>
        </div>

        <div className="grid-2">
          <label className="field">
            <span>Booking Notes (optional)</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {isAdmin && (
            <label className="field">
              <span>Negotiation Note (optional)</span>
              <input
                value={negotiationNote}
                onChange={(e) => setNegotiationNote(e.target.value)}
                placeholder="e.g. Discount for 4-hour block"
              />
            </label>
          )}
        </div>

        {isEdit && isAdmin && (
          <div className="grid-2">
            <label className="field">
              <span>Payment Method</span>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="">Not set</option>
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </label>
            <label className="field">
              <span>Payment Reference</span>
              <input value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
            </label>
          </div>
        )}

        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" className="pad-btn primary">
            {isEdit ? "Save Changes" : "Create Booking"}
          </button>
          <button type="button" className="pad-btn" onClick={() => navigate("/booking")}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
