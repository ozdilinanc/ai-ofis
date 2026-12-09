import { existsSync } from "node:fs";
import { join } from "node:path";
import { runProcess, type ProcessResult } from "./process.js";
import { WORKER_SUFFIX, listNewFiles, parseFinal } from "./protocol.js";
import { classifyError } from "./errors.js";
import type { AdapterOptions, CostTier, RunRequest, RunResult, WorkerAdapter, WorkerInfo } from "./types.js";

// The Gemini worker runs through the Antigravity CLI (agy). Google stopped serving Gemini CLI
// for personal accounts and subscriptions; agy uses the same Google sign-in as the Antigravity app.
const DEFAULT_TIMEOUT = 600_000;
const INSTALL_HINT = "agy kurulu değil (antigravity.google/cli adresindeki kurulumla kur, sonra terminalde agy yazıp giriş yap)";
const EFFORT_ORDER = ["medium", "high", "low", "xhigh"];

/** agy's installer does not put it on PATH; fall back to its default folder. */
function defaultBin(): string {
  const local = process.env.LOCALAPPDATA;
  const exe = local ? join(local, "agy", "bin", "agy.exe") : "";
  return exe && existsSync(exe) ? exe : "agy";
}

/**
 * Cost class per Gemini family on the Google AI plan: carbon and argon are the heavy ("pro") models,
 * hydrogen and neon handle everyday work. An unknown new family counts as standard until scores say otherwise.
 */
const FAMILY_TIER: Record<string, CostTier> = { carbon: 3, argon: 3, hydrogen: 2, neon: 2 };
export function tierOf(model: string): CostTier {
  const fam = /^gemini-[\d.]+-([a-z]+)/.exec(model)?.[1] ?? "";
  return FAMILY_TIER[fam] ?? 2;
}

/** One model per Gemini family, at the most balanced effort the account offers. */
export function pickModels(ids: string[]): string[] {
  const families = new Map<string, string[]>();
  for (const id of ids) {
    const m = /^(gemini-\d[\w.]*-[a-z]+)-(low|medium|high|xhigh)$/.exec(id);
    if (!m) continue;
    families.set(m[1], [...(families.get(m[1]) ?? []), m[2]]);
  }
  return [...families].map(([fam, efforts]) => `${fam}-${EFFORT_ORDER.find(e => efforts.includes(e))}`);
}

export function makeGeminiAdapter(opts: AdapterOptions = {}): WorkerAdapter {
  const bin = opts.bin ?? defaultBin();
  const pre = opts.binArgs ?? [];
  const call = (args: string[], cwd: string, stdin = "", timeoutMs = 30_000) =>
    runProcess(bin, [...pre, ...args], { cwd, stdin, timeoutMs });

  function toResult(p: ProcessResult, cwd: string, t0: number): RunResult {
    const base = { files: listNewFiles(cwd, t0), durationMs: p.durationMs };
    if (p.spawnError === "ENOENT") return { ok: false, text: "", ...base, error: { kind: "not_installed", message: INSTALL_HINT } };
    if (p.timedOut) return { ok: false, text: "", ...base, error: { kind: "timeout", message: "zaman aşımı" } };
    let sessionId: string | undefined, text = "", failure = "", done = false;
    for (const line of p.stdout.split("\n")) {
      let e: any; try { e = JSON.parse(line); } catch { continue; }
      if (e.conversation_id) sessionId = e.conversation_id;
      if (e.event === "result" && e.result) {
        done = true;
        if (e.result.conversation_id) sessionId = e.result.conversation_id;
        if (e.result.status === "SUCCESS") text = e.result.response ?? "";
        else failure = e.result.error || `agy durumu: ${e.result.status}`;
      }
    }
    if (failure || p.code !== 0 || !done)
      return { ok: false, sessionId, text: "", ...base, error: classifyError([failure, p.stderr].filter(Boolean).join("\n") || `exit ${p.code}`) };
    return { ok: true, sessionId, ...parseFinal(text), ...base };
  }

  async function exec(extra: string[], message: string, req: RunRequest): Promise<RunResult> {
    const t0 = Date.now();
    // The prompt goes in as a stream-json message on stdin: no command-line length limit, no quoting issues.
    const stdin = JSON.stringify({ event: "user", message: { role: "user", content: message } }) + "\n";
    const args = ["--input-format", "stream-json", "--output-format", "stream-json", "--dangerously-skip-permissions",
      ...(req.model ? ["--model", req.model] : []), ...extra, "-p", ""];
    return toResult(await call(args, req.cwd, stdin, req.timeoutMs ?? DEFAULT_TIMEOUT), req.cwd, t0);
  }

  return {
    id: "gemini",
    async detect(): Promise<WorkerInfo> {
      const none = (reason: string): WorkerInfo => ({ id: "gemini", available: false, reason, models: [], canGenerateImages: false });
      const v = await call(["--version"], process.cwd());
      if (v.spawnError || v.code !== 0) return none(INSTALL_HINT);
      const [list, usage] = await Promise.all([call(["models"], process.cwd()), call(["usage"], process.cwd())]);
      if (/sign in/i.test(list.stdout + list.stderr)) return none("giriş yapılmamış (terminalde agy yazıp Google ile giriş yap)");
      // "Gemini Models<TAB>Five Hour Limit Remaining<TAB>0%<TAB>2026-12-08T23:40:26Z"
      const empty = usage.stdout.split("\n").map(l => l.trim().split("\t"))
        .filter(c => /^gemini/i.test(c[0] ?? "") && c[2] === "0%").map(c => c[3]).sort();
      if (empty.length) return none(`Gemini kotası doldu, ${empty[0]} zamanında yenilenir`);
      const ids = list.stdout.split("\n").map(l => l.trim().split("\t")[0]).filter(Boolean);
      const models = pickModels(ids);
      if (!models.length) return none("hesapta kullanılabilir Gemini modeli görünmüyor");
      // agy has a built-in generate_image tool (checked with a real run).
      return { id: "gemini", available: true, models, tiers: Object.fromEntries(models.map(m => [m, tierOf(m)])), canGenerateImages: true };
    },
    run(req) { return exec([], `${req.prompt}\n\n${WORKER_SUFFIX}`, req); },
    resume(sessionId, answer, req) { return exec(["--conversation", sessionId], `${answer}\n\n${WORKER_SUFFIX}`, req); },
  };
}

export const geminiAdapter = makeGeminiAdapter();
