import { appendEvent, type OfisEvent } from "../core/events.js";
import { projectRef } from "../core/paths.js";
import { getAdapters } from "../workers/registry.js";
import type { WorkerAdapter, WorkerInfo } from "../workers/types.js";

export interface ToolContext {
  adapters: WorkerAdapter[]; session: string; project: string; cwd: string;
  rng: () => number; now: () => Date;
  /** Keys currently running a task in this server process. */
  busy: Set<string>;
  /** Tasks running per worker right now (for the per-worker parallel cap). */
  running: Map<string, number>;
  /** Resolves the next time a running task ends and frees its worker's slot. */
  slotFreed(): Promise<void>;
  /** Background tasks (gorev_ver bekle: false), by task id. */
  jobs: Map<string, Job>;
  detect(): Promise<WorkerInfo[]>;
  emit(e: Omit<OfisEvent, "id" | "ts" | "session" | "project" | "projectPath">): OfisEvent;
  adapter(id: string): WorkerAdapter | undefined;
}

export interface Job {
  id: string; title: string; started: number; done: boolean; delivered: boolean;
  promise: Promise<unknown>; outcome?: Record<string, unknown>;
  /** One-line description for the reply text (kept out of the data so it is not sent twice). */
  note?: string;
}

export function makeContext(p: Partial<Omit<ToolContext, "detect" | "emit" | "adapter" | "busy" | "running" | "slotFreed" | "jobs">> = {}): ToolContext {
  let waiters: (() => void)[] = [];
  const cwd = p.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const ref = projectRef(cwd);
  const ctx: ToolContext = {
    adapters: p.adapters ?? getAdapters(),
    session: p.session ?? process.env.CLAUDE_SESSION_ID ?? "oturum",
    project: p.project ?? ref.project,
    cwd, rng: p.rng ?? Math.random, now: p.now ?? (() => new Date()),
    busy: new Set(),
    running: new Map(),
    slotFreed: () => new Promise<void>(r => waiters.push(r)),
    jobs: new Map(),
    async detect() {
      if (cache && Date.now() - cache.at < 60_000) return cache.infos;
      const infos = await Promise.all(ctx.adapters.map(a => a.detect().catch(e =>
        ({ id: a.id, available: false, reason: String(e?.message ?? e), models: [], canGenerateImages: false }))));
      cache = { at: Date.now(), infos };
      return infos;
    },
    emit: e => appendEvent({ session: ctx.session, project: ctx.project, projectPath: ref.projectPath, ...e }),
    adapter: id => ctx.adapters.find(a => a.id === id),
  };
  let cache: { at: number; infos: WorkerInfo[] } | null = null;
  // Wake everyone waiting for a slot whenever the running counts go down.
  const set = ctx.running.set.bind(ctx.running);
  ctx.running.set = (k, v) => { const before = ctx.running.get(k) ?? 0; set(k, v); if (v < before) { const w = waiters; waiters = []; w.forEach(f => f()); } return ctx.running; };
  return ctx;
}

/** Tool result: a short Turkish line for the model plus the JSON payload as the last block. */
export function reply(summary: string, data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: summary }, { type: "text" as const, text: JSON.stringify(data) }] };
}

export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
