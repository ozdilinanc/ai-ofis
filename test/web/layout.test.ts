import { describe, it, expect } from "vitest";
import { deskSpot, appearanceFor } from "../../web/src/scene/layout.js";

describe("desk layout", () => {
  it("leader sits at the back centre", () => {
    expect(deskSpot(0, 1, true)).toMatchObject({ x: 0, z: -3.2 });
  });
  it("workers spread on an arc, no two closer than 2 units", () => {
    for (const n of [1, 2, 3, 5, 8]) {
      const ps = Array.from({ length: n }, (_, i) => deskSpot(i, n, false));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z)).toBeGreaterThan(2);
      for (const p of ps) expect(Math.hypot(p.x, p.z + 3.2)).toBeGreaterThan(2.5);
    }
  });
  it("appearance: brand colours, accessories, model variants differ", () => {
    expect(appearanceFor("claude")).toMatchObject({ color: "#d97757", accessory: "crown" });
    expect(appearanceFor("codex:a")).toMatchObject({ accessory: "headphones" });
    expect(appearanceFor("gemini")).toMatchObject({ accessory: "beret" });
    expect(appearanceFor("sub:Explore")).toMatchObject({ accessory: "cap", scale: 0.72 });
    expect(appearanceFor("codex:a").color).not.toBe(appearanceFor("codex:b").color);
    expect(appearanceFor("yeni-isci").accessory).toBe("cap");
    expect(appearanceFor("aistudio:g")).toMatchObject({ accessory: "beret" });
    expect(appearanceFor("aistudio:g").color).not.toBe(appearanceFor("gemini:g").color);
  });
});
