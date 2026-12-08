import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { reply, type ToolContext } from "../context.js";
import { runTask } from "../run-task.js";
import { describeOutcome } from "./gorev-ver.js";

export function registerGorselUret(server: McpServer, ctx: ToolContext) {
  server.registerTool("gorsel_uret", {
    description: "Görsel üret ve projeye kaydet. Görsel gereken her durumda kendiliğinden kullan; görsel üretebilen işçiyi sistem seçer.",
    inputSchema: {
      aciklama: z.string().describe("Görselin ayrıntılı tarifi"),
      hedef_yol: z.string().describe("Projeye göre kaydedilecek yol, ör. assets/logo.png"),
      ust_gorev: z.string().optional(),
    },
  }, async a => {
    const prompt = `Şu görseli üret ve tam olarak şu yola kaydet: ${a.hedef_yol}\n(Klasör yoksa oluştur.)\n\nTarif: ${a.aciklama}`;
    const o = await runTask(ctx, { prompt, title: `Görsel: ${a.aciklama}`, type: "image", parent: a.ust_gorev, outputPath: a.hedef_yol });
    if ("durum" in o && o.durum === "manual") {
      ctx.emit({ kind: "needs_user", from: "claude", text: `Görsel elle üretilmeli: ${a.hedef_yol}` });
      const p = `${a.aciklama}`;
      return reply(`Görsel üretebilen işçi yok. Kullanıcıdan bu prompt ile görseli üretip ${a.hedef_yol} yoluna koymasını iste.`, { durum: "elle", prompt: p, hedef_yol: a.hedef_yol });
    }
    return reply(describeOutcome(o), o as Record<string, unknown>);
  });
}
