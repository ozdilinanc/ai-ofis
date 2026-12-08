import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { appendEvent, type OfisEvent } from "../core/events.js";

type Ev = Omit<OfisEvent, "id" | "ts">;
const clip = (s: unknown, n: number) => { const t = String(s ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

/** Maps a Claude Code hook payload (stdin JSON) to an office event; null = not shown. */
export function hookToEvent(input: any): Ev | null {
  if (!input || typeof input !== "object") return null;
  const base = { session: String(input.session_id ?? "oturum"), project: basename(String(input.cwd ?? process.cwd()).replace(/[\/]+$/, "")) };
  switch (input.hook_event_name) {
    case "SessionStart": return { ...base, kind: "session_start", from: "claude", text: input.source };
    case "UserPromptSubmit": return { ...base, kind: "user_prompt", from: "kullanici", to: "claude", text: clip(input.prompt, 200) };
    case "PreToolUse": {
      const tool = String(input.tool_name ?? ""), ti = input.tool_input ?? {};
      if (tool.startsWith("mcp__") && /ofis/i.test(tool)) return null; // the MCP server logs these itself
      if (tool === "Skill") return { ...base, kind: "skill_use", from: "claude", text: String(ti.skill ?? ti.name ?? "skill") };
      if (tool === "Agent" || tool === "Task") {
        const name = String(ti.subagent_type ?? ti.description ?? "yardımcı");
        return { ...base, kind: "subagent_start", from: "claude", to: `sub:${name}`, text: clip(ti.description ?? name, 120) };
      }
      return { ...base, kind: "tool_use", from: "claude", text: tool };
    }
    case "SubagentStart": return { ...base, kind: "subagent_start", from: "claude", to: `sub:${input.agent_type ?? "yardımcı"}` };
    case "SubagentStop": return { ...base, kind: "subagent_stop", from: `sub:${input.agent_type ?? "yardımcı"}`, to: "claude" };
    default: return null;
  }
}

async function readStdin(): Promise<string> {
  let s = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) s += chunk;
  return s;
}

async function main() {
  let input: any;
  try { input = JSON.parse(await readStdin()); } catch { return; }
  const e = hookToEvent(input);
  if (e) appendEvent(e);
  if (input.hook_event_name === "SessionStart") {
    const { ensureOfficeServer } = await import("../office/ensure.js");
    const { url } = await ensureOfficeServer();
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart",
      additionalContext: `AI Ofis açık: ${url} . Sen ekip liderisin; ekip yönetimi için 'lider' skill'ini kullan ve ofis adresini kullanıcıya bir kez söyle.` } }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Hooks must never block or break Claude Code: always exit 0.
  main().catch(() => {}).finally(() => process.exit(0));
}
