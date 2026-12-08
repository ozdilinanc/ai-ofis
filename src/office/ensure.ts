import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { officeInfoFile } from "./server.js";

const here = dirname(fileURLToPath(import.meta.url));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === "EPERM"; } };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function readInfo(): { port: number; pid: number } | null {
  try { return JSON.parse(readFileSync(officeInfoFile(), "utf8")); } catch { return null; }
}

async function healthy(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok && (await r.text()) === "ok";
  } catch { return false; }
}

/** Makes sure one office server runs on this machine; starts it detached if needed. */
export async function ensureOfficeServer(opts: { command?: string[]; waitMs?: number } = {}): Promise<{ url: string; started: boolean }> {
  const info = readInfo();
  if (info && alive(info.pid) && await healthy(info.port)) return { url: `http://localhost:${info.port}`, started: false };

  const [cmd, ...args] = opts.command ?? [process.execPath, join(here, "server.js")];
  const before = existsSync(officeInfoFile()) ? readFileSync(officeInfoFile(), "utf8") : "";
  const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
  child.unref();

  const deadline = Date.now() + (opts.waitMs ?? 10_000);
  while (Date.now() < deadline) {
    await sleep(150);
    const now = existsSync(officeInfoFile()) ? readFileSync(officeInfoFile(), "utf8") : "";
    const i = readInfo();
    if (now && now !== before && i && i.pid === child.pid && await healthy(i.port)) return { url: `http://localhost:${i.port}`, started: true };
  }
  throw new Error("Ofis sunucusu başlatılamadı");
}
