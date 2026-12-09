import { describe, it, expect } from "vitest";
import { planFloor, familyOf } from "../../web/src/scene/floor.js";
import type { AgentView, AgentStatus } from "../../web/src/reducer.js";

const a = (id: string, status: AgentStatus = "idle", lastSeen?: number): AgentView => ({ id, label: id, status, lastSeen });

describe("who stands where", () => {
  it("familyOf strips the model", () => {
    expect(familyOf("codex:gpt-6.2-sol")).toBe("codex");
    expect(familyOf("gemini")).toBe("gemini");
  });

  it("the leader keeps the lead desk", () => {
    expect(planFloor([a("claude")]).claude).toEqual({ at: "lead" });
  });

  it("working models get desks; the idle models of that worker are hidden", () => {
    const p = planFloor([a("claude"), a("codex:sol", "working"), a("codex:luna"), a("codex:astra")]);
    expect(p["codex:sol"]).toMatchObject({ at: "desk" });
    expect(p["codex:luna"]).toEqual({ at: "hidden" });
    expect(p["codex:astra"]).toEqual({ at: "hidden" });
  });

  it("two models of one worker working at once both get desks", () => {
    const p = planFloor([a("codex:sol", "working"), a("codex:luna", "asking")]);
    const slots = [p["codex:sol"], p["codex:luna"]].map(x => (x as { slot: number }).slot);
    expect(new Set(slots).size).toBe(2);
  });

  it("an idle worker shows once in the lounge, as its most recently used model", () => {
    const p = planFloor([a("gemini:carbon", "idle", 5), a("gemini:hydrogen", "idle", 9), a("gemini:neon")]);
    expect(p["gemini:hydrogen"]).toMatchObject({ at: "lounge" });
    expect(p["gemini:carbon"]).toEqual({ at: "hidden" });
    expect(p["gemini:neon"]).toEqual({ at: "hidden" });
  });

  it("two idle workers play chess together; a lone one throws darts", () => {
    expect(planFloor([a("codex"), a("gemini")])).toMatchObject({ codex: { at: "lounge", spot: "chessA" }, gemini: { at: "lounge", spot: "chessB" } });
    expect(planFloor([a("codex")])).toMatchObject({ codex: { at: "lounge", spot: "dart" } });
    const spots = Object.values(planFloor([a("codex"), a("gemini"), a("aistudio"), a("x"), a("y")])).map(x => (x as { spot: string }).spot);
    expect(new Set(spots).size).toBe(5);
  });

  it("a resting (rate-limited) worker sleeps on the couch; an absent one is not in the office", () => {
    const p = planFloor([a("codex:sol", "resting"), a("codex:luna"), a("gemini", "absent")]);
    expect(p["codex:sol"]).toMatchObject({ at: "lounge", spot: "couch0" });
    expect(p["codex:luna"]).toEqual({ at: "hidden" });
    expect(p.gemini).toEqual({ at: "hidden" });
  });

  it("meeting participants go to the meeting table", () => {
    expect(planFloor([a("claude", "meeting"), a("codex", "meeting")])).toEqual({ claude: { at: "meeting" }, codex: { at: "meeting" } });
  });

  it("a worker keeps its desk while others come and go", () => {
    const p1 = planFloor([a("codex:sol", "working"), a("gemini:neon", "working")]);
    const p2 = planFloor([a("codex:sol", "idle"), a("gemini:neon", "working"), a("aistudio", "working")], p1);
    expect(p2["gemini:neon"]).toEqual(p1["gemini:neon"]);
    const p3 = planFloor([a("codex:sol", "working"), a("gemini:neon", "working"), a("aistudio", "working")], p2);
    expect(p3["gemini:neon"]).toEqual(p1["gemini:neon"]);
    expect(p3.aistudio).toEqual(p2.aistudio);
  });
});
