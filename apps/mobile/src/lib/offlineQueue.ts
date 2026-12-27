import type { QueuedBallEvent } from "../types";

export function makeClientEventId(): string {
  const rand = Math.random().toString(16).slice(2, 10);
  return `mob-${Date.now()}-${rand}`;
}

/**
 * Offline-first FIFO ball queue with idempotency keys (`client_event_id`).
 * In production, back `_items` with AsyncStorage / SQLite for crash persistence.
 */
export class OfflineBallQueue {
  private _items: QueuedBallEvent[] = [];

  enqueue(event: Omit<QueuedBallEvent, "client_event_id" | "status" | "created_at">): QueuedBallEvent {
    const queued: QueuedBallEvent = {
      ...event,
      client_event_id: makeClientEventId(),
      status: "PENDING",
      created_at: new Date().toISOString(),
    };
    this._items.push(queued);
    return queued;
  }

  popLastPending(): QueuedBallEvent | undefined {
    for (let i = this._items.length - 1; i >= 0; i--) {
      if (this._items[i].status === "PENDING") {
        const [removed] = this._items.splice(i, 1);
        return removed;
      }
    }
    return undefined;
  }

  getPendingCount(): number {
    return this._items.filter((i) => i.status === "PENDING").length;
  }

  async flush(
    apiBaseUrl: string,
    matchId: string,
    authToken: string
  ): Promise<{ synced: number; failed: number }> {
    let synced = 0;
    let failed = 0;

    for (const item of this._items) {
      if (item.status !== "PENDING") continue;
      try {
        const resp = await fetch(`${apiBaseUrl}/scoring/matches/${matchId}/events`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            client_event_id: item.client_event_id,
            event_type: item.event_type,
            innings_number: item.innings_number,
            striker_id: item.striker_id,
            non_striker_id: item.non_striker_id,
            bowler_id: item.bowler_id,
            runs_off_bat: item.runs_off_bat,
            extra_type: item.extra_type,
            extra_runs: item.extra_runs,
            is_wicket: item.is_wicket,
            dismissal_type: item.dismissal_type ?? null,
            dismissed_batter_id: item.dismissed_batter_id ?? null,
          }),
        });
        if (resp.ok) {
          item.status = "SYNCED";
          synced += 1;
        } else if (resp.status >= 400 && resp.status < 500) {
          item.status = "FAILED";
          failed += 1;
        }
      } catch {
        // Offline: keep PENDING for next retry
        break;
      }
    }

    return { synced, failed };
  }
}
