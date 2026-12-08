import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess, type ProcessResult } from "./process.js";
import { WORKER_SUFFIX, listNewFiles, parseFinal } from "./protocol.js";
import { classifyError } from "./errors.js";
import type { AdapterOptions, RunRequest, RunResult, WorkerAdapter, WorkerInfo } from "./types.js";

const DEFAULT_TIMEOUT = 600_000;

export function makeCodexAdapter(opts: AdapterOptions & { codexHome?: string } = {}): WorkerAdapter {
  const bin = opts.bin ?? "codex";
  const pre = opts.binArgs ?? [];
  const home = () => opts.codexHome ?? process.env.CODEX_HOME ?? join(homedir(), ".codex");
  const call = (args: string[], cwd: string, stdin = "", timeoutMs = 30_000) =>
    runProcess(bin, [...pre, ...args], { cwd, stdin, timeoutMs });

  function models(): string[] {
    try {
      const j = JSON.parse(readFileSync(join(home(), "models_cache.json"), "utf8"));
      return (j.models ?? []).map((m: any) => String(m.slug ?? "")).filter((s: string) => s && !/review|reserve/i.test(s));
    } catch { return []; }
  }

  function toResult(p: ProcessResult, lastFile: string, cwd: string, t0: number): RunResult {
    const files = listNewFiles(cwd, t0);
    const base = { files, durationMs: p.durationMs };
    if (p.spawnError === "ENOENT") return { ok: false, text: "", ...base, error: { kind: "not_installed", message: "codex kurulu değil" } };
    if (p.timedOut) return { ok: false, text: "", ...base, error: { kind: "timeout", message: "zaman aşımı" } };
    let sessionId: string | undefined, lastMsg = "", failure = "";
    for (const line of p.stdout.split("\n")) {
      try {
        const e = JSON.parse(line);
        if (e.type === "thread.started") sessionId = e.thread_id;
        else if (e.type === "item.completed" && e.item?.type === "agent_message") lastMsg = e.item.text ?? lastMsg;
        else if (e.type === "turn.failed") failure = e.error?.message ?? "turn failed";
        else if (e.type === "error") failure ||= e.message ?? "";
      } catch { /* not json */ }
    }
    if (p.code !== 0 || failure) {
      return { ok: false, sessionId, text: "", ...base, error: classifyError([failure, p.stderr].filter(Boolean).join("\n") || `exit ${p.code}`) };
    }
    const finalText = existsSync(lastFile) ? readFileSync(lastFile, "utf8") : lastMsg;
    const { text, question } = parseFinal(finalText);
    return { ok: true, sessionId, text, question, ...base };
  }

  async function exec(args: string[], stdin: string, req: RunRequest): Promise<RunResult> {
    const tmp = mkdtempSync(join(tmpdir(), "ofis-codex-"));
    const last = join(tmp, "last.txt");
    const t0 = Date.now();
    try {
      const p = await call([...args.slice(0, -1), "-o", last, ...(req.model ? ["-m", req.model] : []), args[args.length - 1]], req.cwd, stdin, req.timeoutMs ?? DEFAULT_TIMEOUT);
      return toResult(p, last, req.cwd, t0);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }

  return {
    id: "codex",
    async detect(): Promise<WorkerInfo> {
      const none = (reason: string): WorkerInfo => ({ id: "codex", available: false, reason, models: [], canGenerateImages: false });
      const v = await call(["--version"], process.cwd());
      if (v.spawnError || v.code !== 0) return none("codex kurulu değil (npm i -g @openai/codex)");
      const login = await call(["login", "status"], process.cwd());
      if (!/logged in/i.test(login.stdout + login.stderr) || /not logged in/i.test(login.stdout + login.stderr))
        return none("giriş yapılmamış (codex login)");
      const feats = await call(["features", "list"], process.cwd());
      const canGenerateImages = /image_generation\s+\S+\s+true/i.test(feats.stdout);
      return { id: "codex", available: true, models: models(), canGenerateImages };
    },
    run(req) {
      const args = ["exec", "--json", "-s", "workspace-write", "--skip-git-repo-check", "-C", req.cwd, ...(req.images ?? []).flatMap(i => ["-i", i]), "-"];
      return exec(args, `${req.prompt}\n\n${WORKER_SUFFIX}`, req);
    },
    resume(sessionId, answer, req) {
      // `exec resume` takes no -C/-s: the process cwd is the task cwd.
      // Without this the resumed thread runs read-only (checked against the real CLI).
      return exec(["exec", "resume", "--json", "--skip-git-repo-check", "-c", 'sandbox_mode="workspace-write"', sessionId, "-"], `${answer}\n\n${WORKER_SUFFIX}`, req);
    },
  };
}

export const codexAdapter = makeCodexAdapter();
