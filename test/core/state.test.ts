import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { writeFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { fork } from "node:child_process";
import { freshHome } from "../helpers.js";
import { loadState, updateState, recordRun, recordScore, countCall } from "../../src/core/state.js";

let home: string;
beforeEach(() => { home = freshHome(); });
afterEach(() => { vi.useRealTimers(); });

describe("state store", () => {
  it("has default limits on a fresh home", () => {
    const s = loadState();
    expect(s.limits.dailyCalls).toEqual({ codex: 40, gemini: 100 });
    expect(s.stats).toEqual({});
    expect(s.tasks).toEqual({});
    expect(s.cooldownCount).toEqual({});
  });

  it("records runs and scores", () => {
    recordRun("codex:gpt-image", "image", true, 1200);
    recordScore("codex:gpt-image", "image", 4);
    expect(loadState().stats["codex:gpt-image"].image).toEqual({ runs: 1, scored: 1, scoreSum: 4, failures: 0, totalMs: 1200 });
  });

  it("counts failed runs", () => {
    recordRun("gemini:flash", "code", false, 10);
    expect(loadState().stats["gemini:flash"].code!.failures).toBe(1);
  });

  it("resets daily counts on a new local date", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 8, 12));
    countCall("codex"); countCall("codex");
    expect(loadState().daily.calls.codex).toBe(2);
    vi.setSystemTime(new Date(2026, 11, 9, 9));
    countCall("codex");
    expect(loadState().daily).toEqual({ date: "2026-12-09", calls: { codex: 1 } });
  });

  it("serializes concurrent updates across processes", async () => {
    const run = () => new Promise<void>((res, rej) => {
      const c = fork(join(__dirname, "../fixtures/increment.ts"), ["100"], { execArgv: ["--import", "tsx"], env: { ...process.env } });
      c.on("exit", code => code === 0 ? res() : rej(new Error("exit " + code)));
    });
    await Promise.all([run(), run()]);
    expect(loadState().daily.calls.x).toBe(200);
  });

  it("takes over a stale lock", () => {
    const lock = join(home, "state.lock");
    writeFileSync(lock, "999999");
    const old = new Date(Date.now() - 20_000);
    utimesSync(lock, old, old);
    updateState(s => { s.daily.calls.y = 1; });
    expect(loadState().daily.calls.y).toBe(1);
  });
});
