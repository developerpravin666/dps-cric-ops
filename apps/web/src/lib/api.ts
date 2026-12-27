export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";

export function formatOvers(legalBalls: number, ballsPerOver = 6): string {
  const safeBalls = Math.max(0, legalBalls);
  const overs = Math.floor(safeBalls / ballsPerOver);
  const rem = safeBalls % ballsPerOver;
  return `${overs}.${rem}`;
}

export function computeCRR(runs: number, legalBalls: number, ballsPerOver = 6): string {
  if (legalBalls <= 0) return "0.00";
  const overs = legalBalls / ballsPerOver;
  return (runs / overs).toFixed(2);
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
