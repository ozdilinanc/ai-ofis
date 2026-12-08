import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { runProcess, type ProcessResult } from "./process.js";
import { WORKER_SUFFIX, listNewFiles, parseFinal } from "./protocol.js";
import { classifyError } from "./errors.js";
import type { AdapterOptions, RunRequest, RunResult, WorkerAdapter, WorkerInfo } from "./types.js";

const DEFAULT_TIMEOUT = 600_000;
// The real prompt arrives on stdin; Gemini CLI appends stdin to the -p text.
const P_TEXT = "Görev aşağıda.";

export function makeGeminiAdapter(opts: AdapterOptions & { geminiHome?: string } = {}): WorkerAdapter {
  const bin = opts.bin ?? "gemini";
  const pre = opts.binArgs ?? [];
  const home = () => opts.geminiHome ?? join(homedir(), ".gemini");
  const call = (args: string[], cwd: string, stdin = "", timeoutMs = 30_000) =>
    runProcess(bin, [...pre, ...args], { cwd, stdin, timeoutMs });

  function settings(): any {
    try { return JSON.parse(readFileSync(join(home(), "settings.json"), "utf8")); } catch { return {}; }
  }
  const loggedIn = () =>
    existsSync(join(home(), "oauth_creds.json")) || existsSync(join(home(), "google_accounts.json")) ||
    !!settings()?.security?.auth?.selectedType || !!settings()?.selectedAuthType;

  function toResult(p: ProcessResult, cwd: string, t0: number): RunResult {
    const base = { files: listNewFiles(cwd, t0), durationMs: p.durationMs };
    if (p.spawnError === "ENOENT") return { ok: false, text: "", ...base, error: { kind: "not_installed", message: "gemini kurulu değil" } };
    if (p.timedOut) return { ok: false, text: "", ...base, error: { kind: "timeout", message: "zaman aşımı" } };
    let sessionId: string | undefined, text = "", failure = "";
    for (const line of p.stdout.split("\n")) {
      let e: any; try { e = JSON.parse(line); } catch { continue; }
      if (e.session_id) sessionId = e.session_id;
      if (typeof e.response === "string") text = e.response;                       // json format
      if (e.type === "message" && e.role === "assistant") text += e.content ?? "";  // stream-json
      if (e.error) failure = typeof e.error === "string" ? e.error : (e.error.message ?? JSON.stringify(e.error));
      if (e.type === "result" && e.status && e.status !== "success") failure ||= JSON.stringify(e);
    }
    if (p.code !== 0 || failure)
      return { ok: false, sessionId, text: "", ...base, error: classifyError([failure, p.stderr].filter(Boolean).join("\n") || `exit ${p.code}`) };
    return { ok: true, sessionId, ...parseFinal(text), ...base };
  }

  async function exec(extra: string[], stdin: string, req: RunRequest): Promise<RunResult> {
    const t0 = Date.now();
    const args = ["-p", P_TEXT, "--output-format", "stream-json", "--approval-mode", "yolo", "--skip-trust", ...(req.model ? ["-m", req.model] : []), ...extra];
    return toResult(await call(args, req.cwd, stdin, req.timeoutMs ?? DEFAULT_TIMEOUT), req.cwd, t0);
  }

  return {
    id: "gemini",
    async detect(): Promise<WorkerInfo> {
      const none = (reason: string): WorkerInfo => ({ id: "gemini", available: false, reason, models: [], canGenerateImages: false });
      const v = await call(["--version"], process.cwd());
      if (v.spawnError || v.code !== 0) return none("gemini kurulu değil (npm i -g @google/gemini-cli)");
      if (!loggedIn()) return none("giriş yapılmamış (terminalde gemini çalıştırıp Google ile giriş yap)");
      const s = settings();
      const configured = s?.model?.name ?? s?.model;
      const [ext, list] = await Promise.all([call(["--list-extensions"], process.cwd()), call(["--list-models"], process.cwd())]);
      // "gemini-2.5-pro (gemini-2.5-pro)" lines; "auto" is the CLI's own router, not a model.
      const listed = [...list.stdout.matchAll(/^([\w.-]+) \(/gm)].map(m => m[1]).filter(m => m !== "auto");
      const models = [...new Set([...(typeof configured === "string" && configured !== "auto" ? [configured] : []), ...listed])];
      return {
        id: "gemini", available: true,
        models,
        canGenerateImages: /nanobanana|image/i.test(ext.stdout),
      };
    },
    run(req) { return exec([], `${req.prompt}\n\n${WORKER_SUFFIX}`, req); },
    resume(sessionId, answer, req) { return exec(["-r", sessionId], `${answer}\n\n${WORKER_SUFFIX}`, req); },
  };
}

export const geminiAdapter = makeGeminiAdapter();
