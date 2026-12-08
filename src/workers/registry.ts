import { codexAdapter } from "./codex.js";
import { geminiAdapter } from "./gemini.js";
import { aiStudioAdapter } from "./aistudio.js";
import type { WorkerAdapter, WorkerInfo } from "./types.js";

export const getAdapters = (): WorkerAdapter[] => [codexAdapter, geminiAdapter, aiStudioAdapter];

let cache: { at: number; infos: WorkerInfo[] } | null = null;
export const clearDetectCache = () => { cache = null; };

/** Detects all workers in parallel; cached for 5 minutes. */
export async function detectAll(adapters: WorkerAdapter[] = getAdapters(), maxAgeMs = 300_000): Promise<WorkerInfo[]> {
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.infos;
  const infos = await Promise.all(adapters.map(a => a.detect().catch(e =>
    ({ id: a.id, available: false, reason: String(e?.message ?? e), models: [], canGenerateImages: false }))));
  cache = { at: Date.now(), infos };
  return infos;
}
