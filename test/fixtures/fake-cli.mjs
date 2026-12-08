#!/usr/bin/env node
// Fake worker CLI for tests. Behaviour depends on FAKE_MODE; mimics codex/gemini output shapes.
import { writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE ?? "echo";
const flavor = process.env.FAKE_FLAVOR ?? "codex";
if (process.env.FAKE_ARGS_FILE) writeFileSync(process.env.FAKE_ARGS_FILE, JSON.stringify(args));

if (args[0] === "--version") { console.log(flavor === "codex" ? "codex-cli 9.9.9" : "1.2.3"); process.exit(0); }
if (args[0] === "login" && args[1] === "status") { console.log(process.env.FAKE_LOGGED_OUT ? "Not logged in" : "Logged in using ChatGPT"); process.exit(0); }
if (args[0] === "--list-models") {
  console.log(["Available Gemini Models:", "", "auto (Auto)", "  Description: x", "", "gemini-2.5-pro (gemini-2.5-pro)", "  Context limit: 1", "", "gemini-3.5-flash (gemini-3.5-flash)", "  Context limit: 1", ""].join("\n"));
  process.exit(0);
}
if (args[0] === "features") { console.log("image_generation                         stable             " + (process.env.FAKE_NO_IMAGE ? "false" : "true")); process.exit(0); }

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", d => (input += d));
process.stdin.on("end", () => {
  if (process.env.FAKE_STDIN_FILE) writeFileSync(process.env.FAKE_STDIN_FILE, input, "utf8");
  const oi = args.indexOf("-o");
  const out = oi >= 0 ? args[oi + 1] : null;
  const json = args.includes("--json") || args.includes("--output-format");
  const sid = process.env.FAKE_SESSION ?? "11111111-2222-3333-4444-555555555555";
  const finish = (text) => {
    if (flavor === "gemini") {
      if (process.env.FAKE_GEMINI_STREAM) {
        console.log(JSON.stringify({ type: "init", session_id: sid, model: "gemini-3-flash" }));
        for (const part of [text.slice(0, 3), text.slice(3)]) console.log(JSON.stringify({ type: "message", role: "assistant", content: part, delta: true }));
        console.log(JSON.stringify({ type: "result", status: "success", stats: {} }));
      } else console.log(JSON.stringify({ session_id: sid, response: text, stats: {} }));
      return;
    }
    if (out) writeFileSync(out, text, "utf8");
    if (json) {
      console.log(JSON.stringify({ type: "thread.started", thread_id: sid }));
      console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
      console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } }));
    } else process.stdout.write(text);
  };
  if (mode === "echo") return finish(input);
  if (mode === "sleep") { setInterval(() => {}, 1000); return; }
  if (mode === "question") return finish("Bir karar lazım.\nSORU: hangi renk?");
  if (mode === "ok") return finish("tamam: " + input.slice(0, 40));
  if (mode.startsWith("fail:")) {
    const cut = mode.lastIndexOf(":");
    const msg = mode.slice(5, cut), code = mode.slice(cut + 1);
    if (flavor === "codex" && json) console.log(JSON.stringify({ type: "turn.failed", error: { message: msg } }));
    process.stderr.write(msg + "\n");
    process.exit(Number(code ?? 1));
  }
});
