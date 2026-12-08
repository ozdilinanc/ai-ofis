import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { runProcess } from "../../src/workers/process.js";

const FAKE = join(__dirname, "../fixtures/fake-cli.mjs");
const node = process.execPath;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe("runProcess", () => {
  it("round-trips Turkish text and a 50 KB prompt through stdin", async () => {
    const big = "ğüşiöç " + "x".repeat(50_000);
    const r = await runProcess(node, [FAKE], { cwd: process.cwd(), stdin: big, timeoutMs: 10_000, env: { ...process.env, FAKE_MODE: "echo", FAKE_FLAVOR: "plain" } });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe(big);
    expect(r.timedOut).toBe(false);
  });

  it("kills the process tree on timeout", async () => {
    const t0 = Date.now();
    const r = await runProcess(node, [FAKE], { cwd: process.cwd(), stdin: "", timeoutMs: 500, env: { ...process.env, FAKE_MODE: "sleep" } });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5000);
    await new Promise(res => setTimeout(res, 300));
    expect(alive(r.pid!)).toBe(false);
  });

  it("reports a missing command as code null with ENOENT", async () => {
    const r = await runProcess("kesinlikle-olmayan-cli-xyz", [], { cwd: process.cwd(), timeoutMs: 5000 });
    expect(r.code).toBeNull();
    expect(r.spawnError).toBe("ENOENT");
  });
});
