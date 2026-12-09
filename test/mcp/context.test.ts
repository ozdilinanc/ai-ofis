import { describe, it, expect, beforeEach } from "vitest";
import { freshHome } from "../helpers.js";
import { makeContext } from "../../src/mcp/context.js";

beforeEach(() => { freshHome(); });

describe("tool context", () => {
  it("events carry the project's full path next to its name", () => {
    const a = makeContext({ cwd: "C:/isler/backend", adapters: [] }).emit({ kind: "tool_use", from: "claude" });
    const b = makeContext({ cwd: "C:/okul/backend", adapters: [] }).emit({ kind: "tool_use", from: "claude" });
    expect(a.project).toBe("backend");
    expect(b.project).toBe("backend");
    expect(a.projectPath).toBeTruthy();
    expect(a.projectPath).not.toBe(b.projectPath);
  });
});
