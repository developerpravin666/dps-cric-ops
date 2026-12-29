import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import {
  confirmBookingSchema,
  paymentReceivedSchema,
  refundBookingSchema,
  validateForm,
} from "../lib/schemas";
import { ConfirmDialog } from "./ConfirmDialog";
import { SearchableSelect } from "./SearchableSelect";

interface GroundItem {
  id: string;
  name: string;
}

export interface BookingItem {
  id: string;
  ground_id: string;
  ground_name?: string | null;
  slot_id: string;
  slot_start_time?: string | null;
  slot_end_time?: string | null;
  status: string;
  amount: number;
  original_amount?: number | null;
  discount_amount: number;
  currency: string;
  booking_code?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  team_name?: string | null;
  notes?: string | null;
  negotiation_note?: string | null;
  payment_ref?: string | null;
  payment_method?: string | null;
  refund_status?: string | null;
  refund_amount?: number | null;
  refund_ref?: string | null;
}

const STATUS_OPTIONS = [
  "ALL",
  "HELD",
  "PENDING",
  "CONFIRMED",
  "PAYMENT_RECEIVED",
  "CANCELLED",
  "REFUNDED",
  "EXPIRED",
];

function fmtSlot(start?: string | null, end?: string | null): string {
  if (!start || !end) return "—";
  const s = new Date(start);
  const e = new Date(end);
  const d = s.toLocaleDateString([], { month: "short", day: "numeric" });
  const t1 = s.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  const t2 = e.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  return `${d} • ${t1}–${t2}`;
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function BookingListPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const isAdmin = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)
  );
  const todayStr = new Date().toISOString().slice(0, 10);

  const [grounds, setGrounds] = useState<GroundItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [dateFilter, setDateFilter] = useState<string>(todayStr);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [groundFilter, setGroundFilter] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Confirm modal (editable negotiated amount)
  const [confirmTarget, setConfirmTarget] = useState<BookingItem | null>(null);
  const [confirmAmount, setConfirmAmount] = useState("");
  const [confirmNote, setConfirmNote] = useState("");
  const [confirmErrors, setConfirmErrors] = useState<Record<string, string>>({});

  // Payment received modal
  const [payTarget, setPayTarget] = useState<BookingItem | null>(null);
  const [payMethod, setPayMethod] = useState("UPI");
  const [payRef, setPayRef] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payErrors, setPayErrors] = useState<Record<string, string>>({});

  // Refund modal
  const [refundTarget, setRefundTarget] = useState<BookingItem | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundRef, setRefundRef] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [refundErrors, setRefundErrors] = useState<Record<string, string>>({});

  // Cancel confirmation dialog
  const [cancelTarget, setCancelTarget] = useState<BookingItem | null>(null);

  const loadGrounds = useCallback(async () => {
    try {
      const list = await apiRequest<GroundItem[]>(`/bookings/public/${tenantSlug}/grounds`);
      setGrounds(list);
    } catch {
      // ignore if platform superadmin without tenant
    }
  }, [tenantSlug]);

  const loadBookings = useCallback(async () => {
    if (!session) return;
    try {
      const params = new URLSearchParams();
      if (dateFilter) params.set("date", dateFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (groundFilter !== "ALL") params.set("ground_id", groundFilter);
      if (search.trim()) params.set("search", search.trim());
      const query = params.toString() ? `?${params.toString()}` : "";
      const list = await apiRequest<BookingItem[]>(`/bookings${query}`, {}, session.access_token);
      setBookings(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load bookings");
    }
  }, [session, dateFilter, statusFilter, groundFilter, search]);

  useEffect(() => {
    void loadGrounds();
  }, [loadGrounds]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const handleConfirmSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !confirmTarget) return;
    setConfirmErrors({});
    setErr(null);

    const { data, fieldErrors } = validateForm(confirmBookingSchema, {
      amount: isAdmin ? confirmAmount : undefined,
      negotiation_note: isAdmin ? confirmNote || null : null,
    });
    if (!data) {
      setConfirmErrors(fieldErrors);
      return;
    }

    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${confirmTarget.id}/confirm`,
        { method: "POST", body: JSON.stringify(data) },
        session.access_token
      );
      setConfirmTarget(null);
      setMsg(`Confirmed booking ${updated.booking_code} for ₹${updated.amount}.`);
      await loadBookings();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Confirmation failed");
    }
  };

  const handlePaySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !payTarget) return;
    setPayErrors({});
    setErr(null);

    const { data, fieldErrors } = validateForm(paymentReceivedSchema, {
      payment_method: payMethod,
      payment_ref: payRef || null,
      amount: payAmount,
    });
    if (!data) {
      setPayErrors(fieldErrors);
      return;
    }

    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${payTarget.id}/payment`,
        { method: "POST", body: JSON.stringify(data) },
        session.access_token
      );
      setPayTarget(null);
      setMsg(`Payment received for ${updated.booking_code} (${updated.payment_method}).`);
      await loadBookings();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to record payment");
    }
  };

  const handleCancel = async (b: BookingItem) => {
    if (!session) return;
    setErr(null);
    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${b.id}/cancel`,
        { method: "POST" },
        session.access_token
      );
      setMsg(`Cancelled ${updated.booking_code} • Refund status: ${updated.refund_status}`);
      await loadBookings();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Cancel failed");
    }
  };

  const handleRefundSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !refundTarget) return;
    setRefundErrors({});
    setErr(null);

    const { data, fieldErrors } = validateForm(refundBookingSchema, {
      refund_amount: refundAmount,
      refund_ref: refundRef || null,
      notes: refundNote || null,
    });
    if (!data) {
      setRefundErrors(fieldErrors);
      return;
    }

    try {
      const updated = await apiRequest<BookingItem>(
        `/bookings/${refundTarget.id}/refund`,
        { method: "POST", body: JSON.stringify(data) },
        session.access_token
      );
      setRefundTarget(null);
      setMsg(`Refunded ₹${updated.refund_amount} for ${updated.booking_code}.`);
      await loadBookings();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Refund failed");
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>Ground Bookings</h3>
        <p style={{ color: "var(--muted)" }}>Sign in to view, filter, and manage bookings.</p>
        <button type="button" className="pad-btn primary" onClick={onRequireAuth}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <section>
      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert success">{msg}</div>}

      {/* Filters + Add New Header */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>
            Bookings ({bookings.length}) • {dateFilter ? dateFilter : "All Dates"}
          </h3>
          <button
            type="button"
            className="pad-btn primary"
            onClick={() => navigate("/booking/new")}
          >
            + New Booking
          </button>
        </div>

        <div className="grid-4">
          <label className="field">
            <span>Date</span>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Status</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>Ground</span>
            <SearchableSelect
              value={groundFilter}
              onChange={setGroundFilter}
              placeholder="All Grounds"
              searchPlaceholder="Search grounds..."
              options={[
                { value: "ALL", label: "All Grounds" },
                ...grounds.map((g) => ({ value: g.id, label: g.name })),
              ]}
            />
          </div>
          <label className="field">
            <span>Search</span>
            <input
              placeholder="Code, customer, phone, team"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>

        <div className="pad-row">
          <button type="button" className="ball-edit-btn" onClick={() => setDateFilter(todayStr)}>
            Today
          </button>
          <button type="button" className="ball-edit-btn" onClick={() => setDateFilter("")}>
            All Dates
          </button>
          <button
            type="button"
            className="ball-edit-btn"
            onClick={() => {
              setDateFilter(todayStr);
              setStatusFilter("ALL");
              setGroundFilter("ALL");
              setSearch("");
            }}
          >
            Reset Filters
          </button>
        </div>
      </div>

      {/* Bookings Grid */}
      <div className="card table-wrap">
        {bookings.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            No bookings found for the selected filter. Click <strong>All Dates</strong> or{" "}
            <strong>+ New Booking</strong>.
          </p>
        ) : (
          <table className="compact-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Ground & Slot</th>
                <th>Customer / Team</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Payment / Refund</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.booking_code || b.id.slice(0, 8)}</strong></td>
                  <td>
                    <div><strong>{b.ground_name || "Ground"}</strong></div>
                    <div className="cell-sub">
                      {fmtSlot(b.slot_start_time, b.slot_end_time)}
                    </div>
                  </td>
                  <td>
                    <div>{b.customer_name || "—"}</div>
                    <div className="cell-sub">
                      {[b.team_name, b.customer_phone].filter(Boolean).join(" • ") || "—"}
                    </div>
                  </td>
                  <td>
                    <div><strong>₹{b.amount}</strong></div>
                    {b.discount_amount > 0 && b.original_amount && (
                      <div className="cell-sub">
                        <span style={{ textDecoration: "line-through" }}>₹{b.original_amount}</span>{" "}
                        (-₹{b.discount_amount})
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="role-pill">{b.status.replace("_", " ")}</span>
                  </td>
                  <td style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                    {b.status === "REFUNDED"
                      ? `Refunded ₹${b.refund_amount ?? 0} (${b.refund_ref || ""})`
                      : b.payment_method
                      ? `${b.payment_method} • ${b.payment_ref || ""}`
                      : b.refund_status || "—"}
                  </td>
                  <td>
                    <div className="action-icons">
                      <button
                        type="button"
                        className="icon-action-btn"
                        title="Edit Booking"
                        aria-label="Edit Booking"
                        onClick={() => navigate(`/booking/${b.id}/edit`)}
                      >
                        ✏️
                      </button>
                      {(b.status === "HELD" || b.status === "PENDING") && (
                        <button
                          type="button"
                          className="icon-action-btn success"
                          title="Confirm Booking"
                          aria-label="Confirm Booking"
                          onClick={() => {
                            setConfirmTarget(b);
                            setConfirmAmount(String(b.amount));
                            setConfirmNote(b.negotiation_note || "");
                            setConfirmErrors({});
                          }}
                        >
                          ✅
                        </button>
                      )}
                      {isAdmin && (b.status === "CONFIRMED" || b.status === "HELD" || b.status === "PENDING") && (
                        <button
                          type="button"
                          className="icon-action-btn"
                          title="Mark Payment Received"
                          aria-label="Mark Payment Received"
                          onClick={() => {
                            setPayTarget(b);
                            setPayAmount(String(b.amount));
                            setPayMethod("UPI");
                            setPayRef("");
                            setPayErrors({});
                          }}
                        >
                          💳
                        </button>
                      )}
                      {["HELD", "PENDING", "CONFIRMED", "PAYMENT_RECEIVED"].includes(b.status) && (
                        <button
                          type="button"
                          className="icon-action-btn danger"
                          title="Cancel Booking"
                          aria-label="Cancel Booking"
                          onClick={() => setCancelTarget(b)}
                        >
                          ❌
                        </button>
                      )}
                      {isAdmin && ["CANCELLED", "PAYMENT_RECEIVED", "CONFIRMED"].includes(b.status) && (
                        <button
                          type="button"
                          className="icon-action-btn warn"
                          title="Process Refund"
                          aria-label="Process Refund"
                          onClick={() => {
                            setRefundTarget(b);
                            setRefundAmount(String(b.amount));
                            setRefundRef("");
                            setRefundNote("");
                            setRefundErrors({});
                          }}
                        >
                          ↩️
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Confirm Modal (Editable Negotiated Amount) */}
      {confirmTarget && (
        <div className="modal-backdrop" onClick={() => setConfirmTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Confirm Booking {confirmTarget.booking_code}</h3>
            <form noValidate onSubmit={handleConfirmSubmit} className="form-grid">
              {isAdmin && (
                <>
                  <label className="field">
                    <span>
                      Negotiated Final Amount (Base: ₹
                      {confirmTarget.original_amount ?? confirmTarget.amount})
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      className={confirmErrors.amount ? "input-error" : ""}
                      value={confirmAmount}
                      onChange={(e) => setConfirmAmount(e.target.value)}
                    />
                    {confirmErrors.amount && (
                      <span className="field-error">{confirmErrors.amount}</span>
                    )}
                  </label>
                  <label className="field">
                    <span>Negotiation Note (optional)</span>
                    <input
                      value={confirmNote}
                      onChange={(e) => setConfirmNote(e.target.value)}
                      placeholder="e.g. Early morning discount / extra hour"
                    />
                  </label>
                </>
              )}
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setConfirmTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="pad-btn primary">
                  Confirm Booking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Received Modal */}
      {payTarget && (
        <div className="modal-backdrop" onClick={() => setPayTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Record Payment — {payTarget.booking_code}</h3>
            <form noValidate onSubmit={handlePaySubmit} className="form-grid">
              <label className="field">
                <span>Payment Method</span>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </label>
              <label className="field">
                <span>Final Amount Received (INR)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className={payErrors.amount ? "input-error" : ""}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                />
                {payErrors.amount && <span className="field-error">{payErrors.amount}</span>}
              </label>
              <label className="field">
                <span>Payment Reference / Transaction ID</span>
                <input
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Optional (auto-generated if blank)"
                />
              </label>
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setPayTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="pad-btn primary">
                  Mark Payment Received
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Refund Modal */}
      {refundTarget && (
        <div className="modal-backdrop" onClick={() => setRefundTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Process Refund — {refundTarget.booking_code}</h3>
            <form noValidate onSubmit={handleRefundSubmit} className="form-grid">
              <label className="field">
                <span>Refund Amount (INR)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className={refundErrors.refund_amount ? "input-error" : ""}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                />
                {refundErrors.refund_amount && (
                  <span className="field-error">{refundErrors.refund_amount}</span>
                )}
              </label>
              <label className="field">
                <span>Refund Reference ID</span>
                <input
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  placeholder="Optional (auto-generated if blank)"
                />
              </label>
              <label className="field">
                <span>Notes</span>
                <input value={refundNote} onChange={(e) => setRefundNote(e.target.value)} />
              </label>
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setRefundTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="pad-btn danger">
                  Confirm Refund
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Booking?"
        message={`Are you sure you want to cancel booking ${cancelTarget?.booking_code || ""} for ${cancelTarget?.customer_name || "this customer"}?`}
        confirmLabel="Cancel Booking"
        onConfirm={() => {
          const target = cancelTarget;
          setCancelTarget(null);
          if (target) void handleCancel(target);
        }}
        onCancel={() => setCancelTarget(null)}
      />
    </section>
  );
}
