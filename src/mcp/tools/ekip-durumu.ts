import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadState, localDate, type TaskType } from "../../core/state.js";
import { isCooling, minutesLeft } from "../../router/limits.js";
import { keyOf } from "../../router/router.js";
import { reply, type ToolContext } from "../context.js";

export function registerEkipDurumu(server: McpServer, ctx: ToolContext) {
  server.registerTool("ekip_durumu", {
    description: "Ekibin durumu: hangi işçiler ve modeller kullanılabilir, kim dinleniyor, günlük kota, hangi işte ne kadar iyi oldukları. Oturum başında ve iş dağıtmadan önce çağır.",
    inputSchema: {},
  }, async () => {
    const s = loadState(), now = ctx.now();
    const calls = s.daily.date === localDate(now) ? s.daily.calls : {};
    const rows = (await ctx.detect()).flatMap(i => (i.models.length ? i.models.slice(0, 4) : [undefined]).map(m => {
      const key = keyOf(i.id, m);
      const durum = !i.available ? `yok: ${i.reason ?? "bilinmiyor"}`
        : isCooling(s, key, now) ? `dinleniyor (${minutesLeft(s, key, now)} dk)`
        : ctx.busy.has(key) ? "çalışıyor" : "müsait";
      const best = Object.entries(s.stats[key] ?? {})
        .filter(([, st]) => st && st.scored > 0)
        .map(([t, st]) => ({ tur: t as TaskType, ort: +(st!.scoreSum / st!.scored).toFixed(1), is: st!.runs }))
        .sort((a, b) => b.ort - a.ort).slice(0, 3);
      ctx.emit({ kind: "worker_status", from: key, text: durum, meta: { available: i.available, images: i.canGenerateImages, until: s.cooldownUntil[key] } });
      return { anahtar: key, isci: i.id, model: m ?? null, durum, gorsel: i.canGenerateImages, sadece_metin: !!i.textOnly, ...(m && i.tiers?.[m] ? { maliyet: ({ 1: "ekonomik", 2: "standart", 3: "güçlü (pahalı)" } as const)[i.tiers[m]] } : {}), ...(i.note ? { not: i.note } : {}), gunluk: `${calls[i.id] ?? 0}/${s.limits.dailyCalls[i.id] ?? "?"}`, iyi_oldugu: best };
    }));
    ctx.emit({ kind: "worker_status", from: "claude", text: "ekip", meta: { roster: rows.map(r => r.anahtar) } });
    const text = rows.map(r => `• ${r.anahtar}${"maliyet" in r ? ` (${r.maliyet})` : ""}: ${r.durum}, bugün ${r.gunluk}`).join("\n") || "Hiç işçi yok.";
    return reply(text, { isciler: rows });
  });
}
