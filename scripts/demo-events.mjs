// Appends the mockup's example scenario to the event log on a loop, so the office can be seen without real workers.
// Usage: node scripts/demo-events.mjs   (uses AI_OFIS_HOME or ~/.ai-ofis)
import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const home = process.env.AI_OFIS_HOME ?? join(homedir(), ".ai-ofis");
mkdirSync(home, { recursive: true });
const file = join(home, "events.jsonl");
const emit = e => appendFileSync(file, JSON.stringify({ id: randomUUID(), ts: new Date().toISOString(), session: "demo", project: "focus", ...e }) + "\n");
const later = m => new Date(Date.now() + m * 60000).toISOString();

const script = [
  () => emit({ kind: "worker_status", from: "codex:gpt-6.2-sol", text: "müsait", meta: { available: true } }),
  () => emit({ kind: "worker_status", from: "gemini:gemini-3.5-flash", text: "müsait", meta: { available: true } }),
  () => emit({ kind: "worker_cooldown", from: "gemini:gemini-2.5-pro", text: "quota", meta: { until: later(40), kind: "quota" } }),
  () => emit({ kind: "user_prompt", from: "kullanici", to: "claude", text: "focus'a yeni bir açılış ekranı yap" }),
  () => emit({ kind: "skill_use", from: "claude", text: "graphify" }),
  () => emit({ kind: "task_assigned", from: "claude", to: "codex:gpt-6.2-sol", taskId: "d1", text: "Açılış ekranı için 3 illüstrasyon üret", meta: { reason: "bu iş türünde en iyi puan (4.6)" } }),
  () => emit({ kind: "task_assigned", from: "claude", to: "gemini:gemini-3.5-flash", taskId: "d2", text: "docs/ klasöründeki tasarım notlarını özetle", meta: { reason: "uzun okuma için en iyi puan (4.4)" } }),
  () => emit({ kind: "subagent_start", from: "claude", to: "sub:Explore", text: "ekran bileşenlerini bul" }),
  () => emit({ kind: "task_question", from: "codex:gpt-6.2-sol", to: "claude", taskId: "d1", text: "Gece mi gündüz mü teması?" }),
  () => emit({ kind: "task_answered", from: "claude", to: "codex:gpt-6.2-sol", taskId: "d1", text: "Gündüz, sıcak renkler" }),
  () => emit({ kind: "task_done", from: "gemini:gemini-3.5-flash", to: "claude", taskId: "d2", text: "Özet hazır", files: ["notes/ozet.md"], durationMs: 41000 }),
  () => emit({ kind: "subagent_stop", from: "sub:Explore", to: "claude" }),
  () => emit({ kind: "task_done", from: "codex:gpt-6.2-sol", to: "claude", taskId: "d1", text: "3 görsel kaydedildi", files: ["assets/splash/1.png", "assets/splash/2.png", "assets/splash/3.png"], durationMs: 98000 }),
  () => emit({ kind: "task_scored", from: "claude", to: "codex:gpt-6.2-sol", taskId: "d1", score: 4 }),
  () => emit({ kind: "meeting_start", from: "claude", text: "Animasyon kütüphanesi seçimi", meta: { participants: ["codex:gpt-6.2-sol", "gemini:gemini-3.5-flash"] } }),
  () => emit({ kind: "meeting_turn", from: "codex:gpt-6.2-sol", to: "claude", text: "Rive derim, hafif ve akıcı" }),
  () => emit({ kind: "meeting_turn", from: "gemini:gemini-3.5-flash", to: "claude", text: "Lottie daha yaygın" }),
  () => emit({ kind: "meeting_end", from: "claude", meta: { participants: ["codex:gpt-6.2-sol", "gemini:gemini-3.5-flash"] } }),
];
let i = 0;
const step = () => { script[i % script.length](); i++; };
step();
setInterval(step, Number(process.env.DEMO_MS ?? 1800));
