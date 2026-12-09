import { describe, it, expect } from "vitest";
import { appearanceFor } from "../../web/src/scene/layout.js";

describe("appearance", () => {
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
