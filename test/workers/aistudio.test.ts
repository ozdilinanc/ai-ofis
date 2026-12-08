import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshHome } from "../helpers.js";
import { makeAiStudioAdapter } from "../../src/workers/aistudio.js";

// A fake Gemini API (generativelanguage.googleapis.com) that records what it was sent.
const KEY = "test-key-123";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
interface Seen { method: string; url: string; key?: string; body?: any }
let server: Server, base: string, seen: Seen[], reply: (s: Seen) => { status?: number; json: unknown };
let cwd: string;

beforeEach(async () => {
  freshHome();
  delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY;
  cwd = mkdtempSync(join(tmpdir(), "aist-"));
  seen = [];
  reply = s => s.url.startsWith("/v1beta/models?")
    ? { json: { models: [
        { name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-4-flash", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-4-pro", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-3-pro", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-4-flash-image", supportedGenerationMethods: ["generateContent"] },
        { name: "models/text-embedding-005", supportedGenerationMethods: ["embedContent"] },
      ] } }
    : { json: { candidates: [{ content: { role: "model", parts: [{ text: "cevap burada" }] } }] } };
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", d => (raw += d));
    req.on("end", () => {
      const s: Seen = { method: req.method!, url: req.url!, key: req.headers["x-goog-api-key"] as string, body: raw ? JSON.parse(raw) : undefined };
      seen.push(s);
      const r = reply(s);
      res.writeHead(r.status ?? 200, { "content-type": "application/json" }).end(JSON.stringify(r.json));
    });
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterEach(() => new Promise<void>(r => server.close(() => r())));

const adapter = (key: string | null = KEY) => makeAiStudioAdapter({ baseUrl: base, apiKey: () => key ?? undefined });
const gen = () => seen.filter(s => s.url.includes(":generateContent"));

describe("AI Studio adapter (Gemini API key)", () => {
  it("detect: no key → unavailable, says where to put it", async () => {
    const i = await adapter(null).detect();
    expect(i.available).toBe(false);
    expect(i.reason).toContain("GEMINI_API_KEY");
    expect(seen).toHaveLength(0);
  });

  it("detect: newest pro and flash as models, image model found, text-only, key only in the header", async () => {
    const i = await adapter().detect();
    expect(i).toMatchObject({ id: "aistudio", available: true, models: ["gemini-4-pro", "gemini-4-flash"], canGenerateImages: true, textOnly: true });
    expect(seen[0].key).toBe(KEY);
    expect(seen.every(s => !s.url.includes(KEY))).toBe(true);
  });

  it("detect: reads the key from ~/.ai-ofis/gemini-api-key when the env var is missing", async () => {
    const home = freshHome();
    writeFileSync(join(home, "gemini-api-key"), `  ${KEY}\n`);
    const i = await makeAiStudioAdapter({ baseUrl: base }).detect();
    expect(i.available).toBe(true);
    expect(seen[0].key).toBe(KEY);
  });

  it("run: sends the task with a no-file-access note to the chosen model and returns its text", async () => {
    const r = await adapter().run({ prompt: "Kısa bir slogan yaz", cwd, model: "gemini-4-flash" });
    expect(r).toMatchObject({ ok: true, text: "cevap burada", files: [] });
    expect(r.sessionId).toBeTruthy();
    expect(gen()[0].url).toContain("/v1beta/models/gemini-4-flash:generateContent");
    const sent = gen()[0].body.contents[0].parts[0].text as string;
    expect(sent.startsWith("Kısa bir slogan yaz")).toBe(true);
    expect(sent).toContain("Dosyalara erişimin yok");
  });

  it("run: SORU line becomes a question; resume sends the earlier turns plus the answer", async () => {
    reply = () => ({ json: { candidates: [{ content: { role: "model", parts: [{ text: "Bir karar lazım.\nSORU: hangi ton?" }] } }] } });
    const a = await adapter().run({ prompt: "Slogan", cwd, model: "gemini-4-flash" });
    expect(a.question).toBe("hangi ton?");
    reply = () => ({ json: { candidates: [{ content: { role: "model", parts: [{ text: "Neşeli slogan" }] } }] } });
    const ad = adapter();
    const first = await ad.run({ prompt: "Slogan", cwd, model: "gemini-4-flash" });
    const b = await ad.resume(first.sessionId!, "neşeli", { prompt: "", cwd, model: "gemini-4-flash" });
    expect(b).toMatchObject({ ok: true, text: "Neşeli slogan" });
    const contents = gen().at(-1)!.body.contents;
    expect(contents.map((c: any) => c.role)).toEqual(["user", "model", "user"]);
    expect(contents[2].parts[0].text.startsWith("neşeli")).toBe(true);
  });

  it("run with outputPath: asks the image model for an image and writes it into the project", async () => {
    reply = s => s.url.startsWith("/v1beta/models?") ? { json: { models: [{ name: "models/gemini-4-flash-image", supportedGenerationMethods: ["generateContent"] }] } }
      : { json: { candidates: [{ content: { parts: [{ text: "işte" }, { inlineData: { mimeType: "image/png", data: PNG.toString("base64") } }] } }] } };
    const r = await adapter().run({ prompt: "sevimli robot", cwd, model: "gemini-4-flash", outputPath: "assets/robot.png" });
    expect(r).toMatchObject({ ok: true, files: ["assets/robot.png"] });
    expect(readFileSync(join(cwd, "assets", "robot.png"))).toEqual(PNG);
    expect(gen()[0].url).toContain("/models/gemini-4-flash-image:generateContent");
    expect(gen()[0].body.generationConfig.responseModalities).toContain("IMAGE");
  });

  it("run with outputPath outside the project → refused, nothing sent", async () => {
    const r = await adapter().run({ prompt: "x", cwd, model: "gemini-4-flash", outputPath: "../disari.png" });
    expect(r.ok).toBe(false);
    expect(gen()).toHaveLength(0);
  });

  it.each([
    [429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for metric", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "30s" }] } }, "rate_limit", 30],
    [400, { error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key.", details: [{ reason: "API_KEY_INVALID" }] } }, "auth", undefined],
    [403, { error: { code: 403, status: "PERMISSION_DENIED", message: "denied" } }, "auth", undefined],
    [404, { error: { code: 404, status: "NOT_FOUND", message: "models/gemini-9 is not found" } }, "bad_model", undefined],
  ])("errors: HTTP %i → %s", async (status, json, kind, retry) => {
    reply = () => ({ status, json });
    const r = await adapter().run({ prompt: "x", cwd, model: "gemini-4-flash" });
    expect(r.ok).toBe(false);
    expect(r.error!.kind).toBe(kind);
    expect(r.error!.retryAfterSec).toBe(retry);
    expect(r.error!.message).not.toContain(KEY);
  });
});

// Real free-tier behaviour (seen with a real key): old models 404 "no longer available to new users",
// and models the tier does not include answer 429 with "limit: 0" and a retryDelay of many hours.
const zeroQuota = (model: string) => ({ status: 429, json: { error: { code: 429, status: "RESOURCE_EXHAUSTED",
  message: `You exceeded your current quota.\n* Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: ${model}`,
  details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "44517s" }] } } });
const listOrAnswer = (s: Seen, onGen: (s: Seen) => { status?: number; json: unknown } | undefined) => {
  if (s.url.startsWith("/v1beta/models?")) return { json: { models: [
    { name: "models/gemini-4-flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-4-pro", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-4-flash-image", supportedGenerationMethods: ["generateContent"] },
  ] } };
  return onGen(s) ?? { json: { candidates: [{ content: { role: "model", parts: [{ text: "ok" }] } }] } };
};

describe("AI Studio adapter: models the key cannot use", () => {
  it("a model that is no longer available is dropped from the list", async () => {
    reply = s => listOrAnswer(s, s => s.url.includes("gemini-4-pro") ? { status: 404, json: { error: { code: 404, status: "NOT_FOUND", message: "This model models/gemini-4-pro is no longer available to new users." } } } : undefined);
    const a = adapter();
    await a.detect();
    const r = await a.run({ prompt: "x", cwd, model: "gemini-4-pro" });
    expect(r.error!.kind).toBe("bad_model");
    expect((await a.detect()).models).toEqual(["gemini-4-flash"]);
  });

  it("limit: 0 on a text model is not a timed wait: the model is dropped", async () => {
    reply = s => listOrAnswer(s, s => s.url.includes("gemini-4-pro") ? zeroQuota("gemini-4-pro") : undefined);
    const a = adapter();
    await a.detect();
    const r = await a.run({ prompt: "x", cwd, model: "gemini-4-pro" });
    expect(r.error!.kind).toBe("bad_model");
    expect(r.error!.retryAfterSec).toBeUndefined();
    expect((await a.detect()).models).toEqual(["gemini-4-flash"]);
  });

  it("limit: 0 on the image model turns image work off and says the plan has no images", async () => {
    reply = s => listOrAnswer(s, s => s.url.includes("image") ? zeroQuota("gemini-4-flash-image") : undefined);
    const a = adapter();
    await a.detect();
    const r = await a.run({ prompt: "robot", cwd, outputPath: "r.png" });
    expect(r.ok).toBe(false);
    expect(r.error!.message).toContain("görsel");
    const i = await a.detect();
    expect(i.canGenerateImages).toBe(false);
    expect(i.available).toBe(true);
    const again = await a.run({ prompt: "robot", cwd, outputPath: "r.png" });
    expect(again.error!.message).toContain("görsel");
    expect(gen().filter(s => s.url.includes("image"))).toHaveLength(1);
  });
});
