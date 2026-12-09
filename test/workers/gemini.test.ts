import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeGeminiAdapter } from "../../src/workers/gemini.js";
import { detectAll, clearDetectCache } from "../../src/workers/registry.js";
import { makeCodexAdapter } from "../../src/workers/codex.js";
import { WORKER_SUFFIX } from "../../src/workers/protocol.js";

// The Gemini worker runs through the Antigravity CLI (agy); Gemini CLI no longer serves personal accounts.
const FAKE = join(__dirname, "../fixtures/fake-agy.mjs");
let dir: string;
beforeEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith("FAKE_")) delete process.env[k];
  dir = mkdtempSync(join(tmpdir(), "agy-ad-"));
});
const adapter = (o: object = {}) => makeGeminiAdapter({ bin: process.execPath, binArgs: [FAKE], ...o });

describe("gemini adapter (agy)", () => {
  it("detect: missing binary → unavailable with the install hint", async () => {
    const i = await makeGeminiAdapter({ bin: "kesinlikle-olmayan-cli-xyz" }).detect();
    expect(i.available).toBe(false);
    expect(i.reason).toContain("kurulu değil");
    expect(i.reason).toContain("antigravity");
  });

  it("detect: not signed in → unavailable, tells the user to run agy", async () => {
    process.env.FAKE_LOGGED_OUT = "1";
    const i = await adapter().detect();
    expect(i.available).toBe(false);
    expect(i.reason).toContain("agy");
  });

  it("detect: one Gemini model per family (medium preferred), no orchestrator or Claude, can draw", async () => {
    const i = await adapter().detect();
    expect(i).toMatchObject({
      id: "gemini", available: true, canGenerateImages: true,
      models: ["gemini-4-neon-medium", "gemini-4-carbon-medium", "gemini-4-hydrogen-low"],
    });
  });

  it("detect: cost class per family: carbon premium, hydrogen and neon standard", async () => {
    const i = await adapter().detect();
    expect(i.tiers).toEqual({ "gemini-4-neon-medium": 2, "gemini-4-carbon-medium": 3, "gemini-4-hydrogen-low": 2 });
  });

  it("detect: Gemini quota used up → unavailable until the reset time", async () => {
    process.env.FAKE_QUOTA_EMPTY = "1";
    const i = await adapter().detect();
    expect(i.available).toBe(false);
    expect(i.reason).toContain("kota");
    expect(i.reason).toContain("2026-12-08T23:40:26Z");
  });

  it("run: prompt + suffix as one stream-json user message on stdin, auto-approve, model flag", async () => {
    const sf = join(dir, "in.txt"), af = join(dir, "args.json");
    Object.assign(process.env, { FAKE_MODE: "ok", FAKE_STDIN_FILE: sf, FAKE_ARGS_FILE: af, FAKE_SESSION: "c-1" });
    const r = await adapter().run({ prompt: "Belgeleri özetle", cwd: dir, model: "gemini-4-carbon-medium" });
    expect(r).toMatchObject({ ok: true, sessionId: "c-1" });
    expect(r.text).toContain("tamam: Belgeleri özetle");
    expect(JSON.parse(readFileSync(sf, "utf8"))).toEqual({ event: "user", message: { role: "user", content: "Belgeleri özetle\n\n" + WORKER_SUFFIX } });
    const args = JSON.parse(readFileSync(af, "utf8"));
    expect(args).toEqual(expect.arrayContaining(["--input-format", "stream-json", "--output-format", "stream-json", "--dangerously-skip-permissions", "--model", "gemini-4-carbon-medium", "-p"]));
  });

  it("run: question parsed", async () => {
    process.env.FAKE_MODE = "question";
    expect(await adapter().run({ prompt: "x", cwd: dir })).toMatchObject({ ok: true, question: "hangi renk?" });
  });

  it.each([
    ["RESOURCE_EXHAUSTED: quota exceeded for Gemini Models", "quota"],
    ["status 429 Too Many Requests", "rate_limit"],
    ["Please sign in to continue", "auth"],
    ["invalid model selection (--model \"x\"): model x is not recognized as a known model", "bad_model"],
  ])("run: error %s → %s", async (msg, kind) => {
    process.env.FAKE_MODE = `fail:${msg}:1`;
    const r = await adapter().run({ prompt: "x", cwd: dir });
    expect(r.ok).toBe(false);
    expect(r.error!.kind).toBe(kind);
  });

  it("resume: passes --conversation <id>", async () => {
    const af = join(dir, "args.json"), sf = join(dir, "in.txt");
    Object.assign(process.env, { FAKE_MODE: "ok", FAKE_ARGS_FILE: af, FAKE_STDIN_FILE: sf });
    await adapter().resume("c-9", "evet", { prompt: "", cwd: dir });
    expect(JSON.parse(readFileSync(af, "utf8"))).toEqual(expect.arrayContaining(["--conversation", "c-9"]));
    expect(JSON.parse(readFileSync(sf, "utf8")).message.content).toBe("evet\n\n" + WORKER_SUFFIX);
  });
});

describe("registry", () => {
  it("detectAll returns one info per adapter, missing one unavailable", async () => {
    clearDetectCache();
    const infos = await detectAll([adapter(), makeCodexAdapter({ bin: "kesinlikle-olmayan-cli-xyz" })]);
    expect(infos.map(i => [i.id, i.available])).toEqual([["gemini", true], ["codex", false]]);
  });
});
