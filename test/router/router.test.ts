import { describe, it, expect, beforeEach } from "vitest";
import { freshHome } from "../helpers.js";
import { choose } from "../../src/router/router.js";
import { applyError, isCooling } from "../../src/router/limits.js";
import { loadState, updateState, type OfisState } from "../../src/core/state.js";
import type { WorkerInfo } from "../../src/workers/types.js";

const codex: WorkerInfo = { id: "codex", available: true, models: ["gpt-6.2-sol"], canGenerateImages: true };
const gemini: WorkerInfo = { id: "gemini", available: true, models: ["gemini-3-flash"], canGenerateImages: true };
const now = new Date("2026-12-08T12:00:00Z");
const fresh = (): OfisState => { const s = loadState(); s.daily.date = "2026-12-08"; return s; };
beforeEach(() => { freshHome(); });

describe("choose", () => {
  it("a text-only API worker never gets file work, but can take research and images", () => {
    const api: WorkerInfo = { id: "aistudio", available: true, models: ["gemini-4-flash"], canGenerateImages: true, textOnly: true };
    for (const t of ["code", "review", "long_read", "writing", "other"] as const) expect(choose(t, [api], fresh(), { size: "normal", now })).toBeNull();
    expect(choose("research", [api], fresh(), { size: "normal", now })).toMatchObject({ worker: "aistudio" });
    expect(choose("image", [api], fresh(), { size: "normal", now })).toMatchObject({ worker: "aistudio" });
  });

  it("the paid subscription workers beat the free API on priors", () => {
    const api: WorkerInfo = { id: "aistudio", available: true, models: ["gemini-4-flash"], canGenerateImages: true, textOnly: true };
    expect(choose("research", [api, gemini], fresh(), { size: "normal", now })).toMatchObject({ worker: "gemini" });
    expect(choose("image", [api, codex], fresh(), { size: "normal", now })).toMatchObject({ worker: "codex" });
  });

  it("fresh state: image → gemini (Nano Banana)", () => {
    const c = choose("image", [codex, gemini], fresh(), { size: "normal", now });
    expect(c).toMatchObject({ worker: "gemini", model: "gemini-3-flash", key: "gemini:gemini-3-flash" });
  });

  it("long_read prefers gemini on priors", () => {
    expect(choose("long_read", [codex, gemini], fresh(), { size: "normal", now })).toMatchObject({ worker: "gemini" });
  });

  it("codex cooling down → gemini", () => {
    const s = fresh(); s.cooldownUntil["codex:gpt-6.2-sol"] = "2026-12-08T13:00:00Z";
    expect(choose("image", [codex, gemini], s, { size: "normal", now })).toMatchObject({ worker: "gemini" });
  });

  it("image with no capable worker → manual; code with none → null", () => {
    const off = (w: WorkerInfo) => ({ ...w, available: false });
    expect(choose("image", [off(codex), off(gemini)], fresh(), { size: "normal", now })).toBe("manual");
    expect(choose("code", [off(codex), off(gemini)], fresh(), { size: "normal", now })).toBeNull();
    expect(choose("image", [codex, { ...gemini }].map(w => ({ ...w, canGenerateImages: false })), fresh(), { size: "normal", now })).toBe("manual");
  });

  it("learned scores beat priors", () => {
    const s = fresh();
    s.stats["gemini:gemini-3-flash"] = { image: { runs: 5, scored: 5, scoreSum: 25, failures: 0, totalMs: 1 } };
    expect(choose("image", [codex, gemini], s, { size: "normal", now })).toMatchObject({ worker: "gemini" });
  });

  it("unscored runs do not count as zero", () => {
    const s = fresh();
    s.stats["gemini:gemini-3-flash"] = { image: { runs: 10, scored: 0, scoreSum: 0, failures: 0, totalMs: 1 } };
    expect(choose("image", [codex, gemini], s, { size: "normal", now })).toMatchObject({ worker: "gemini" });
  });

  it("exploration only on small tasks", () => {
    const s = fresh();
    s.stats["codex:gpt-6.2-sol"] = { image: { runs: 9, scored: 9, scoreSum: 45, failures: 0, totalMs: 1 } };
    const rng = () => 0.05;
    expect(choose("image", [codex, gemini], s, { size: "small", rng, now })).toMatchObject({ worker: "gemini" });
    expect(choose("image", [codex, gemini], s, { size: "normal", rng, now })).toMatchObject({ worker: "codex" });
  });

  it("worker at ≥80% of daily calls is avoided", () => {
    const s = fresh(); s.daily.calls.codex = 32;
    expect(choose("image", [codex, gemini], s, { size: "normal", now })).toMatchObject({ worker: "gemini" });
    expect(choose("image", [codex], s, { size: "normal", now })).toMatchObject({ worker: "codex" });
  });

  it("exclude and prefer", () => {
    expect(choose("image", [codex, gemini], fresh(), { size: "normal", now, exclude: ["codex:gpt-6.2-sol"] })).toMatchObject({ worker: "gemini" });
    expect(choose("image", [codex, gemini], fresh(), { size: "normal", now, prefer: "gemini" })).toMatchObject({ worker: "gemini" });
  });

  it("worker with no model list uses its bare id as key", () => {
    const g = { ...gemini, models: [] };
    expect(choose("long_read", [g], fresh(), { size: "normal", now })).toMatchObject({ worker: "gemini", key: "gemini", model: undefined });
  });

  it("limits candidate models to 4 per worker", () => {
    const many = { ...codex, models: ["a", "b", "c", "d", "e", "f"] };
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const c = choose("code", [many], fresh(), { size: "small", rng: () => 0.01, now, exclude: [...seen] });
      if (c && c !== "manual") seen.add(c.key);
    }
    expect([...seen].sort()).toEqual(["codex:a", "codex:b", "codex:c", "codex:d"]);
  });
});

describe("applyError", () => {
  const key = "codex:gpt-6.2-sol";
  const mins = () => (new Date(loadState().cooldownUntil[key]).getTime() - now.getTime()) / 60000;
  it("backs off 5, 15, 45, 120 minutes", () => {
    const got: number[] = [];
    for (let i = 0; i < 5; i++) { applyError(key, { kind: "rate_limit", message: "" }, now); got.push(mins()); }
    expect(got).toEqual([5, 15, 45, 120, 120]);
  });
  it("uses retryAfterSec when given", () => {
    applyError(key, { kind: "quota", message: "", retryAfterSec: 90 }, now);
    expect(mins()).toBe(1.5);
  });
  it("auth / not_installed / other / timeout set no rest (detection decides, so a fresh login works at once)", () => {
    applyError(key, { kind: "auth", message: "" }, now);
    applyError(key, { kind: "not_installed", message: "" }, now);
    expect(loadState().cooldownUntil[key]).toBeUndefined();
    applyError("gemini", { kind: "timeout", message: "" }, now);
    applyError("gemini", { kind: "other", message: "" }, now);
    expect(loadState().cooldownUntil.gemini).toBeUndefined();
  });
  it("isCooling reflects state", () => {
    applyError(key, { kind: "rate_limit", message: "" }, now);
    const s = loadState();
    expect(isCooling(s, key, now)).toBe(true);
    expect(isCooling(s, key, new Date(now.getTime() + 6 * 60000))).toBe(false);
  });
  it("backoff counter resets after 24h", () => {
    applyError(key, { kind: "rate_limit", message: "" }, now);
    applyError(key, { kind: "rate_limit", message: "" }, now);
    const later = new Date(now.getTime() + 25 * 3600_000);
    applyError(key, { kind: "rate_limit", message: "" }, later);
    expect((new Date(loadState().cooldownUntil[key]).getTime() - later.getTime()) / 60000).toBe(5);
  });
});

// Cost classes: 1 = economy, 2 = standard, 3 = premium. The leader should not reach for the priciest model by default.
describe("choose: cost-aware", () => {
  const cx: WorkerInfo = { id: "codex", available: true, canGenerateImages: true,
    models: ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-luna"], tiers: { "gpt-6.2-astra": 3, "gpt-6.2-sol": 2, "gpt-6-luna": 1 } };
  const noExplore = () => 0.99;

  it("normal work → the standard model, not the premium one", () => {
    expect(choose("code", [cx], fresh(), { size: "normal", now, rng: noExplore })).toMatchObject({ model: "gpt-6.2-sol" });
  });
  it("small work → the economy model", () => {
    expect(choose("code", [cx], fresh(), { size: "small", now, rng: noExplore })).toMatchObject({ model: "gpt-6-luna" });
  });
  it("large work → the premium model", () => {
    expect(choose("code", [cx], fresh(), { size: "large", now, rng: noExplore })).toMatchObject({ model: "gpt-6.2-astra" });
  });
  it("the reason says the cost class", () => {
    const c = choose("code", [cx], fresh(), { size: "normal", now, rng: noExplore });
    expect(c && c !== "manual" && c.reason).toContain("standart");
  });
  it("what was learned can still win: a much better premium model beats a weak standard one", () => {
    const s = fresh();
    s.stats["codex:gpt-6.2-astra"] = { code: { runs: 10, scored: 10, scoreSum: 50, failures: 0, totalMs: 0 } };
    s.stats["codex:gpt-6.2-sol"] = { code: { runs: 10, scored: 10, scoreSum: 20, failures: 0, totalMs: 0 } };
    expect(choose("code", [cx], s, { size: "normal", now, rng: noExplore })).toMatchObject({ model: "gpt-6.2-astra" });
  });
  it("trying new models on small work never tries a premium one", () => {
    const s = fresh();
    s.stats["codex:gpt-6-luna"] = { code: { runs: 5, scored: 5, scoreSum: 20, failures: 0, totalMs: 0 } };
    s.stats["codex:gpt-6.2-sol"] = { code: { runs: 5, scored: 5, scoreSum: 20, failures: 0, totalMs: 0 } };
    const c = choose("code", [cx], s, { size: "small", now, rng: () => 0.01 });
    expect(c && c !== "manual" && c.model).not.toBe("gpt-6.2-astra");
  });
  it("images go to Gemini (Nano Banana) before Codex when nothing is learned yet", () => {
    expect(choose("image", [codex, gemini], fresh(), { size: "normal", now, rng: noExplore })).toMatchObject({ worker: "gemini" });
  });
});
