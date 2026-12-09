import { describe, it, expect, beforeEach } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { freshHome } from "../helpers.js";
import { hookToEvent } from "../../src/hooks/record.js";
import { readEvents } from "../../src/core/events.js";

beforeEach(() => { freshHome(); });
const base = { session_id: "sess-1", cwd: "C:/projeler/focus", transcript_path: "x" };

describe("hookToEvent", () => {
  it("carries the full project path, so same-named folders stay apart", () => {
    const a = hookToEvent({ ...base, cwd: "C:/isler/backend", hook_event_name: "SessionStart" })!;
    const b = hookToEvent({ ...base, cwd: "C:/okul/backend", hook_event_name: "SessionStart" })!;
    expect(a.project).toBe("backend");
    expect(b.project).toBe("backend");
    expect(a.projectPath).toBeTruthy();
    expect(a.projectPath).not.toBe(b.projectPath);
  });
  it("SessionStart", () => {
    expect(hookToEvent({ ...base, hook_event_name: "SessionStart", source: "startup" })).toMatchObject({ kind: "session_start", session: "sess-1", project: "focus" });
  });
  it("UserPromptSubmit truncates to 200", () => {
    const e = hookToEvent({ ...base, hook_event_name: "UserPromptSubmit", prompt: "ş".repeat(500) })!;
    expect(e).toMatchObject({ kind: "user_prompt", from: "kullanici", to: "claude" });
    expect(e.text!.length).toBeLessThanOrEqual(200);
  });
  it("PreToolUse Skill → skill_use", () => {
    expect(hookToEvent({ ...base, hook_event_name: "PreToolUse", tool_name: "Skill", tool_input: { skill: "graphify" } })).toMatchObject({ kind: "skill_use", from: "claude", text: "graphify" });
  });
  it("PreToolUse Agent/Task → subagent_start", () => {
    expect(hookToEvent({ ...base, hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "Explore", description: "kod ara" } })).toMatchObject({ kind: "subagent_start", from: "claude", to: "sub:Explore", text: "kod ara" });
    expect(hookToEvent({ ...base, hook_event_name: "PreToolUse", tool_name: "Task", tool_input: { description: "plan" } })).toMatchObject({ kind: "subagent_start", to: "sub:plan" });
  });
  it("PreToolUse on our own MCP tools → null", () => {
    expect(hookToEvent({ ...base, hook_event_name: "PreToolUse", tool_name: "mcp__plugin_ai-ofis_ofis__gorev_ver", tool_input: {} })).toBeNull();
    expect(hookToEvent({ ...base, hook_event_name: "PreToolUse", tool_name: "mcp__ofis__puanla", tool_input: {} })).toBeNull();
  });
  it("PreToolUse other tools → tool_use", () => {
    expect(hookToEvent({ ...base, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "a.ts" } })).toMatchObject({ kind: "tool_use", from: "claude", text: "Edit" });
  });
  it("SubagentStop → subagent_stop", () => {
    expect(hookToEvent({ ...base, hook_event_name: "SubagentStop", agent_type: "Explore" })).toMatchObject({ kind: "subagent_stop", from: "sub:Explore" });
  });
  it("unknown events → null", () => {
    expect(hookToEvent({ ...base, hook_event_name: "Notification" })).toBeNull();
    expect(hookToEvent(null)).toBeNull();
  });
});

describe("record.ts main", () => {
  const script = join(__dirname, "../../src/hooks/record.ts");
  const run = (input: string) => spawnSync(process.execPath, ["--import", "tsx", script], { input, encoding: "utf8", env: { ...process.env } });
  it("malformed stdin → exit 0, no event", () => {
    expect(run("{bozuk").status).toBe(0);
    expect(readEvents()).toHaveLength(0);
  });
  it("valid PreToolUse → event written", () => {
    expect(run(JSON.stringify({ ...base, hook_event_name: "PreToolUse", tool_name: "Skill", tool_input: { skill: "graphify" } })).status).toBe(0);
    expect(readEvents().map(e => e.kind)).toEqual(["skill_use"]);
  });
});
