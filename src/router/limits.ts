import { updateState, type OfisState } from "../core/state.js";
import type { WorkerError } from "../workers/types.js";

const BACKOFF_MIN = [5, 15, 45, 120];
const DAY_MS = 24 * 3600_000;

export function isCooling(s: OfisState, key: string, now = new Date()): boolean {
  const until = s.cooldownUntil[key];
  return !!until && new Date(until).getTime() > now.getTime();
}

export function minutesLeft(s: OfisState, key: string, now = new Date()): number {
  const until = s.cooldownUntil[key];
  return until ? Math.max(0, Math.ceil((new Date(until).getTime() - now.getTime()) / 60000)) : 0;
}

/** Puts a worker/model key to rest after an error. Returns the rest end, or null if no rest applies. */
export function applyError(key: string, err: WorkerError, now = new Date()): Date | null {
  // Login and install problems are not rests: detection reports them, and a fresh login works at once.
  if (err.kind === "other" || err.kind === "timeout" || err.kind === "bad_model" || err.kind === "auth" || err.kind === "not_installed") return null;
  let until: Date | null = null;
  updateState(s => {
    let ms: number;
    if (err.retryAfterSec) ms = err.retryAfterSec * 1000;
    else {
      const c = s.cooldownCount[key];
      const n = c && now.getTime() - new Date(c.since).getTime() < DAY_MS ? c.n : 0;
      ms = BACKOFF_MIN[Math.min(n, BACKOFF_MIN.length - 1)] * 60000;
      s.cooldownCount[key] = { n: n + 1, since: n === 0 ? now.toISOString() : c!.since };
    }
    until = new Date(now.getTime() + ms);
    s.cooldownUntil[key] = until.toISOString();
  });
  return until;
}
