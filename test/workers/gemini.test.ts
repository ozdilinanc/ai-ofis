import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeGeminiAdapter } from "../../src/workers/gemini.js";
import { detectAll, clearDetectCache } from "../../src/workers/registry.js";
import { makeCodexAdapter } from "../../src/workers/codex.js";
import { WORKER_SUFFIX } from "../../src/workers/protocol.js";

const FAKE = join(__dirname, "../fixtures/fake-cli.mjs");
let dir: string, gHome: string;
beforeEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith("FAKE_")) delete process.env[k];
  process.env.FAKE_FLAVOR = "gemini";
  dir = mkdtempSync(join(tmpdir(), "gem-ad-"));
  gHome = join(dir, ".gemini"); mkdirSync(gHome);
  writeFileSync(join(gHome, "oauth_creds.json"), "{}");
  writeFileSync(join(gHome, "settings.json"), JSON.stringify({ model: { name: "gemini-3-flash" } }));
});
const adapter = (o: object = {}) => makeGeminiAdapter({ bin: process.execPath, binArgs: [FAKE], geminiHome: gHome, ...o });

describe("gemini adapter", () => {
  it("detect: missing binary → unavailable", async () => {
    const i = await makeGeminiAdapter({ bin: "kesinlikle-olmayan-cli-xyz", geminiHome: gHome }).detect();
    expect(i.available).toBe(false);
    expect(i.reason).toContain("kurulu değil");
  });

  it("detect: no Google login → unavailable with hint", async () => {
    const empty = join(dir, "empty"); mkdirSync(empty);
    const i = await adapter({ geminiHome: empty }).detect();
    expect(i.available).toBe(false);
    expect(i.reason).toContain("gemini");
  });

  it("detect: logged in → available, models from --list-models (configured first, no auto)", async () => {
    const i = await adapter().detect();
    expect(i).toMatchObject({ id: "gemini", available: true, models: ["gemini-3-flash", "gemini-2.5-pro", "gemini-3.5-flash"] });
  });

  it("run: passes --skip-trust so headless runs work in new folders", async () => {
    const af = join(dir, "args.json");
    Object.assign(process.env, { FAKE_MODE: "ok", FAKE_ARGS_FILE: af });
    await adapter().run({ prompt: "x", cwd: dir });
    expect(JSON.parse(readFileSync(af, "utf8"))).toContain("--skip-trust");
  });

  it("run: prompt via stdin with suffix, yolo approval, parses session + response", async () => {
    const sf = join(dir, "in.txt"), af = join(dir, "args.json");
    Object.assign(process.env, { FAKE_MODE: "ok", FAKE_STDIN_FILE: sf, FAKE_ARGS_FILE: af, FAKE_SESSION: "g-1" });
    const r = await adapter().run({ prompt: "Belgeleri özetle", cwd: dir, model: "gemini-3-pro" });
    expect(r).toMatchObject({ ok: true, sessionId: "g-1" });
    expect(r.text).toContain("tamam: Belgeleri özetle");
    expect(readFileSync(sf, "utf8")).toBe("Belgeleri özetle\n\n" + WORKER_SUFFIX);
    const args = JSON.parse(readFileSync(af, "utf8"));
    expect(args).toEqual(expect.arrayContaining(["-p", "--output-format", "stream-json", "--approval-mode", "yolo", "-m", "gemini-3-pro"]));
  });

  it("run: parses stream-json events (init/message/result)", async () => {
    Object.assign(process.env, { FAKE_MODE: "ok", FAKE_GEMINI_STREAM: "1", FAKE_SESSION: "g-2" });
    const r = await adapter().run({ prompt: "selam", cwd: dir });
    expect(r).toMatchObject({ ok: true, sessionId: "g-2" });
    expect(r.text).toContain("tamam: selam");
  });

  it("run: question parsed", async () => {
    process.env.FAKE_MODE = "question";
    expect(await adapter().run({ prompt: "x", cwd: dir })).toMatchObject({ ok: true, question: "hangi renk?" });
  });

  it.each([
    ["Quota exceeded for quota metric 'Gemini 3 Pro Requests'. RESOURCE_EXHAUSTED", "quota"],
    ["status 429 Too Many Requests", "rate_limit"],
    ["Please set an Auth method / login required", "auth"],
    ["ModelNotFoundError: Requested entity was not found. model gemini-9 not found", "bad_model"],
  ])("run: error %s → %s", async (msg, kind) => {
    process.env.FAKE_MODE = `fail:${msg}:1`;
    const r = await adapter().run({ prompt: "x", cwd: dir });
    expect(r.ok).toBe(false);
    expect(r.error!.kind).toBe(kind);
  });

  it("resume: passes -r <id>", async () => {
    const af = join(dir, "args.json");
    Object.assign(process.env, { FAKE_MODE: "ok", FAKE_ARGS_FILE: af });
    await adapter().resume("g-9", "evet", { prompt: "", cwd: dir });
    const args = JSON.parse(readFileSync(af, "utf8"));
    expect(args).toEqual(expect.arrayContaining(["-r", "g-9"]));
  });
});

describe("registry", () => {
  it("detectAll returns one info per adapter, missing one unavailable", async () => {
    clearDetectCache();
    const infos = await detectAll([adapter(), makeCodexAdapter({ bin: "kesinlikle-olmayan-cli-xyz" })]);
    expect(infos.map(i => [i.id, i.available])).toEqual([["gemini", true], ["codex", false]]);
  });
});
