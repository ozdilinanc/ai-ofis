import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadState } from "../../core/state.js";
import { sealCheckpoint } from "../../core/checkpoint.js";
import { clip, reply, type ToolContext } from "../context.js";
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
    },
  }, async a => {
    const o = await runTask(ctx, { prompt: a.gorev, title: a.gorev, type: a.gorev_turu, size: a.boyut, worker: a.isci, model: a.model, parent: a.ust_gorev, approved: a.kullanici_onayladi });
    return reply(describeOutcome(o), o as Record<string, unknown>);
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
