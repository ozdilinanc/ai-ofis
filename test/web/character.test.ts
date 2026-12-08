import { describe, it, expect } from "vitest";
import { poseFor } from "../../web/src/scene/pose.js";

const times = [0, 0.4, 1.1, 2.7, 5];
describe("poseFor", () => {
  it("resting: eyes closed, zzz, no bob", () => {
    for (const t of times) {
      const p = poseFor("resting", t);
      expect(p.eyes).toBe("closed");
      expect(p.zzz).toBe(true);
      expect(Math.abs(p.bob)).toBeLessThan(0.01);
    }
  });
  it("working: typing arms", () => {
    expect(Math.max(...times.map(t => poseFor("working", t).armSwing))).toBeGreaterThan(0);
    expect(poseFor("working", 1).zzz).toBe(false);
  });
  it("asking: eyes open and bigger bob than idle", () => {
    const amp = (s: Parameters<typeof poseFor>[0]) => Math.max(...Array.from({ length: 60 }, (_, i) => Math.abs(poseFor(s, i / 20).bob)));
    expect(poseFor("asking", 1).eyes).toBe("open");
    expect(amp("asking")).toBeGreaterThan(amp("idle"));
  });
  it("idle blinks sometimes but mostly open", () => {
    const eyes = Array.from({ length: 400 }, (_, i) => poseFor("idle", i / 40).eyes);
    const closed = eyes.filter(e => e === "closed").length;
    expect(closed).toBeGreaterThan(0);
    expect(closed).toBeLessThan(eyes.length * 0.15);
  });
  it("meeting and thinking are not sleeping", () => {
    expect(poseFor("meeting", 1).zzz).toBe(false);
    expect(poseFor("thinking", 1).zzz).toBe(false);
  });
  it("done-happy: absent hides nothing here (caller hides), pose is neutral", () => {
    expect(poseFor("absent", 1)).toMatchObject({ bob: 0, armSwing: 0, zzz: false });
  });
});
