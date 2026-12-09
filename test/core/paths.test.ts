import { describe, it, expect } from "vitest";
import { projectRef } from "../../src/core/paths.js";

// Two folders with the same name in different places must stay two projects in the office.
describe("projectRef", () => {
  it("name is the folder name; the key is the full path", () => {
    expect(projectRef("/home/a/isler/backend/", "linux")).toEqual({ project: "backend", projectPath: "/home/a/isler/backend" });
  });

  it("same name, different places → same name, different keys", () => {
    const a = projectRef("/x/isler/backend", "linux"), b = projectRef("/x/okul/backend", "linux");
    expect(a.project).toBe(b.project);
    expect(a.projectPath).not.toBe(b.projectPath);
  });

  it("Windows: one spelling per folder (case, slashes, trailing separator)", () => {
    const a = projectRef(String.raw`C:\Isler\Backend\ `.trimEnd(), "win32"), b = projectRef("c:/isler/backend", "win32");
    expect(a).toEqual({ project: "Backend", projectPath: "c:/isler/backend" });
    expect(b.projectPath).toBe(a.projectPath);
  });
});
