import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freshHome } from "../helpers.js";
import { ensureOfficeServer } from "../../src/office/ensure.js";

const entry = [process.execPath, "--import", "tsx", join(__dirname, "../../src/office/server.ts")];
let home: string;
beforeEach(() => { home = freshHome(); process.env.AI_OFIS_PORT = "47790"; });
afterEach(() => {
  try { process.kill(JSON.parse(readFileSync(join(home, "office.json"), "utf8")).pid); } catch { /* not running */ }
  delete process.env.AI_OFIS_PORT;
});

describe("ensureOfficeServer", () => {
  it("starts once, then reuses", async () => {
    const a = await ensureOfficeServer({ command: entry });
    expect(a.started).toBe(true);
    expect(await (await fetch(a.url + "/health")).text()).toBe("ok");
    const b = await ensureOfficeServer({ command: entry });
    expect(b).toEqual({ url: a.url, started: false });
  }, 30000);

  it("two sessions starting at once share one server", async () => {
    const [a, b] = await Promise.all([ensureOfficeServer({ command: entry }), ensureOfficeServer({ command: entry })]);
    expect(a.url).toBe(b.url);
    expect([a.started, b.started].filter(Boolean)).toHaveLength(1);
    // nothing listening on the next port: no second server was started
    await expect(fetch(`http://127.0.0.1:${Number(new URL(a.url).port) + 1}/health`, { signal: AbortSignal.timeout(1500) })).rejects.toThrow();
  }, 30000);

  it("restarts when office.json points at a dead pid", async () => {
    writeFileSync(join(home, "office.json"), JSON.stringify({ port: 47799, pid: 999999 }));
    const a = await ensureOfficeServer({ command: entry });
    expect(a.started).toBe(true);
    expect(a.url).not.toContain("47799");
  }, 30000);
});
