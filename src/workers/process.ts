import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";

export interface ProcessResult {
  code: number | null; stdout: string; stderr: string; timedOut: boolean; durationMs: number;
  pid?: number; spawnError?: string;
}

/** On Windows, npm installs CLIs as .cmd shims that cannot be spawned without a shell. */
function resolveWin(cmd: string): { file: string; viaCmd: boolean } {
  if (isAbsolute(cmd) || /\.(exe|com)$/i.test(cmd)) return { file: cmd, viaCmd: /\.(cmd|bat)$/i.test(cmd) };
  const r = spawnSync("where", [cmd], { encoding: "utf8", windowsHide: true });
  const hits = (r.stdout ?? "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const exe = hits.find(h => /\.(exe|com)$/i.test(h));
  if (exe) return { file: exe, viaCmd: false };
  const shim = hits.find(h => /\.(cmd|bat)$/i.test(h));
  if (shim) return { file: shim, viaCmd: true };
  return { file: cmd, viaCmd: false };
}

const EXIT_GRACE_MS = 2000;
const quoteWin = (a: string) => (/[\s"&|<>^()%!]/.test(a) || a === "" ? `"${a.replace(/"/g, '""')}"` : a);

export function runProcess(
  cmd: string, args: string[],
  opts: { cwd: string; stdin?: string; timeoutMs: number; env?: NodeJS.ProcessEnv },
): Promise<ProcessResult> {
  const t0 = Date.now();
  const win = process.platform === "win32";
  let file = cmd, argv = args;
  if (win) {
    const r = resolveWin(cmd);
    if (r.viaCmd) { file = process.env.ComSpec ?? "cmd.exe"; argv = ["/d", "/s", "/c", `"${[r.file, ...args].map(quoteWin).join(" ")}"`]; }
    else file = r.file;
  }
  return new Promise(resolve => {
    let stdout = "", stderr = "", timedOut = false, done = false;
    const child = spawn(file, argv, {
      cwd: opts.cwd, env: opts.env ?? process.env, windowsHide: true,
      detached: !win, windowsVerbatimArguments: win && file !== cmd && argv[0] === "/d",
    });
    let grace: NodeJS.Timeout | undefined;
    const finish = (code: number | null, spawnError?: string) => {
      if (done) return; done = true; clearTimeout(timer); clearTimeout(grace);
      child.stdout.destroy(); child.stderr.destroy();
      resolve({ code, stdout, stderr, timedOut, durationMs: Date.now() - t0, pid: child.pid, spawnError });
    };
    // 'close' waits for everyone holding our pipes. A helper the CLI left running (outside the
    // killed tree) would hold them forever, so once the process itself is gone, wait only briefly.
    const settleSoon = (code: number | null, ms: number) => { clearTimeout(grace); grace = setTimeout(() => finish(code), ms); };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        if (win) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true });
        else { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }
      }
      settleSoon(null, EXIT_GRACE_MS * 2);
    }, opts.timeoutMs);
    child.on("exit", code => settleSoon(timedOut ? null : code, EXIT_GRACE_MS));
    child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
    child.stdout.on("data", d => (stdout += d));
    child.stderr.on("data", d => (stderr += d));
    child.on("error", (e: any) => finish(null, e.code ?? "ERROR"));
    child.on("close", code => finish(code));
    child.stdin.on("error", () => { /* child exited before reading stdin */ });
    child.stdin.end(opts.stdin ?? "", "utf8");
  });
}

export const commandExists = (cmd: string) => isAbsolute(cmd) ? existsSync(cmd) : true;
