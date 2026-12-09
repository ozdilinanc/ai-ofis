import { localDate, type OfisState, type TaskType } from "../core/state.js";
import type { CostTier, WorkerInfo } from "../workers/types.js";
import { isCooling } from "./limits.js";

export interface Choice { worker: string; model?: string; key: string; reason: string }

const PRIOR: Partial<Record<TaskType, Record<string, number>>> = {
  // Gemini draws with Nano Banana through Antigravity; Codex image generation uses up the ChatGPT plan faster.
  image: { gemini: 4.5, codex: 4.0, aistudio: 3.0 },
  research: { aistudio: 3.0 },
  long_read: { gemini: 4.3, codex: 3.5 },
  code: { codex: 4.0, gemini: 3.8 },
  review: { codex: 4.0, gemini: 3.8 },
};
const PRIOR_WEIGHT = 2;
const EXPLORE_RATE = 0.12;
const MODELS_PER_WORKER = 4;

export type TaskSize = "small" | "normal" | "large";
// Cost awareness: each size has a model class it fits (small → economy, normal → standard, large → premium).
// A pricier model than the work needs costs more score than a lighter one, so the leader does not burn
// the plan on easy work, but what was learned from real scores can still outweigh this.
const TARGET_TIER: Record<TaskSize, CostTier> = { small: 1, normal: 2, large: 3 };
const OVER_COST = 0.6, UNDER_POWER = 0.3;
const TIER_NAME: Record<CostTier, string> = { 1: "ekonomik", 2: "standart", 3: "güçlü" };

/** Work an API-only worker (no file access) can do from the task text alone. */
export const TEXT_ONLY_TYPES: ReadonlySet<TaskType> = new Set<TaskType>(["research", "image"]);

export const keyOf = (worker: string, model?: string) => (model ? `${worker}:${model}` : worker);

export function choose(
  type: TaskType, infos: WorkerInfo[], state: OfisState,
  opts: { size: TaskSize; exclude?: string[]; prefer?: string; rng?: () => number; now?: Date },
): Choice | "manual" | null {
  const now = opts.now ?? new Date();
  const rng = opts.rng ?? Math.random;
  const exclude = new Set(opts.exclude ?? []);
  const todayCalls = state.daily.date === localDate(now) ? state.daily.calls : {};

  const cands = infos
    .filter(i => i.available && (type !== "image" || i.canGenerateImages) && (!i.textOnly || TEXT_ONLY_TYPES.has(type)))
    .flatMap(i => (i.models.length ? i.models.slice(0, MODELS_PER_WORKER) : [undefined])
      .map(m => ({ worker: i.id, model: m, key: keyOf(i.id, m), tier: (m && i.tiers?.[m]) || undefined })))
    .filter(c => !exclude.has(c.key) && !isCooling(state, c.key, now));

  if (!cands.length) return type === "image" ? "manual" : null;

  const scored = cands.map(c => {
    const st = state.stats[c.key]?.[type] ?? { runs: 0, scored: 0, scoreSum: 0, failures: 0, totalMs: 0 };
    const prior = PRIOR[type]?.[c.worker] ?? 3.5;
    let score = (prior * PRIOR_WEIGHT + st.scoreSum) / (PRIOR_WEIGHT + (st.scored ?? 0)) - 0.5 * st.failures / (st.runs + 1);
    const limit = state.limits.dailyCalls[c.worker];
    const busy = limit !== undefined && (todayCalls[c.worker] ?? 0) >= 0.8 * limit;
    if (busy) score -= 10;
    if (c.tier) {
      const target = TARGET_TIER[opts.size];
      score -= OVER_COST * Math.max(0, c.tier - target) + UNDER_POWER * Math.max(0, target - c.tier);
    }
    return { ...c, score, runs: st.runs, busy };
  });

  const pick = (c: (typeof scored)[number], reason: string): Choice =>
    ({ worker: c.worker, model: c.model, key: c.key, reason: c.tier ? `${reason}; ${TIER_NAME[c.tier]} model` : reason });

  if (opts.prefer) {
    const p = scored.find(c => c.worker === opts.prefer || c.key === opts.prefer);
    if (p) return pick(p, "lider özellikle istedi");
  }
  if (opts.size === "small" && rng() < EXPLORE_RATE) {
    // trying something new on small work: never a premium model
    const pool = scored.filter(c => c.tier !== 3);
    const least = [...(pool.length ? pool : scored)].sort((a, b) => a.runs - b.runs || b.score - a.score)[0];
    return pick(least, "yeni bir modeli deniyor");
  }
  const best = [...scored].sort((a, b) => b.score - a.score || a.runs - b.runs)[0];
  return pick(best, best.busy ? "diğerleri müsait değil (günlük kota yüksek)" : `bu iş türünde en iyi puan (${best.score.toFixed(1)})`);
}
