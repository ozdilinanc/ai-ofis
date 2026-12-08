import type { WorkerError } from "./types.js";

const RULES: [RegExp, WorkerError["kind"]][] = [
  [/not supported when using codex|model .*not (found|supported)|unknown model|invalid model/i, "bad_model"],
  [/hit your usage limit|usage limit|quota|resource[_ ]exhausted/i, "quota"],
  [/\b429\b|rate.?limit|too many requests|exceeded retry limit/i, "rate_limit"],
  [/\b401\b|unauthori[sz]ed|missing bearer|not logged in|login required|authenticat|sign in|no longer supported/i, "auth"],
];

const NOISE = /^(warning:|yolo mode|ripgrep is not available|loaded cached|data collection)/i;
const ERRORISH = /error|failed|not supported|no longer|denied|unauthori|limit|quota|hata/i;

/** Drops CLI chatter (warnings, banners) and moves the first error-looking line to the front. */
function meaningful(message: string): string {
  const lines = message.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const kept = lines.filter(l => !NOISE.test(l));
  const rest = kept.length ? kept : lines;
  const i = rest.findIndex(l => ERRORISH.test(l));
  return (i > 0 ? [rest[i], ...rest.slice(0, i), ...rest.slice(i + 1)] : rest).join("\n");
}

export function classifyError(raw: string): WorkerError {
  const message = meaningful(raw) || raw;
  const kind = RULES.find(([re]) => re.test(message))?.[1] ?? "other";
  const err: WorkerError = { kind, message: message.trim().slice(0, 500) };
  const mins = /in (\d+)\s*(minutes?|mins?|dk)/i.exec(message);
  const secs = /(?:in|after) (\d+)\s*(seconds?|secs?|s)\b/i.exec(message);
  const hours = /in (\d+)\s*(hours?|hrs?)/i.exec(message);
  if (mins) err.retryAfterSec = Number(mins[1]) * 60;
  else if (hours) err.retryAfterSec = Number(hours[1]) * 3600;
  else if (secs) err.retryAfterSec = Number(secs[1]);
  return err;
}
