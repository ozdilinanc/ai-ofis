import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadState, recordScore } from "../../core/state.js";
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

export function registerGeriAl(server: McpServer, ctx: ToolContext) {
  server.registerTool("geri_al", {
    description: "Bir işçinin görevde yaptığı dosya değişikliklerini geri al (görev öncesi kayıt noktasına dön).",
    inputSchema: { gorev_id: z.string() },
  }, async a => {
    const t = loadState().tasks[a.gorev_id];
    if (!t) return reply("Görev bulunamadı.", { durum: "hata", hata: "görev yok" });
    try {
      const r = await restoreCheckpoint(t.cwd, a.gorev_id);
      ctx.emit({ kind: "checkpoint_restored", from: "claude", to: t.key, taskId: a.gorev_id, files: r.removed });
      return reply(`Görev ${a.gorev_id} öncesine dönüldü.`, { durum: "tamam", silinen: r.removed });
    } catch (e: any) {
      return reply(`Geri alınamadı: ${e?.message ?? e}`, { durum: "hata", hata: String(e?.message ?? e) });
    }
  });
}
