import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadState } from "../../core/state.js";
import { sealCheckpoint } from "../../core/checkpoint.js";
import { clip, reply, type Job, type ToolContext } from "../context.js";
import { runTask, settle, type TaskOutcome } from "../run-task.js";

export const TASK_TYPES = ["image", "code", "review", "long_read", "research", "writing", "other"] as const;

export function describeOutcome(o: TaskOutcome): string {
  if ("needsUserApproval" in o) return o.mesaj;
  switch (o.durum) {
    case "bitti": return `${o.isci} bitirdi (${Math.round(o.sure_ms / 1000)} sn). Sonucu puanla ile değerlendir.`;
    case "soru": return `${o.isci} bir soru soruyor: ${o.soru}. Cevabı biliyorsan soruyu_cevapla ile ver, bilmiyorsan kullanıcıya sor.`;
    case "hata": return `Görev başarısız: ${o.hata}`;
    case "isci_yok": return o.hata;
    case "manual": return "Bu iş için uygun işçi yok.";
  }
}

export function registerGorevVer(server: McpServer, ctx: ToolContext) {
  server.registerTool("gorev_ver", {
    description: "Bir işi ekipteki bir işçiye (Codex, Gemini…) ver. İşçi belirtmezsen sistem öğrenilmiş puanlara ve limitlere göre seçer. Ağır okuma/üretim işlerini kendin yapmak yerine buraya ver; sana kısa özet döner.",
    inputSchema: {
      gorev: z.string().describe("İşçiye verilecek görev, net ve bağımsız anlaşılır şekilde"),
      gorev_turu: z.enum(TASK_TYPES),
      boyut: z.enum(["small", "normal", "large"]).optional().describe("İşin ağırlığı; model maliyetini belirler. small: kolay/kısa iş, ekonomik model (yeni modeller de denenir). normal (varsayılan): günlük iş, standart model. large: gerçekten zor/büyük iş, güçlü ve pahalı model. Emin değilsen normal."),
      isci: z.string().optional().describe("Belirli bir işçi istiyorsan: codex, gemini"),
      model: z.string().optional(),
      ust_gorev: z.string().optional().describe("Aynı büyük işin parçalarını gruplamak için kısa bir ad"),
      kullanici_onayladi: z.boolean().optional().describe("Kullanıcı ek çağrılara onay verdiyse true"),
      bekle: z.boolean().optional().describe("false: iş arka planda başlar, araç hemen döner (gorev_id ile); sonucu gorev_sonuclari ile alırsın. Birbirinden bağımsız birden çok işi aynı anda dağıtmak için kullan. Varsayılan true: işçi bitene kadar bekler."),
    },
  }, async a => {
    const input = { prompt: a.gorev, title: a.gorev, type: a.gorev_turu, size: a.boyut, worker: a.isci, model: a.model, parent: a.ust_gorev, approved: a.kullanici_onayladi };
    if (a.bekle === false) {
      const id = randomUUID().slice(0, 8);
      const job: Job = { id, title: clip(a.gorev, 120), started: Date.now(), done: false, delivered: false, promise: Promise.resolve() };
      job.promise = runTask(ctx, { ...input, id })
        .catch((e: any): TaskOutcome => ({ durum: "hata", gorev_id: id, hata: String(e?.message ?? e) }))
        .then(o => { job.outcome = { gorev_id: id, baslik: job.title, ...o }; job.note = describeOutcome(o); job.done = true; });
      ctx.jobs.set(id, job);
      return reply(`Görev arka planda başladı (${id}). Başka işler verebilir ya da kendi işine bakabilirsin; sonucu gorev_sonuclari ile al.`, { durum: "calisiyor", gorev_id: id });
    }
    const o = await runTask(ctx, input);
    return reply(describeOutcome(o), o as Record<string, unknown>);
  });

  server.registerTool("gorev_sonuclari", {
    description: "Arka planda (bekle: false) verdiğin görevlerin sonuçlarını al. Biten görevler bir kez döner; hâlâ çalışanlar ayrı listelenir. Varsayılan olarak en az biri bitene kadar bekler (bekle_sn kadar).",
    inputSchema: {
      gorev_idler: z.array(z.string()).optional().describe("Yalnızca bu görevler; vermezsen henüz sonucu alınmamış hepsi"),
      bekle_sn: z.number().min(0).max(600).optional().describe("Hiçbiri bitmemişse en fazla kaç saniye beklensin (varsayılan 120, 0 = hiç bekleme)"),
      hepsini_bekle: z.boolean().optional().describe("true: tek biri değil, hepsi bitene kadar bekle"),
    },
  }, async a => {
    const targets = [...ctx.jobs.values()].filter(j => !j.delivered && (!a.gorev_idler || a.gorev_idler.includes(j.id)));
    const waitMs = (a.bekle_sn ?? 120) * 1000;
    const pending = targets.filter(j => !j.done);
    if (pending.length && waitMs > 0 && (a.hepsini_bekle || pending.length === targets.length)) {
      const all = a.hepsini_bekle ? Promise.all(pending.map(j => j.promise)) : Promise.race(pending.map(j => j.promise));
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([all, new Promise(r => { timer = setTimeout(r, waitMs); })]);
      clearTimeout(timer);
    }
    const tasks = loadState().tasks;
    const finished = targets.filter(j => j.done);
    finished.forEach(j => (j.delivered = true));
    const bitenler = finished.map(j => j.outcome!);
    const devam_edenler = targets.filter(j => !j.done).map(j => ({
      gorev_id: j.id, baslik: j.title, isci: tasks[j.id]?.key ?? "başlıyor (işçi seçiliyor ya da sırada bekliyor)", sure_sn: Math.round((Date.now() - j.started) / 1000),
    }));
    const text = [
      finished.length ? `Biten ${finished.length} görev:\n${finished.map(j => `• ${j.id} ${j.title}: ${j.note}`).join("\n")}` : "Yeni biten görev yok.",
      devam_edenler.length ? `Süren ${devam_edenler.length} görev: ${devam_edenler.map(d => `${d.gorev_id} (${d.isci}, ${d.sure_sn} sn)`).join(", ")}` : "",
    ].filter(Boolean).join("\n");
    return reply(text, { bitenler, devam_edenler });
  });

  server.registerTool("soruyu_cevapla", {
    description: "Bir işçinin sorduğu soruyu cevapla; işçi aynı oturumdan devam eder.",
    inputSchema: { gorev_id: z.string(), cevap: z.string() },
  }, async a => {
    const t = loadState().tasks[a.gorev_id];
    if (!t?.sessionId) return reply("Bu görev bulunamadı ya da devam ettirilemiyor.", { durum: "hata", hata: "görev yok" });
    const worker = t.key.split(":")[0];
    const adapter = ctx.adapter(worker);
    if (!adapter) return reply(`${worker} işçisi yok.`, { durum: "hata", hata: "işçi yok" });
    ctx.emit({ kind: "task_answered", from: "claude", to: t.key, taskId: a.gorev_id, text: clip(a.cevap, 200) });
    ctx.busy.add(t.key);
    let r;
    try { r = await adapter.resume(t.sessionId, a.cevap, { prompt: "", cwd: t.cwd, model: t.key.split(":")[1] }); }
    finally { ctx.busy.delete(t.key); }
    await sealCheckpoint(t.cwd, a.gorev_id).catch(() => {});
    const o: TaskOutcome = settle(ctx, a.gorev_id, { worker, key: t.key }, t.type, r, true)
      ?? { durum: "hata", gorev_id: a.gorev_id, isci: t.key, hata: r.error?.message ?? "hata" };
    return reply(describeOutcome(o), o as Record<string, unknown>);
  });
}
