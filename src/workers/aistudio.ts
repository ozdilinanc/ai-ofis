import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { ofisHome } from "../core/paths.js";
import { parseFinal } from "./protocol.js";
import { classifyError } from "./errors.js";
import type { RunRequest, RunResult, WorkerAdapter, WorkerError, WorkerInfo } from "./types.js";

// Optional worker: the Gemini API with the user's own AI Studio key (free tier or paid).
// It is a plain API: no file access, no commands. The router only gives it research and image work.
// The key never leaves the x-goog-api-key header: not in URLs, events, errors or logs.
const DEFAULT_BASE = "https://generativelanguage.googleapis.com";
const DEFAULT_TIMEOUT = 300_000;
const KEY_HINT = "API anahtarı yok (AI Studio'dan anahtar al; GEMINI_API_KEY ortam değişkenine ya da ~/.ai-ofis/gemini-api-key dosyasına koy)";
const NOTE = "Sadece API: proje dosyalarını göremez, gereken her şeyi görevin içine yaz. Ücretsiz katmanda gönderilen içerik Google tarafından kullanılabilir; gizli kod ya da kişisel veri gönderme.";
const SUFFIX = [
  "---",
  "Bu görevi bir ekip lideri (Claude) verdi. Dosyalara erişimin yok; sadece cevabını yaz.",
  "Bir karar gerekiyorsa son satıra `SORU: <soru>` yaz; lider cevaplayacak.",
].join("\n");

function defaultKey(): string | undefined {
  const env = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (env?.trim()) return env.trim();
  const f = join(ofisHome(), "gemini-api-key");
  try { return existsSync(f) ? readFileSync(f, "utf8").trim() || undefined : undefined; } catch { return undefined; }
}

const version = (name: string) => (/^gemini-([\d.]+)/.exec(name)?.[1] ?? "0").split(".").map(Number);
const newer = (a: string, b: string) => {
  const x = version(a), y = version(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};

type Content = { role: "user" | "model"; parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] };

export function makeAiStudioAdapter(opts: { baseUrl?: string; apiKey?: () => string | undefined } = {}): WorkerAdapter {
  const base = opts.baseUrl ?? DEFAULT_BASE;
  const key = opts.apiKey ?? defaultKey;
  const history = new Map<string, Content[]>();   // stateless API: conversations kept here for resume
  let imageModel: string | undefined;
  // Learned from real answers: models this key cannot use (retired, or "limit: 0" on its tier).
  // Waiting does not fix those, so they leave the list instead of getting a cooldown.
  const blocked = new Set<string>();
  let noImages = false;
  const NO_IMAGES = "bu anahtarın planında görsel üretimi yok (ücretsiz katmanda görsel kotası 0)";

  async function api(path: string, k: string, body?: unknown, timeoutMs = 30_000): Promise<{ status: number; json: any }> {
    const r = await fetch(`${base}${path}`, {
      method: body ? "POST" : "GET",
      headers: { "x-goog-api-key": k, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  }

  function toError(status: number, json: any): WorkerError {
    const e = json?.error ?? {};
    const retry = (e.details ?? []).map((d: any) => d?.retryDelay).find(Boolean) as string | undefined;
    const retryAfterSec = retry ? Math.ceil(parseFloat(retry)) : undefined;
    const message = `${status} ${e.status ?? ""} ${e.message ?? ""}`.trim();
    const invalidKey = (e.details ?? []).some((d: any) => d?.reason === "API_KEY_INVALID") || /api key not valid/i.test(e.message ?? "");
    if (status === 401 || status === 403 || invalidKey) return { kind: "auth", message };
    if (status === 404) return { kind: "bad_model", message };
    if (status === 429) return { kind: retryAfterSec ? "rate_limit" : "quota", message, retryAfterSec };
    return { ...classifyError(message), retryAfterSec };
  }

  async function turn(sessionId: string, contents: Content[], req: RunRequest): Promise<RunResult> {
    const t0 = Date.now();
    const done = (r: Omit<RunResult, "durationMs">): RunResult => ({ ...r, durationMs: Date.now() - t0 });
    const k = key();
    if (!k) return done({ ok: false, text: "", files: [], error: { kind: "auth", message: KEY_HINT } });

    let target: string | undefined;
    if (req.outputPath) {
      target = resolve(req.cwd, req.outputPath);
      const rel = relative(req.cwd, target);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) return done({ ok: false, text: "", files: [], error: { kind: "other", message: "görsel yolu projenin dışında" } });
    }
    if (target && noImages) return done({ ok: false, text: "", files: [], error: { kind: "bad_model", message: NO_IMAGES } });
    if (target && !imageModel) await self.detect().catch(() => undefined);   // learns the image model
    if (target && !imageModel) return done({ ok: false, text: "", files: [], error: { kind: "other", message: "bu anahtarla görsel modeli yok" } });
    const model = target ? imageModel : req.model;
    if (!model) return done({ ok: false, text: "", files: [], error: { kind: "bad_model", message: "model seçilmedi" } });

    let res: { status: number; json: any };
    try {
      res = await api(`/v1beta/models/${encodeURIComponent(model)}:generateContent`, k, {
        contents,
        ...(target ? { generationConfig: { responseModalities: ["TEXT", "IMAGE"] } } : {}),
      }, req.timeoutMs ?? DEFAULT_TIMEOUT);
    } catch (e: any) {
      const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError";
      return done({ ok: false, text: "", files: [], error: timedOut ? { kind: "timeout", message: "zaman aşımı" } : { kind: "other", message: `bağlantı hatası: ${e?.message ?? e}` } });
    }
    if (res.status !== 200) {
      const err = toError(res.status, res.json);
      const unusable = res.status === 404 || (res.status === 429 && /limit:\s*0\b/.test(res.json?.error?.message ?? ""));
      if (!unusable) return done({ ok: false, text: "", files: [], error: err });
      blocked.add(model);
      if (target) { noImages = true; imageModel = undefined; }
      return done({ ok: false, text: "", files: [], error: { kind: "bad_model", message: target ? NO_IMAGES : `${model} bu anahtarla kullanılamıyor: ${err.message.slice(0, 200)}` } });
    }

    const parts: Content["parts"] = res.json?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map(p => p.text ?? "").join("").trim();
    const files: string[] = [];
    const img = parts.find(p => p.inlineData?.data);
    if (target) {
      if (!img) return done({ ok: false, text: "", files: [], error: { kind: "other", message: `model görsel döndürmedi: ${text.slice(0, 200)}` } });
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, Buffer.from(img.inlineData!.data, "base64"));
      files.push(relative(req.cwd, target).split("\\").join("/"));
    }
    history.set(sessionId, [...contents, { role: "model", parts: [{ text }] }]);
    return done({ ok: true, sessionId, files, ...parseFinal(text || (files.length ? `Görsel kaydedildi: ${files[0]}` : "")) });
  }

  const self: WorkerAdapter = {
    id: "aistudio",
    async detect(): Promise<WorkerInfo> {
      const none = (reason: string): WorkerInfo => ({ id: "aistudio", available: false, reason, models: [], canGenerateImages: false, textOnly: true });
      const k = key();
      if (!k) return none(KEY_HINT);
      let res: { status: number; json: any };
      try { res = await api("/v1beta/models?pageSize=200", k); }
      catch (e: any) { return none(`Gemini API'ye ulaşılamadı: ${e?.message ?? e}`); }
      if (res.status !== 200) return none(`anahtar çalışmıyor: ${toError(res.status, res.json).message}`);
      const names: string[] = (res.json?.models ?? [])
        .filter((m: any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
        .map((m: any) => String(m.name).replace(/^models\//, ""))
        .filter((n: string) => !blocked.has(n));
      const best = (re: RegExp) => names.filter(n => re.test(n)).sort(newer)[0];
      const models = [best(/^gemini-[\d.]+-pro$/), best(/^gemini-[\d.]+-flash$/)].filter((m): m is string => !!m);
      imageModel = noImages ? undefined : best(/^gemini-[\d.]+-.*image/);
      if (!models.length && !imageModel) return none("anahtarla kullanılabilir Gemini modeli görünmüyor");
      return { id: "aistudio", available: true, models: models.length ? models : [imageModel!], canGenerateImages: !!imageModel, textOnly: true, note: NOTE };
    },
    run(req) {
      const id = randomUUID();
      return turn(id, [{ role: "user", parts: [{ text: `${req.prompt}\n\n${SUFFIX}` }] }], req);
    },
    resume(sessionId, answer, req) {
      const prev = history.get(sessionId);
      if (!prev) return Promise.resolve({ ok: false, text: "", files: [], durationMs: 0, error: { kind: "other", message: "konuşma bulunamadı (sunucu yeniden başlamış olabilir)" } });
      return turn(sessionId, [...prev, { role: "user", parts: [{ text: `${answer}\n\n${SUFFIX}` }] }], req);
    },
  };
  return self;
}

export const aiStudioAdapter = makeAiStudioAdapter();
