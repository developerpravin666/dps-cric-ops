import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { holdBookingSchema, updateBookingSchema, validateForm } from "../lib/schemas";
import { SearchableSelect } from "./SearchableSelect";
import type { BookingItem } from "./BookingListPage";

interface GroundItem {
  id: string;
  name: string;
  surface: string;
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
  const t1 = s.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const t2 = e.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${t1}–${t2}`;
}

function slotBadgeInfo(slot: SlotItem, isSelected: boolean): { text: string; cls: string } {
  if (isSelected) return { text: "SELECTED", cls: "selected" };
  if (slot.is_available) return { text: "AVAILABLE", cls: "available" };
  if (slot.active_booking_status === "HELD" || slot.active_booking_status === "PENDING") {
    return { text: "HELD", cls: "held" };
  }
  return { text: "BOOKED", cls: "booked" };
}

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
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState("");
  // Blank & mandatory by default
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [teamName, setTeamName] = useState("");
  const [notes, setNotes] = useState("");
  const [amount, setAmount] = useState("");
  const [originalAmount, setOriginalAmount] = useState<number | null>(null);
  const [negotiationNote, setNegotiationNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const loadGrounds = useCallback(async () => {
    try {
      const list = await apiRequest<GroundItem[]>(`/bookings/public/${tenantSlug}/grounds`);
      setGrounds(list);
      if (!isEdit && list.length > 0 && !selectedGroundId) {
        setSelectedGroundId(list[0].id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load grounds");
    }
  }, [tenantSlug, isEdit, selectedGroundId]);

  const loadSlots = useCallback(async () => {
    if (isEdit || !selectedGroundId || !date) return;
    setLoadingSlots(true);
    try {
      const list = await apiRequest<SlotItem[]>(
        `/bookings/public/${tenantSlug}/grounds/${selectedGroundId}/slots?date=${date}`
      );
      setSlots(list);
      setSelectedSlotId("");
      setAmount("");
      setOriginalAmount(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load slots");
    } finally {
      setLoadingSlots(false);
    }
  }, [isEdit, tenantSlug, selectedGroundId, date]);

  useEffect(() => {
    void loadGrounds();
  }, [loadGrounds]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  useEffect(() => {
    if (!isEdit || !id || !session) return;
    apiRequest<BookingItem>(`/bookings/${id}`, {}, session.access_token)
      .then((b) => {
        setCustomerName(b.customer_name || "");
        setCustomerPhone(b.customer_phone || "");
        setTeamName(b.team_name || "");
        setNotes(b.notes || "");
        setAmount(String(b.amount));
        setOriginalAmount(b.original_amount ?? b.amount);
        setNegotiationNote(b.negotiation_note || "");
        setPaymentMethod(b.payment_method || "");
        setPaymentRef(b.payment_ref || "");
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load booking"));
  }, [isEdit, id, session]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setFieldErrors({});

    if (isEdit && id) {
      const { data, fieldErrors: nextErrors } = validateForm(updateBookingSchema, {
        customer_name: customerName,
        customer_phone: customerPhone,
        team_name: teamName || null,
        notes: notes || null,
        amount,
        negotiation_note: isAdmin ? negotiationNote || null : null,
        payment_method: paymentMethod || null,
        payment_ref: paymentRef || null,
      });
      if (!data) {
        setFieldErrors(nextErrors);
        return;
      }
      try {
        await apiRequest(`/bookings/${id}`, { method: "PUT", body: JSON.stringify(data) }, session.access_token);
        navigate("/booking");
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed to update booking");
      }
      return;
    }

    const idemKey = `hold-${selectedSlotId}-${Date.now()}`;
    const { data, fieldErrors: nextErrors } = validateForm(holdBookingSchema, {
      ground_id: selectedGroundId,
      slot_id: selectedSlotId,
      idempotency_key: idemKey,
      customer_name: customerName,
      customer_phone: customerPhone,
      team_name: teamName || null,
      notes: notes || null,
      amount,
      negotiation_note: isAdmin ? negotiationNote || null : null,
    });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }

    try {
      await apiRequest(
        "/bookings/hold",
        {
          method: "POST",
          headers: { "Idempotency-Key": idemKey },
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
        {!isEdit && (
          <>
            <div className="grid-2">
              <div className="field">
                <span>Ground *</span>
                <SearchableSelect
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

            <div>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <span className="field">Select Slot *</span>
                <div className="slot-legend">
                  <span className="slot-badge available">AVAILABLE</span>
                  <span className="slot-badge held">HELD</span>
                  <span className="slot-badge booked">BOOKED</span>
                </div>
              </div>
              {fieldErrors.slot_id && (
                <div className="field-error" style={{ marginBottom: 8 }}>
                  {fieldErrors.slot_id}
                </div>
              )}

              {loadingSlots ? (
                <p style={{ color: "var(--muted)", marginTop: 0 }}>Loading slots...</p>
              ) : (
                <div className="slot-grid">
                  {slots.map((s) => {
                    const isSelected = selectedSlotId === s.id;
                    const badge = slotBadgeInfo(s, isSelected);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        disabled={!s.is_available}
                        className={`slot-tile ${badge.cls}`}
                        onClick={() => {
                          setSelectedSlotId(s.id);
                          setOriginalAmount(s.price);
                          setAmount(String(s.price));
                        }}
                      >
                        <div className="slot-tile-time">{fmtCompactTime(s.start_time, s.end_time)}</div>
                        <div className="slot-tile-price">₹{s.price}</div>
                        <span className={`slot-badge ${badge.cls}`}>{badge.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        <div className="grid-2">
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
          <label className="field">
            <span>Phone Number (WhatsApp Reminder) *</span>
            <input
              className={fieldErrors.customer_phone ? "input-error" : ""}
              placeholder="e.g. +919876543210"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
            {fieldErrors.customer_phone && (
              <span className="field-error">{fieldErrors.customer_phone}</span>
            )}
          </label>
        </div>

        <div className="grid-2">
          <label className="field">
            <span>
              Price / Final Amount (INR) *
              {originalAmount !== null ? ` • Base: ₹${originalAmount}` : ""}
            </span>
            <input
              type="text"
              inputMode="decimal"
              className={fieldErrors.amount ? "input-error" : ""}
              value={amount}
              readOnly={!isAdmin && !isEdit}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Select a slot or enter price"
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
