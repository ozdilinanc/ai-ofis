import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadState, recordScore, updateState } from "../../core/state.js";
import { restoreCheckpoint } from "../../core/checkpoint.js";
import { reply, type ToolContext } from "../context.js";

export function registerPuanla(server: McpServer, ctx: ToolContext) {
  server.registerTool("puanla", {
    description: "Biten bir görevin sonucunu 1-5 arası dürüstçe puanla. Sistem kimin neyde iyi olduğunu bu puanlardan öğrenir.",
    inputSchema: { gorev_id: z.string(), puan: z.number().int().min(1).max(5), not: z.string().optional() },
  }, async a => {
    const t = loadState().tasks[a.gorev_id];
    if (!t) return reply("Görev bulunamadı.", { durum: "hata", hata: "görev yok" });
    recordScore(t.key, t.type, a.puan);
    ctx.emit({ kind: "task_scored", from: "claude", to: t.key, taskId: a.gorev_id, score: a.puan, text: a.not });
    return reply(`${t.key} için ${a.puan}/5 kaydedildi.`, { durum: "tamam" });
  });
}

export function registerLimitAyarla(server: McpServer, _ctx: ToolContext) {
  server.registerTool("limit_ayarla", {
    description: "Kullanıcı sınırları değiştirmek isterse kullan: bir işçinin günlük çağrı sınırı ya da bir üst görevde kullanıcıya sormadan yapılabilecek işçi çağrısı sayısı. Kendi kararınla değiştirme.",
    inputSchema: {
      isci: z.string().optional().describe("codex, gemini…; gunluk_cagri ile birlikte"),
      gunluk_cagri: z.number().int().min(1).max(10_000).optional(),
      ust_gorev_siniri: z.number().int().min(1).max(100).optional(),
    },
  }, async a => {
    if (a.gunluk_cagri !== undefined && !a.isci) return reply("Günlük sınır için işçi adı gerekli.", { durum: "hata", hata: "isci eksik" });
    if (a.gunluk_cagri === undefined && a.ust_gorev_siniri === undefined) return reply("Değiştirilecek bir sınır verilmedi.", { durum: "hata", hata: "sınır yok" });
    const s = updateState(st => {
      if (a.isci && a.gunluk_cagri !== undefined) st.limits.dailyCalls[a.isci] = a.gunluk_cagri;
      if (a.ust_gorev_siniri !== undefined) st.limits.parentCalls = a.ust_gorev_siniri;
    });
    return reply("Sınırlar güncellendi.", { durum: "tamam", gunluk: s.limits.dailyCalls, ust_gorev_siniri: s.limits.parentCalls ?? 5 });
  });
}

export function registerGeriAl(server: McpServer, ctx: ToolContext) {
  server.registerTool("geri_al", {
    description: "Bir işçinin görevde yaptığı dosya değişikliklerini geri al. Yalnızca işçinin değiştirdiği dosyalar eski haline döner; işçiden sonra senin ya da kullanıcının yeniden değiştirdiği dosyalara dokunulmaz (atlanan listesinde döner).",
    inputSchema: { gorev_id: z.string() },
  }, async a => {
    const t = loadState().tasks[a.gorev_id];
    if (!t) return reply("Görev bulunamadı.", { durum: "hata", hata: "görev yok" });
    try {
      const r = await restoreCheckpoint(t.cwd, a.gorev_id);
      ctx.emit({ kind: "checkpoint_restored", from: "claude", to: t.key, taskId: a.gorev_id, files: r.removed });
      const note = r.skipped.length ? ` İşçiden sonra yeniden değişen ${r.skipped.length} dosyaya dokunulmadı.` : "";
      return reply(`Görev ${a.gorev_id} geri alındı: ${r.restored.length} dosya eski haline döndü, ${r.removed.length} dosya silindi.${note}`,
        { durum: "tamam", geri_donen: r.restored, silinen: r.removed, atlanan: r.skipped });
    } catch (e: any) {
      return reply(`Geri alınamadı: ${e?.message ?? e}`, { durum: "hata", hata: String(e?.message ?? e) });
    }
  });
}
