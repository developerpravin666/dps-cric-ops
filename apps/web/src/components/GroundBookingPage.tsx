import { useState } from "react";

interface SlotItem {
  id: string;
  window: string;
  price: number;
  status: "AVAILABLE" | "HELD" | "CONFIRMED";
}

const INITIAL_SLOTS: SlotItem[] = [
  { id: "s1", window: "06:00 AM – 08:00 AM", price: 3200, status: "CONFIRMED" },
  { id: "s2", window: "08:00 AM – 10:00 AM", price: 3600, status: "AVAILABLE" },
  { id: "s3", window: "04:00 PM – 06:00 PM", price: 3600, status: "AVAILABLE" },
  { id: "s4", window: "06:00 PM – 08:00 PM", price: 4200, status: "AVAILABLE" },
  { id: "s5", window: "08:00 PM – 10:00 PM", price: 4500, status: "AVAILABLE" },
];

export function GroundBookingPage() {
  const [slots, setSlots] = useState<SlotItem[]>(INITIAL_SLOTS);
  const [message, setMessage] = useState<string>("Select an available slot to place an atomic 10-minute hold.");

  const toggleHold = (id: string) => {
    setSlots((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        if (s.status === "AVAILABLE") {
          setMessage(`Slot ${s.window} held (TTL 10 min) with Idempotency-Key ready.`);
          return { ...s, status: "HELD" };
        }
        if (s.status === "HELD") {
          setMessage(`Booking confirmed for ${s.window}! WhatsApp & FCM reminders queued (24h & 2h).`);
          return { ...s, status: "CONFIRMED" };
        }
        return s;
      })
    );
  };

  return (
    <section>
      <div className="card">
        <h2>DPS Turf Arena A — Booking Calendar</h2>
        <p style={{ color: "var(--muted)", marginTop: 4 }}>{message}</p>
        <div className="grid-2" style={{ marginTop: 14 }}>
          {slots.map((slot) => (
            <button
              key={slot.id}
              type="button"
              disabled={slot.status === "CONFIRMED"}
              className={`slot-btn ${slot.status === "CONFIRMED" ? "booked" : slot.status === "HELD" ? "held" : ""}`}
              onClick={() => toggleHold(slot.id)}
            >
              <div style={{ fontWeight: 700 }}>{slot.window}</div>
              <div style={{ color: "var(--muted)", fontSize: "0.85rem", marginTop: 4 }}>
                INR {slot.price} • {slot.status}
                {slot.status === "HELD" ? " (click again to confirm)" : ""}
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
