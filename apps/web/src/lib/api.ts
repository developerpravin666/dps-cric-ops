export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";
export const DEFAULT_TENANT_SLUG =
  import.meta.env.VITE_DEFAULT_TENANT_SLUG || "demo-club";

export interface AuthSession {
  access_token: string;
  tenant_id: string;
  user_id: string;
  role: string;
  full_name: string;
  tenant_slug: string;
}

export function formatOvers(legalBalls: number, ballsPerOver = 6): string {
  const safeBalls = Math.max(0, legalBalls);
  const overs = Math.floor(safeBalls / ballsPerOver);
  const rem = safeBalls % ballsPerOver;
  return `${overs}.${rem}`;
}

export function computeCRR(runs: number, legalBalls: number, ballsPerOver = 6): string {
  if (legalBalls <= 0) return "0.00";
  return (runs / (legalBalls / ballsPerOver)).toFixed(2);
}

export function computeRRR(
  target: number | null,
  runs: number,
  legalBalls: number,
  oversLimit: number,
  ballsPerOver = 6
): string | null {
  if (target === null) return null;
  const remainingRuns = Math.max(0, target - runs);
  const remainingBalls = Math.max(0, oversLimit * ballsPerOver - legalBalls);
  if (remainingRuns === 0) return "0.00";
  if (remainingBalls === 0) return "—";
  return (remainingRuns / (remainingBalls / ballsPerOver)).toFixed(2);
}

export function formatNRR(nrr: number): string {
  return nrr >= 0 ? `+${nrr.toFixed(3)}` : nrr.toFixed(3);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });
  const text = await resp.text();
  const data = text ? JSON.parse(text) : null;
  if (!resp.ok) {
    const errMsg =
      data?.detail?.error?.message ||
      data?.error?.message ||
      data?.detail ||
      `Request failed (${resp.status})`;
    throw new Error(typeof errMsg === "string" ? errMsg : JSON.stringify(errMsg));
  }
  return data as T;
}

export function subscribeMatchStream(
  matchId: string,
  onSnapshot: (data: unknown) => void
): () => void {
  const url = `${API_BASE_URL}/scoring/matches/${matchId}/stream`;
  const source = new EventSource(url);
  source.addEventListener("snapshot", (event) => {
    try {
      onSnapshot(JSON.parse((event as MessageEvent).data));
    } catch {
      // ignore malformed stream frame
    }
  });
  return () => source.close();
}

export function loadStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem("cricops_session");
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthSession | null): void {
  try {
    if (session) localStorage.setItem("cricops_session", JSON.stringify(session));
    else localStorage.removeItem("cricops_session");
  } catch {
    // ignore storage errors
  }
}
