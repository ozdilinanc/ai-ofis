import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { freshHome } from "../helpers.js";
import { createServer } from "../../src/mcp/server.js";
import { readEvents } from "../../src/core/events.js";
import { loadState } from "../../src/core/state.js";
import { WORKER_SUFFIX } from "../../src/workers/protocol.js";
import type { RunRequest, RunResult, WorkerAdapter } from "../../src/workers/types.js";

type Beh = (req: RunRequest, kind: "run" | "resume", extra?: { sessionId: string; answer: string }) => Partial<RunResult> | Promise<Partial<RunResult>>;
function fake(id: string, beh: Beh, opts: { available?: boolean; images?: boolean; models?: string[]; textOnly?: boolean; note?: string; tiers?: Record<string, 1 | 2 | 3> } = {}) {
  const calls: { kind: string; req: RunRequest; sessionId?: string; answer?: string }[] = [];
  const a: WorkerAdapter & { calls: typeof calls } = {
    id, calls,
    async detect() { return { id, available: opts.available ?? true, models: opts.models ?? [], tiers: opts.tiers, textOnly: opts.textOnly, note: opts.note, canGenerateImages: opts.images ?? true, reason: opts.available === false ? "yok" : undefined }; },
    async run(req) { calls.push({ kind: "run", req }); return { ok: true, text: "", files: [], durationMs: 5, ...(await beh(req, "run")) }; },
    async resume(sessionId, answer, req) { calls.push({ kind: "resume", req, sessionId, answer }); return { ok: true, text: "", files: [], durationMs: 5, ...(await beh(req, "resume", { sessionId, answer })) }; },
  };
  return a;
}

let cwd: string;
beforeEach(() => {
  freshHome();
  cwd = mkdtempSync(join(tmpdir(), "mcp-proj-"));
  execFileSync("git", ["init", "-q"], { cwd });
  writeFileSync(join(cwd, "a.txt"), "A\n");
});

async function connect(adapters: WorkerAdapter[], rng = () => 0.99) {
  const server = createServer({ adapters, session: "s1", project: "proj", cwd, rng });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  const call = async (name: string, args: object = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    return JSON.parse(r.content[r.content.length - 1].text);
  };
  return { call, client };
}
const kinds = () => readEvents().map(e => e.kind);

describe("leader tools", () => {
  it("lists all tools", async () => {
    const { client } = await connect([]);
    const names = (await client.listTools()).tools.map(t => t.name).sort();
    expect(names).toEqual(["ekip_durumu", "geri_al", "gorev_ver", "gorsel_uret", "limit_ayarla", "puanla", "soruyu_cevapla", "toplanti"]);
  });

  it("limit_ayarla changes a worker's daily cap (shown by ekip_durumu)", async () => {
    const { call } = await connect([fake("codex", () => ({}))]);
    const r = await call("limit_ayarla", { isci: "codex", gunluk_cagri: 10 });
    expect(r.durum).toBe("tamam");
    expect(loadState().limits.dailyCalls.codex).toBe(10);
    expect((await call("ekip_durumu")).isciler[0].gunluk).toBe("0/10");
  });

  it("limit_ayarla changes the per-task call cap that asks the user", async () => {
    const { call } = await connect([fake("codex", () => ({ text: "ok" }))]);
    await call("limit_ayarla", { ust_gorev_siniri: 1 });
    await call("gorev_ver", { gorev: "1", gorev_turu: "code", ust_gorev: "site" });
    const r = await call("gorev_ver", { gorev: "2", gorev_turu: "code", ust_gorev: "site" });
    expect(r.needsUserApproval).toBe(true);
  });

  it("gorev_ver image → gemini (Nano Banana) first, prompt ends with suffix, events and stats", async () => {
    const codex = fake("codex", () => ({ text: "x" }));
    const gem = fake("gemini", () => ({ text: "resim hazır", files: ["robot.png"] }));
    const { call } = await connect([codex, gem]);
    const r = await call("gorev_ver", { gorev: "Robot çiz", gorev_turu: "image" });
    expect(r).toMatchObject({ durum: "bitti", isci: "gemini", ozet: "resim hazır", dosyalar: ["robot.png"] });
    expect(gem.calls[0].req.prompt.startsWith("Robot çiz")).toBe(true);
    expect(codex.calls).toHaveLength(0);
    expect(kinds()).toEqual(["task_assigned", "task_done"]);
    expect(loadState().stats.gemini.image!.runs).toBe(1);
    expect(loadState().daily.calls.gemini).toBe(1);
  });

  it("gorev_ver with isci but no model runs one of that worker's models", async () => {
    const codex = fake("codex", () => ({ text: "c" }), { models: ["c-1"] });
    const gem = fake("gemini", () => ({ text: "g" }), { models: ["g-pro", "g-flash"] });
    const { call } = await connect([codex, gem]);
    const r = await call("gorev_ver", { gorev: "Oku", gorev_turu: "research", isci: "gemini" });
    expect(r.isci).toMatch(/^gemini:g-/);
    expect(gem.calls[0].req.model).toMatch(/^g-/);
    expect(codex.calls).toHaveLength(0);
  });

  it("rate_limit → cooldown event, falls back to the other worker", async () => {
    const gem = fake("gemini", () => ({ ok: false, error: { kind: "rate_limit", message: "429" } }));
    const codex = fake("codex", () => ({ text: "codex yaptı" }));
    const { call } = await connect([codex, gem]);
    const r = await call("gorev_ver", { gorev: "Robot çiz", gorev_turu: "image" });
    expect(r).toMatchObject({ durum: "bitti", isci: "codex" });
    expect(kinds()).toEqual(["task_assigned", "worker_cooldown", "task_failed", "task_assigned", "task_done"]);
    expect(loadState().cooldownUntil.gemini).toBeDefined();
  });

  it("question flow: soru then soruyu_cevapla resumes the same session", async () => {
    const codex = fake("codex", (_r, kind) => kind === "run" ? { sessionId: "sid-1", text: "dur", question: "hangi renk?" } : { text: "kırmızı yaptım" });
    const { call } = await connect([codex]);
    const q = await call("gorev_ver", { gorev: "Robot çiz", gorev_turu: "image" });
    expect(q).toMatchObject({ durum: "soru", soru: "hangi renk?" });
    const a = await call("soruyu_cevapla", { gorev_id: q.gorev_id, cevap: "kırmızı" });
    expect(a).toMatchObject({ durum: "bitti", ozet: "kırmızı yaptım" });
    expect(codex.calls[1]).toMatchObject({ kind: "resume", sessionId: "sid-1", answer: "kırmızı" });
    expect(kinds()).toEqual(["task_assigned", "task_question", "task_answered", "task_done"]);
  });

  it("6th call under one parent needs user approval; approval lets it run", async () => {
    const codex = fake("codex", () => ({ text: "ok" }));
    const { call } = await connect([codex]);
    for (let i = 0; i < 5; i++) expect((await call("gorev_ver", { gorev: `iş ${i}`, gorev_turu: "code", ust_gorev: "P" })).durum).toBe("bitti");
    const r = await call("gorev_ver", { gorev: "iş 6", gorev_turu: "code", ust_gorev: "P" });
    expect(r).toMatchObject({ needsUserApproval: true });
    expect(codex.calls).toHaveLength(5);
    expect(kinds().at(-1)).toBe("needs_user");
    expect((await call("gorev_ver", { gorev: "iş 6", gorev_turu: "code", ust_gorev: "P", kullanici_onayladi: true })).durum).toBe("bitti");
  });

  it("gorsel_uret with no capable worker → elle with a prompt", async () => {
    const { call } = await connect([fake("codex", () => ({}), { available: false }), fake("gemini", () => ({}), { images: false })]);
    const r = await call("gorsel_uret", { aciklama: "sevimli robot", hedef_yol: "assets/robot.png" });
    expect(r.durum).toBe("elle");
    expect(r.prompt).toContain("sevimli robot");
    expect(kinds()).toEqual(["needs_user"]);
  });

  it("gorsel_uret tells the worker the target path", async () => {
    const codex = fake("codex", () => ({ text: "kaydettim", files: ["assets/robot.png"] }));
    const { call } = await connect([codex]);
    const r = await call("gorsel_uret", { aciklama: "sevimli robot", hedef_yol: "assets/robot.png" });
    expect(r.durum).toBe("bitti");
    expect(codex.calls[0].req.prompt).toContain("assets/robot.png");
  });

  it("toplanti lets participants read project files but not change them", async () => {
    const ws = ["w1", "w2"].map(id => fake(id, () => ({ text: "görüş" })));
    const { call } = await connect(ws);
    await call("toplanti", { soru: "README yeterli mi?" });
    const p = ws[0].calls[0].req.prompt;
    expect(p).toContain("okuyabilirsin");
    expect(p).toContain("değiştirme");
    expect(p).not.toContain("komut çalıştırma");
  });

  it("gorsel_uret hands the target path to the worker as outputPath", async () => {
    const codex = fake("codex", () => ({ text: "kaydettim", files: ["assets/robot.png"] }));
    const { call } = await connect([codex]);
    await call("gorsel_uret", { aciklama: "sevimli robot", hedef_yol: "assets/robot.png" });
    expect(codex.calls[0].req.outputPath).toBe("assets/robot.png");
  });

  it("asking the text-only API worker for file work explains why not", async () => {
    const api = fake("aistudio", () => ({ text: "x" }), { models: ["g"], textOnly: true });
    const { call } = await connect([api]);
    const r = await call("gorev_ver", { gorev: "kodu düzelt", gorev_turu: "code", isci: "aistudio" });
    expect(r.durum).toBe("isci_yok");
    expect(r.hata).toContain("dosya");
    expect(api.calls).toHaveLength(0);
  });

  it("toplanti leaves the text-only API worker out unless the leader names it", async () => {
    const w1 = fake("w1", () => ({ text: "a" })), w2 = fake("w2", () => ({ text: "b" }));
    const api = fake("aistudio", () => ({ text: "c" }), { models: ["g"], textOnly: true });
    const { call } = await connect([w1, w2, api]);
    expect((await call("toplanti", { soru: "README yeterli mi?" })).katilimcilar).not.toContain("aistudio:g");
    expect((await call("toplanti", { soru: "Genel bir soru", katilimcilar: ["w1", "aistudio"] })).katilimcilar).toContain("aistudio:g");
  });

  it("ekip_durumu passes on a worker's note and marks text-only workers", async () => {
    const api = fake("aistudio", () => ({}), { models: ["g"], textOnly: true, note: "gizli kod gönderme" });
    const { call } = await connect([api]);
    const r = await call("ekip_durumu");
    expect(r.isciler[0]).toMatchObject({ anahtar: "aistudio:g", sadece_metin: true, not: "gizli kod gönderme" });
  });

  it("ekip_durumu shows each model's cost class; gorev_ver large picks the premium model, normal the standard one", async () => {
    const cx = fake("codex", () => ({ text: "ok" }), { models: ["astra", "sol"], tiers: { astra: 3, sol: 2 } });
    const { call } = await connect([cx]);
    const rows = (await call("ekip_durumu")).isciler;
    expect(rows.map((r: any) => r.maliyet)).toEqual(["güçlü (pahalı)", "standart"]);
    await call("gorev_ver", { gorev: "zor iş", gorev_turu: "code", boyut: "large" });
    await call("gorev_ver", { gorev: "günlük iş", gorev_turu: "code" });
    expect(cx.calls.map(c => c.req.model)).toEqual(["astra", "sol"]);
  });

  it("toplanti: max 3 participants, 2 rounds, round 2 sees others", async () => {
    const mk = (id: string) => fake(id, req => ({ text: `${id} der ki: ${req.prompt.includes("Diğerlerinin cevapları") ? "revize" : "ilk"}` }));
    const ws = ["w1", "w2", "w3", "w4"].map(mk);
    const { call } = await connect(ws);
    const r = await call("toplanti", { soru: "Hangi framework?", tur: 2 });
    expect(r.katilimcilar).toHaveLength(3);
    expect(readEvents().filter(e => e.kind === "meeting_turn")).toHaveLength(6);
    const used = ws.filter(w => w.calls.length);
    expect(used).toHaveLength(3);
    const r2 = used[0].calls[1].req.prompt;
    expect(r2).toContain("Diğerlerinin cevapları");
    expect(r2).toContain(`${used[1].id} der ki: ilk`);
    expect(r2.split("Diğerlerinin cevapları")[1]).not.toContain(`${used[0].id} der ki: ilk`);
    expect(kinds()[0]).toBe("meeting_start");
    expect(kinds().at(-1)).toBe("meeting_end");
  });

  it("puanla records the score", async () => {
    const { call } = await connect([fake("codex", () => ({ text: "ok" }))]);
    const r = await call("gorev_ver", { gorev: "x", gorev_turu: "code" });
    await call("puanla", { gorev_id: r.gorev_id, puan: 4 });
    expect(loadState().stats.codex.code).toMatchObject({ scored: 1, scoreSum: 4 });
    expect(kinds().at(-1)).toBe("task_scored");
  });

  it("geri_al restores what the worker changed", async () => {
    const codex = fake("codex", req => { writeFileSync(join(req.cwd, "a.txt"), "bozuldu\n"); return { text: "değiştirdim" }; });
    const { call } = await connect([codex]);
    const r = await call("gorev_ver", { gorev: "x", gorev_turu: "code" });
    expect(readFileSync(join(cwd, "a.txt"), "utf8")).toBe("bozuldu\n");
    await call("geri_al", { gorev_id: r.gorev_id });
    expect(readFileSync(join(cwd, "a.txt"), "utf8")).toBe("A\n");
    expect(kinds().at(-1)).toBe("checkpoint_restored");
  });

  it("geri_al also undoes what a failed first attempt left behind (one undo point per task)", async () => {
    const codex = fake("codex", req => { writeFileSync(join(req.cwd, "yarim.txt"), "yarım\n"); return { ok: false, error: { kind: "rate_limit", message: "429" } }; });
    const gem = fake("gemini", () => ({ text: "bitti" }));
    const { call } = await connect([codex, gem]);
    const r = await call("gorev_ver", { gorev: "x", gorev_turu: "image" });
    expect(r.isci).toBe("gemini");
    await call("geri_al", { gorev_id: r.gorev_id });
    expect(existsSync(join(cwd, "yarim.txt"))).toBe(false);
  });

  it("geri_al keeps the leader's later edits to other files", async () => {
    const codex = fake("codex", req => { writeFileSync(join(req.cwd, "a.txt"), "işçi\n"); return { text: "tamam" }; });
    const { call } = await connect([codex]);
    const r = await call("gorev_ver", { gorev: "x", gorev_turu: "code" });
    writeFileSync(join(cwd, "lider.txt"), "lider ekledi\n");
    const g = await call("geri_al", { gorev_id: r.gorev_id });
    expect(readFileSync(join(cwd, "a.txt"), "utf8")).toBe("A\n");
    expect(readFileSync(join(cwd, "lider.txt"), "utf8")).toBe("lider ekledi\n");
    expect(g.atlanan).toEqual([]);
  });

  it("ekip_durumu reports availability and emits worker_status", async () => {
    const { call } = await connect([fake("codex", () => ({})), fake("gemini", () => ({}), { available: false })]);
    const r = await call("ekip_durumu");
    expect(r.isciler.map((i: any) => [i.anahtar, i.durum])).toEqual([["codex", "müsait"], ["gemini", "yok: yok"]]);
    expect(kinds()).toEqual(["worker_status", "worker_status", "worker_status"]);
  });

  it("ekip_durumu ends with a roster event listing every current worker key", async () => {
    const { call } = await connect([fake("codex", () => ({}), { models: ["c-1", "c-2"] }), fake("gemini", () => ({}), { available: false })]);
    await call("ekip_durumu");
    const last = readEvents().at(-1)!;
    expect(last).toMatchObject({ kind: "worker_status", from: "claude", meta: { roster: ["codex:c-1", "codex:c-2", "gemini"] } });
  });

  it("long summaries are truncated to 1500 chars", async () => {
    const { call } = await connect([fake("codex", () => ({ text: "y".repeat(5000) }))]);
    const r = await call("gorev_ver", { gorev: "x", gorev_turu: "code" });
    expect(r.ozet.length).toBeLessThanOrEqual(1500);
  });
});
