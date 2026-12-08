import type { WorkerError } from "./types.js";

const RULES: [RegExp, WorkerError["kind"]][] = [
  [/not supported when using codex|model .*not (found|supported)|unknown model|invalid model/i, "bad_model"],
  [/hit your usage limit|usage limit|quota|resource[_ ]exhausted/i, "quota"],
  [/\b429\b|rate.?limit|too many requests|exceeded retry limit/i, "rate_limit"],
  [/\b401\b|unauthori[sz]ed|missing bearer|not logged in|login required|authenticat/i, "auth"],
];

export function classifyError(message: string): WorkerError {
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
