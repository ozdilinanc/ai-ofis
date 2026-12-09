import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ofisHome } from "./paths.js";

export type TaskType = "image" | "code" | "review" | "long_read" | "research" | "writing" | "other";
export interface ModelStats { runs: number; scored: number; scoreSum: number; failures: number; totalMs: number }
export interface TaskRecord {
  key: string; type: TaskType; sessionId?: string; cwd: string; parent?: string; title?: string;
  /** When the worker started and returned (ISO); tells which tasks ran at the same time. */
  startedAt?: string; endedAt?: string;
}
export interface OfisState {
  stats: Record<string, Partial<Record<TaskType, ModelStats>>>;
  cooldownUntil: Record<string, string>;
  cooldownCount: Record<string, { n: number; since: string }>;
  tasks: Record<string, TaskRecord>;
  daily: { date: string; calls: Record<string, number> };
  limits: { dailyCalls: Record<string, number>; parentCalls?: number; parallel?: Record<string, number> };
}

const stateFile = () => join(ofisHome(), "state.json");
const lockFile = () => join(ofisHome(), "state.lock");

export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function defaults(): OfisState {
  return {
    stats: {}, cooldownUntil: {}, cooldownCount: {}, tasks: {},
    daily: { date: localDate(), calls: {} },
    limits: { dailyCalls: { codex: 40, gemini: 100, aistudio: 50 } },
  };
}

export function loadState(): OfisState {
  const f = stateFile();
  if (!existsSync(f)) return defaults();
  try {
    const d = defaults();
    const s = JSON.parse(readFileSync(f, "utf8"));
    return { ...d, ...s, limits: { ...s.limits, dailyCalls: { ...d.limits.dailyCalls, ...(s.limits?.dailyCalls ?? {}) } } };
  } catch { return defaults(); }
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function acquire(): number {
  const lock = lockFile();
  const deadline = Date.now() + 2000;
  for (;;) {
    try { return openSync(lock, "wx"); }
    catch (e: any) {
      // On Windows a lock file that is being deleted reports EPERM/EACCES instead of EEXIST.
      if (!["EEXIST", "EPERM", "EACCES"].includes(e.code)) throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 10_000) { unlinkSync(lock); continue; } } catch { /* raced */ }
      if (Date.now() > deadline) throw new Error("state.lock alınamadı");
      sleep(20);
    }
  }
}

function renameWithRetry(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try { renameSync(from, to); return; }
    catch (e: any) {
      // Windows refuses to replace a file another process has open for reading; retry briefly.
      if (i >= 50 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
      sleep(10);
    }
  }
}

/** Read-modify-write under a cross-process lock file. */
export function updateState(fn: (s: OfisState) => void): OfisState {
  const fd = acquire();
  try {
    const s = loadState();
    fn(s);
    const tmp = stateFile() + "." + process.pid + ".tmp";
    writeFileSync(tmp, JSON.stringify(s, null, 2), "utf8");
    renameWithRetry(tmp, stateFile());
    return s;
  } finally {
    closeSync(fd);
    try { unlinkSync(lockFile()); } catch { /* already gone */ }
  }
}

function bucket(s: OfisState, key: string, type: TaskType): ModelStats {
  const byType = (s.stats[key] ??= {});
  return (byType[type] ??= { runs: 0, scored: 0, scoreSum: 0, failures: 0, totalMs: 0 });
}

export function recordRun(key: string, type: TaskType, ok: boolean, ms: number): void {
  updateState(s => { const b = bucket(s, key, type); b.runs++; b.totalMs += ms; if (!ok) b.failures++; });
}

export function recordScore(key: string, type: TaskType, score: number): void {
  updateState(s => { const b = bucket(s, key, type); b.scoreSum += score; b.scored++; });
}

export function rollDaily(s: OfisState, now = new Date()): void {
  const today = localDate(now);
  if (s.daily.date !== today) s.daily = { date: today, calls: {} };
}

export function countCall(worker: string): void {
  updateState(s => { rollDaily(s); s.daily.calls[worker] = (s.daily.calls[worker] ?? 0) + 1; });
}
