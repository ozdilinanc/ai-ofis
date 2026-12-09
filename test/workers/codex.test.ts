import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCodexAdapter } from "../../src/workers/codex.js";
import { WORKER_SUFFIX, parseFinal } from "../../src/workers/protocol.js";

const FAKE = join(__dirname, "../fixtures/fake-cli.mjs");
let dir: string, codexHome: string;
const env = (extra: Record<string, string>) => { Object.assign(process.env, extra); };
beforeEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith("FAKE_")) delete process.env[k];
  dir = mkdtempSync(join(tmpdir(), "codex-ad-"));
  codexHome = join(dir, "home"); mkdirSync(codexHome);
  writeFileSync(join(codexHome, "models_cache.json"), JSON.stringify({ identity: { email: "gizli" }, models: [{ slug: "gpt-6.2-sol" }, { slug: "codex-auto-review" }, { slug: "gpt-5.6-luna" }, { slug: "gpt-reserve" }] }));
  process.env.FAKE_FLAVOR = "codex";
});
const adapter = () => makeCodexAdapter({ bin: process.execPath, binArgs: [FAKE], codexHome });

describe("protocol", () => {
  it("parses the last SORU line", () => {
    expect(parseFinal("iş\nSORU: hangi renk?")).toEqual({ text: "iş", question: "hangi renk?" });
    expect(parseFinal("bitti")).toEqual({ text: "bitti" });
  });
  it("suffix tells the worker to ask the leader, not the user", () => {
    expect(WORKER_SUFFIX).toContain("SORU:");
  });
});

describe("codex adapter", () => {
  it("detect: missing binary → unavailable", async () => {
    const info = await makeCodexAdapter({ bin: "kesinlikle-olmayan-cli-xyz", codexHome }).detect();
    expect(info.available).toBe(false);
    expect(info.reason).toContain("kurulu değil");
  });

  it("detect: logged out → unavailable with login hint", async () => {
    env({ FAKE_LOGGED_OUT: "1" });
    const info = await adapter().detect();
    expect(info.available).toBe(false);
    expect(info.reason).toContain("codex login");
  });

  it("detect: cost class from each model's own description; older generations and hidden models left out", async () => {
    writeFileSync(join(codexHome, "models_cache.json"), JSON.stringify({ identity: { email: "gizli" }, models: [
      { slug: "gpt-6.2-sol", description: "Fast, go-to model for coding and everyday work.", visibility: "list" },
      { slug: "gpt-6.2-astra", description: "Our most capable model for complex coding and professional work.", visibility: "list" },
      { slug: "gpt-reserve", description: "Fast and affordable agentic coding model.", visibility: "hide" },
      { slug: "gpt-6.1-sol", description: "Previous generation model for coding and everyday work.", visibility: "list" },
      { slug: "gpt-6-luna", description: "Fast and affordable model for easier tasks.", visibility: "list" },
      { slug: "gpt-5.6-luna", description: "Legacy fast model for simpler tasks.", visibility: "list" },
    ] }));
    const info = await adapter().detect();
    expect(info.models).toEqual(["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna"]);
    expect(info.tiers).toEqual({ "gpt-6.2-sol": 2, "gpt-6.2-astra": 3, "gpt-6-luna": 1 });
  });

  it("detect: lists usable models and image support", async () => {
    const info = await adapter().detect();
    expect(info).toMatchObject({ id: "codex", available: true, canGenerateImages: true, models: ["gpt-6.2-sol", "gpt-5.6-luna"] });
  });

  it("run: prompt goes via stdin with the worker suffix; parses session and text", async () => {
    const stdinFile = join(dir, "stdin.txt"), argsFile = join(dir, "args.json");
    env({ FAKE_MODE: "ok", FAKE_STDIN_FILE: stdinFile, FAKE_ARGS_FILE: argsFile, FAKE_SESSION: "abc-123" });
    const r = await adapter().run({ prompt: "Robot çiz", cwd: dir, model: "gpt-6.2-sol" });
    expect(r.ok).toBe(true);
    expect(r.sessionId).toBe("abc-123");
    expect(r.text).toContain("tamam: Robot çiz");
    expect(readFileSync(stdinFile, "utf8")).toBe("Robot çiz\n\n" + WORKER_SUFFIX);
    const args = JSON.parse(readFileSync(argsFile, "utf8"));
    expect(args.slice(0, 2)).toEqual(["exec", "--json"]);
    expect(args).toEqual(expect.arrayContaining(["-s", "workspace-write", "-C", dir, "-m", "gpt-6.2-sol", "-"]));
  });

  it("run: question mode → question parsed", async () => {
    env({ FAKE_MODE: "question" });
    const r = await adapter().run({ prompt: "x", cwd: dir });
    expect(r).toMatchObject({ ok: true, question: "hangi renk?", text: "Bir karar lazım." });
  });

  it("run: lists files created during the task", async () => {
    env({ FAKE_MODE: "ok" });
    const a = adapter();
    const p = a.run({ prompt: "x", cwd: dir });
    writeFileSync(join(dir, "robot.png"), "png");
    const r = await p;
    expect(r.files.map(f => f.replace(/\\/g, "/"))).toContain("robot.png");
  });

  it.each([
    ["The 'x' model is not supported when using Codex with a ChatGPT account.", "bad_model"],
    ["unexpected status 401 Unauthorized: Missing bearer", "auth"],
    ["You've hit your usage limit. Try again in 37 minutes.", "quota"],
    ["exceeded retry limit, last status: 429 Too Many Requests", "rate_limit"],
    ["something odd", "other"],
  ])("run: error %s → %s", async (msg, kind) => {
    env({ FAKE_MODE: `fail:${msg}:1` });
    const r = await adapter().run({ prompt: "x", cwd: dir });
    expect(r.ok).toBe(false);
    expect(r.error!.kind).toBe(kind);
  });

  it("quota error parses retry minutes", async () => {
    env({ FAKE_MODE: "fail:You've hit your usage limit. Try again in 37 minutes.:1" });
    const r = await adapter().run({ prompt: "x", cwd: dir });
    expect(r.error!.retryAfterSec).toBe(37 * 60);
  });

  it("resume: exec resume <id> with the answer on stdin, cwd = task cwd", async () => {
    const stdinFile = join(dir, "stdin.txt"), argsFile = join(dir, "args.json");
    env({ FAKE_MODE: "ok", FAKE_STDIN_FILE: stdinFile, FAKE_ARGS_FILE: argsFile });
    const r = await adapter().resume("abc-123", "kırmızı", { prompt: "", cwd: dir });
    expect(r.ok).toBe(true);
    const args = JSON.parse(readFileSync(argsFile, "utf8"));
    expect(args.slice(0, 3)).toEqual(["exec", "resume", "--json"]);
    expect(args).toContain("abc-123");
    expect(args).not.toContain("-C");
    expect(readFileSync(stdinFile, "utf8").startsWith("kırmızı")).toBe(true);
  });

  it("resume keeps write access (a real resume fell back to read-only)", async () => {
    const argsFile = join(dir, "args.json");
    env({ FAKE_MODE: "ok", FAKE_ARGS_FILE: argsFile });
    await adapter().resume("abc-123", "evet", { prompt: "", cwd: dir });
    const args: string[] = JSON.parse(readFileSync(argsFile, "utf8"));
    const i = args.indexOf('sandbox_mode="workspace-write"');
    expect(i).toBeGreaterThan(0);
    expect(args[i - 1]).toBe("-c");
    expect(i).toBeLessThan(args.indexOf("abc-123"));
  });
});
