import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ofisHome } from "../core/paths.js";
import { officeInfoFile } from "./server.js";

const here = dirname(fileURLToPath(import.meta.url));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === "EPERM"; } };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const STALE_LOCK_MS = 20_000;

function readInfo(): { port: number; pid: number } | null {
  try { return JSON.parse(readFileSync(officeInfoFile(), "utf8")); } catch { return null; }
}

async function healthy(port: number): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok && (await r.text()) === "ok";
  } catch { return false; }
}

async function running(): Promise<{ port: number; pid: number } | null> {
  const i = readInfo();
  return i && alive(i.pid) && await healthy(i.port) ? i : null;
}

/** Only one session at a time may start the server; others wait for it. A lock left by a crashed starter expires. */
const lockFile = () => join(ofisHome(), "office.lock");
function tryLock(): boolean {
  try { writeFileSync(lockFile(), String(process.pid), { flag: "wx" }); return true; }
  catch {
    try {
      if (Date.now() - statSync(lockFile()).mtimeMs > STALE_LOCK_MS) { unlinkSync(lockFile()); return tryLock(); }
    } catch { /* someone else just took or released it */ }
    return false;
  }
}

/** Makes sure one office server runs on this machine; starts it detached if needed. */
export async function ensureOfficeServer(opts: { command?: string[]; waitMs?: number } = {}): Promise<{ url: string; started: boolean }> {
  const url = (i: { port: number }) => `http://localhost:${i.port}`;
  const now = await running();
  if (now) return { url: url(now), started: false };
  const deadline = Date.now() + (opts.waitMs ?? 10_000);

  if (!tryLock()) {
    // Another session is starting it right now.
    while (Date.now() < deadline) {
      await sleep(150);
      const i = await running();
      if (i) return { url: url(i), started: false };
      if (!existsSync(lockFile()) && tryLock()) return startLocked(opts, deadline);
    }
    throw new Error("Ofis sunucusu başlatılamadı");
  }
  return startLocked(opts, deadline);
}

async function startLocked(opts: { command?: string[] }, deadline: number): Promise<{ url: string; started: boolean }> {
  try {
    const again = await running();          // started between our first check and taking the lock
    if (again) return { url: `http://localhost:${again.port}`, started: false };
    const [cmd, ...args] = opts.command ?? [process.execPath, join(here, "server.js")];
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
    child.unref();
    while (Date.now() < deadline) {
      await sleep(150);
      const i = readInfo();
      if (i && i.pid === child.pid && await healthy(i.port)) return { url: `http://localhost:${i.port}`, started: true };
    }
    throw new Error("Ofis sunucusu başlatılamadı");
  } finally {
    try { unlinkSync(lockFile()); } catch { /* already gone */ }
  }
}
