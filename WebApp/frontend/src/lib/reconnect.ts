/** Exponential backoff with jitter: 0.5 s, 1 s, 2 s, 4 s, 8 s, capped at 10 s (+0-20 %). */
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 10_000;

export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempt));
  return Math.round(exp * (1 + 0.2 * random()));
}

/** The backend sends a feed heartbeat every second; silence longer than this means a dead link. */
export const SILENCE_TIMEOUT_MS = 5_000;
