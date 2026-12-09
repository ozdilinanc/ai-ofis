import { appendFileSync, closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { ofisHome } from "./paths.js";

export type AgentId = string;
export type EventKind =
  | "session_start" | "user_prompt" | "tool_use" | "skill_use" | "subagent_start" | "subagent_stop"
  | "task_assigned" | "task_question" | "task_answered" | "task_done" | "task_failed" | "task_scored"
  | "worker_status" | "worker_cooldown" | "meeting_start" | "meeting_turn" | "meeting_end"
  | "checkpoint_restored" | "needs_user";

export interface OfisEvent {
  id: string; ts: string; session: string; project: string; kind: EventKind;
  /** Full folder path (see projectRef): tells same-named projects apart. Missing on old events. */
  projectPath?: string;
  from?: AgentId; to?: AgentId; taskId?: string; text?: string; files?: string[];
  durationMs?: number; score?: number; meta?: Record<string, unknown>;
}

export const eventsFile = () => join(ofisHome(), "events.jsonl");

function parseLines(text: string): OfisEvent[] {
  const out: OfisEvent[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e.id === "string" && typeof e.kind === "string") out.push(e);
    } catch { /* malformed line: skip */ }
  }
  return out;
}

export function appendEvent(e: Omit<OfisEvent, "id" | "ts">): OfisEvent {
  const full = { id: randomUUID(), ts: new Date().toISOString(), ...e } as OfisEvent;
  // One appendFileSync call per event (O_APPEND) keeps concurrent writers from interleaving lines.
  appendFileSync(eventsFile(), JSON.stringify(full) + "\n", "utf8");
  return full;
}

export function readEvents(opts: { sinceId?: string; limit?: number } = {}): OfisEvent[] {
  const f = eventsFile();
  if (!existsSync(f)) return [];
  let all = parseLines(readFileSync(f, "utf8"));
  if (opts.sinceId) {
    const i = all.findIndex(e => e.id === opts.sinceId);
    if (i >= 0) all = all.slice(i + 1);
  }
  if (opts.limit !== undefined) all = all.slice(-opts.limit);
  return all;
}

/** Tails the log by polling its size (fs.watch is unreliable on Windows). */
export function watchEvents(onEvent: (e: OfisEvent) => void, intervalMs = 250): () => void {
  const f = eventsFile();
  let pos = existsSync(f) ? statSync(f).size : 0;
  let carry = Buffer.alloc(0);
  const timer = setInterval(() => {
    if (!existsSync(f)) return;
    const size = statSync(f).size;
    if (size < pos) pos = 0; // truncated
    if (size === pos) return;
    const fd = openSync(f, "r");
    try {
      const buf = Buffer.alloc(size - pos);
      readSync(fd, buf, 0, buf.length, pos);
      pos = size;
      // Keep the partial tail as bytes so a split multi-byte character is never decoded early.
      const data = Buffer.concat([carry, buf]);
      const cut = data.lastIndexOf(0x0a);
      carry = cut < 0 ? data : Buffer.from(data.subarray(cut + 1));
      if (cut >= 0) for (const e of parseLines(data.subarray(0, cut).toString("utf8"))) onEvent(e);
    } finally { closeSync(fd); }
  }, intervalMs);
  return () => clearInterval(timer);
}
