#!/usr/bin/env node
// Fake Antigravity CLI (agy) for tests. Mimics agy 1.5.x output shapes (checked against the real CLI).
// FAKE_MODE: ok | echo | question | fail:<msg>:<code>; FAKE_LOGGED_OUT; FAKE_QUOTA_EMPTY;
// FAKE_ARGS_FILE / FAKE_STDIN_FILE record what the adapter sent.
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE ?? "ok";
const sid = process.env.FAKE_SESSION ?? "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
if (process.env.FAKE_ARGS_FILE) writeFileSync(process.env.FAKE_ARGS_FILE, JSON.stringify(args));
const out = (o) => console.log(typeof o === "string" ? o : JSON.stringify(o));

if (args[0] === "--version") { out("1.5.26"); process.exit(0); }
if (args[0] === "models") {
  out("Fetching available models...");
  if (process.env.FAKE_LOGGED_OUT) { out("Error: Please sign in to view available models. Launch the CLI without arguments to sign in."); process.exit(0); }
  for (const l of [
    ["gemini-4-neon-high", "Gemini 4 Neon (High)"],
    ["gemini-4-neon-medium", "Gemini 4 Neon (Medium)"],
    ["gemini-4-carbon-high", "Gemini 4 Carbon (High)"],
    ["gemini-4-carbon-medium", "Gemini 4 Carbon (Medium)"],
    ["gemini-4-hydrogen-low", "Gemini 4 Hydrogen (Low)"],
    ["gemini-pro-orchestrator", "Orchestrator (Carbon)"],
    ["claude-opus-5-5-high", "Claude Opus 5.5 (High)"],
  ]) out(l.join("\t"));
  process.exit(0);
}
if (args[0] === "usage") {
  const pct = process.env.FAKE_QUOTA_EMPTY ? "0%" : "100%";
  out(["Gemini Models", "Weekly Limit Remaining", "100%", "2026-12-15T18:40:26Z"].join("\t"));
  out(["Gemini Models", "Five Hour Limit Remaining", pct, "2026-12-08T23:40:26Z"].join("\t"));
  out(["Claude and GPT models", "Weekly Limit Remaining", "100%", "1970-01-01T00:00:00Z"].join("\t"));
  process.exit(0);
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", d => (raw += d));
process.stdin.on("end", () => {
  if (process.env.FAKE_STDIN_FILE) writeFileSync(process.env.FAKE_STDIN_FILE, raw, "utf8");
  let input;
  try { input = JSON.parse(raw.trim().split("\n")[0]).message.content; }
  catch { out({ event: "result", result: { conversation_id: sid, status: "ERROR", response: "", error: "failed to decode stream input" } }); process.exit(1); }
  const finish = (text) => {
    out({ event: "init", conversation_id: sid, init: { model: "m", permission_mode: "always-proceed" } });
    out({ event: "step_update", step_update: { conversation_id: sid, step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: text.slice(0, 3) } });
    out({ event: "result", result: { conversation_id: sid, status: "SUCCESS", response: text, num_turns: 1 } });
  };
  if (mode === "echo") return finish(input);
  if (mode === "ok") return finish("tamam: " + input.slice(0, 40));
  if (mode === "question") return finish("Bir karar lazım.\nSORU: hangi renk?");
  if (mode.startsWith("fail:")) {
    const cut = mode.lastIndexOf(":");
    const msg = mode.slice(5, cut), code = Number(mode.slice(cut + 1) || 1);
    out({ event: "result", result: { conversation_id: sid, status: "ERROR", response: "", error: msg } });
    process.stderr.write(`error: ${msg}\n`);
    process.exit(code);
  }
});
