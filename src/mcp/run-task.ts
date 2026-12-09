import { randomUUID } from "node:crypto";
import { createCheckpoint, sealCheckpoint } from "../core/checkpoint.js";
import { countCall, loadState, recordRun, updateState, type TaskType } from "../core/state.js";
import { applyError } from "../router/limits.js";
import { clearDetectCache } from "../workers/registry.js";
import { choose, type TaskSize, keyOf, TEXT_ONLY_TYPES, type Choice } from "../router/router.js";
import type { RunResult } from "../workers/types.js";
import { clip, type ToolContext } from "./context.js";

export const MAX_CALLS_PER_PARENT = 5;
const SUMMARY_MAX = 1500;

export interface TaskInput {
  prompt: string; title: string; type: TaskType; size?: TaskSize;
  worker?: string; model?: string; parent?: string; approved?: boolean; outputPath?: string;
}

export type TaskOutcome =
  | { durum: "bitti"; gorev_id: string; isci: string; ozet: string; dosyalar: string[]; sure_ms: number; geri_alma: boolean }
  | { durum: "soru"; gorev_id: string; isci: string; soru: string }
  | { durum: "hata"; gorev_id: string; isci?: string; hata: string }
  | { durum: "isci_yok"; hata: string }
  | { durum: "manual" }
  | { needsUserApproval: true; mesaj: string };

/** Handles a finished worker call: stats, events, and the outcome for the leader. */
export function settle(ctx: ToolContext, id: string, choice: Pick<Choice, "worker" | "key">, type: TaskType, r: RunResult, canUndo: boolean): TaskOutcome | null {
  countCall(choice.worker);
  recordRun(choice.key, type, r.ok, r.durationMs);
  if (!r.ok) {
    const err = r.error ?? { kind: "other" as const, message: "bilinmeyen hata" };
    const until = applyError(choice.key, err, ctx.now());
    // Login/install trouble is not rested; re-detect next time so a fresh login is seen at once.
    if (err.kind === "auth" || err.kind === "not_installed" || err.kind === "bad_model") clearDetectCache();   // the worker may have dropped a model
    if (until) ctx.emit({ kind: "worker_cooldown", from: choice.key, taskId: id, text: err.kind, meta: { until: until.toISOString(), kind: err.kind } });
    ctx.emit({ kind: "task_failed", from: choice.key, to: "claude", taskId: id, text: clip(err.message, 200), durationMs: r.durationMs });
    return null;
  }
  if (r.sessionId) updateState(s => { if (s.tasks[id]) s.tasks[id].sessionId = r.sessionId; });
  if (r.question) {
    ctx.emit({ kind: "task_question", from: choice.key, to: "claude", taskId: id, text: clip(r.question, 300) });
    return { durum: "soru", gorev_id: id, isci: choice.key, soru: r.question };
  }
  ctx.emit({ kind: "task_done", from: choice.key, to: "claude", taskId: id, text: clip(r.text, 200), files: r.files, durationMs: r.durationMs });
  return { durum: "bitti", gorev_id: id, isci: choice.key, ozet: clip(r.text, SUMMARY_MAX), dosyalar: r.files, sure_ms: r.durationMs, geri_alma: canUndo };
}

export async function runTask(ctx: ToolContext, t: TaskInput): Promise<TaskOutcome> {
  if (t.parent && !t.approved) {
    const st = loadState();
    const cap = st.limits.parentCalls ?? MAX_CALLS_PER_PARENT;
    const used = Object.values(st.tasks).filter(x => x.parent === t.parent).length;
    if (used >= cap) {
      ctx.emit({ kind: "needs_user", from: "claude", text: `"${t.parent}" için ${used} işçi çağrısı yapıldı; devam etmek için kullanıcı onayı gerekiyor.` });
      return { needsUserApproval: true, mesaj: `Bu üst görev için ${cap} işçi çağrısı sınırına ulaşıldı. Devam etmeden önce kullanıcıya sor; onay verirse kullanici_onayladi: true ile tekrar çağır.` };
    }
  }
  const infos = await ctx.detect();
  const id = randomUUID().slice(0, 8);
  let ck: { ok: boolean; reason?: string } | null = null;
  const tried: string[] = [];
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    let choice: Choice | "manual" | null;
    if (t.worker && attempt === 0) {
      const info = infos.find(i => i.id === t.worker);
      if (!info?.available) return { durum: "isci_yok", hata: `${t.worker} kullanılamıyor: ${info?.reason ?? "tanınmıyor"}` };
      if (info.textOnly && !TEXT_ONLY_TYPES.has(t.type))
        return { durum: "isci_yok", hata: `${t.worker} sadece API: proje dosyalarını göremez ve değiştiremez; ona yalnızca araştırma ve görsel işi verilebilir` };
      choice = t.model
        ? { worker: t.worker, model: t.model, key: keyOf(t.worker, t.model), reason: "lider özellikle istedi" }
        : choose(t.type, [info], loadState(), { size: t.size ?? "normal", rng: ctx.rng, now: ctx.now() });
      if (choice && choice !== "manual") choice = { ...choice, reason: "lider özellikle istedi" };
      else return { durum: "isci_yok", hata: `${t.worker} şu an müsait değil (limit dinlenmesinde ya da bu işi yapamıyor)` };
    } else {
      choice = choose(t.type, infos, loadState(), { size: t.size ?? "normal", exclude: tried, rng: ctx.rng, now: ctx.now() });
    }
    if (choice === "manual") return { durum: "manual" };
    if (!choice) return attempt === 0 ? { durum: "isci_yok", hata: "bu iş için müsait işçi yok" } : { durum: "hata", gorev_id: id, hata: lastErr };
    const adapter = ctx.adapter(choice.worker)!;
    // One undo point per task, taken before the first attempt: a retry must not swallow what a failed attempt left behind.
    ck ??= await createCheckpoint(ctx.cwd, id).catch(e => ({ ok: false as const, reason: String(e?.message ?? e) }));
    const c = choice;
    updateState(s => { s.tasks[id] = { key: c.key, type: t.type, cwd: ctx.cwd, parent: t.parent, title: clip(t.title, 120) }; });
    ctx.emit({ kind: "task_assigned", from: "claude", to: c.key, taskId: id, text: clip(t.title, 200), meta: { reason: c.reason, type: t.type, checkpoint: ck.ok } });
    ctx.busy.add(c.key);
    let r: RunResult;
    try { r = await adapter.run({ prompt: t.prompt, cwd: ctx.cwd, model: c.model, outputPath: t.outputPath }); }
    finally { ctx.busy.delete(c.key); }
    if (ck.ok) await sealCheckpoint(ctx.cwd, id).catch(() => {});
    const out = settle(ctx, id, c, t.type, r, ck.ok);
    if (out) return out;
    tried.push(c.key);
    lastErr = r.error?.message ?? "hata";
  }
  return { durum: "hata", gorev_id: id, hata: lastErr };
}
