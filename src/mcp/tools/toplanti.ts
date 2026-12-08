import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { countCall, loadState, recordRun } from "../../core/state.js";
import { choose } from "../../router/router.js";
import { clip, reply, type ToolContext } from "../context.js";

const MAX_PEOPLE = 3, MAX_ROUNDS = 2;
const READ_ONLY = "Bu bir toplantı: projedeki dosyaları okuyabilirsin (okumak için komut da çalıştırabilirsin), ama hiçbir dosyayı değiştirme, oluşturma ya da silme. Sadece görüşünü yaz.";

export function registerToplanti(server: McpServer, ctx: ToolContext) {
  server.registerTool("toplanti", {
    description: "Görüşlerin ayrışabileceği bir karar için toplantı yap: aynı soruyu birden fazla işçiye sor, ikinci turda birbirlerinin cevaplarını eleştirip düzeltsinler. Kararı sen verirsin. En fazla 3 kişi, 2 tur.",
    inputSchema: {
      soru: z.string(),
      katilimcilar: z.array(z.string()).optional().describe("İşçi adları (codex, gemini…); boşsa sistem seçer"),
      tur: z.number().int().min(1).max(MAX_ROUNDS).optional(),
    },
  }, async a => {
    // An API-only worker cannot read the files under discussion (and may be on a free tier): only when named.
    const infos = (await ctx.detect()).filter(i => i.available && (a.katilimcilar?.length ? a.katilimcilar.includes(i.id) : !i.textOnly));
    const people = infos.slice(0, MAX_PEOPLE).map(i => {
      const c = choose("research", [i], loadState(), { size: "normal", rng: ctx.rng, now: ctx.now() });
      return c && c !== "manual" ? c : null;
    }).filter((c): c is NonNullable<typeof c> => !!c);
    if (people.length < 2) return reply("Toplantı için en az 2 müsait işçi gerekiyor.", { durum: "hata", hata: "yetersiz katılımcı" });
    const rounds = Math.min(a.tur ?? 1, MAX_ROUNDS);
    ctx.emit({ kind: "meeting_start", from: "claude", text: clip(a.soru, 200), meta: { participants: people.map(p => p.key) } });
    const answers: Record<string, string[]> = {};
    for (let round = 1; round <= rounds; round++) {
      const prev = Object.fromEntries(people.map(p => [p.key, answers[p.key]?.at(-1) ?? ""]));
      const results = await Promise.all(people.map(async p => {
        const others = people.filter(o => o.key !== p.key).map(o => `### ${o.key}\n${prev[o.key]}`).join("\n\n");
        const prompt = round === 1
          ? `${a.soru}\n\n${READ_ONLY}`
          : `${a.soru}\n\nSenin önceki cevabın:\n${prev[p.key]}\n\nDiğerlerinin cevapları:\n${others}\n\nOnları eleştir ve cevabını gerekirse düzelt. ${READ_ONLY}`;
        const r = await ctx.adapter(p.worker)!.run({ prompt, cwd: ctx.cwd, model: p.model });
        countCall(p.worker); recordRun(p.key, "research", r.ok, r.durationMs);
        const text = r.ok ? r.text : `(cevap alınamadı: ${r.error?.message ?? "hata"})`;
        ctx.emit({ kind: "meeting_turn", from: p.key, to: "claude", text: clip(text, 200), durationMs: r.durationMs, meta: { round } });
        return [p.key, text] as const;
      }));
      for (const [k, t] of results) (answers[k] ??= []).push(t);
    }
    ctx.emit({ kind: "meeting_end", from: "claude", meta: { participants: people.map(p => p.key) } });
    const final = Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, clip(v.at(-1)!, 1500)]));
    return reply(`Toplantı bitti (${people.length} kişi, ${rounds} tur). Cevapları karşılaştırıp kararı ver.`, { durum: "bitti", katilimcilar: people.map(p => p.key), cevaplar: final });
  });
}
