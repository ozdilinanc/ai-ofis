#!/usr/bin/env node
// AI Ofis kurulumu: bağımlılıklar, derleme, Claude Code'a eklenti kaydı, işçi kontrolü.
// Hiçbir zaman giriş (login) yapmaz; eksik olanlar için komutu yazdırır.
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const log = (s = "") => console.log(s);

function run(cmd, cmdArgs, { quiet = false } = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: quiet ? "pipe" : "inherit", shell: process.platform === "win32", encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, missing: r.error?.code === "ENOENT" || /not (found|recognized)|bulunamad|tanınmıyor/i.test(`${r.stderr ?? ""}`) };
}

log("AI Ofis kuruluyor…\n");

if (!args.has("--skip-build")) {
  log("1/3 Bağımlılıklar ve derleme");
  if (!run("npm", ["install"]).ok) { log("\nnpm install başarısız oldu. Yukarıdaki hatayı kontrol et."); process.exit(1); }
  if (!run("npm", ["run", "build"]).ok) { log("\nDerleme başarısız oldu. Yukarıdaki hatayı kontrol et."); process.exit(1); }
}

log("\n2/3 Claude Code eklentisi");
let registered = false;
if (!args.has("--no-register")) {
  const probe = run("claude", ["--version"], { quiet: true });
  if (probe.ok) {
    const add = run("claude", ["plugin", "marketplace", "add", root]);
    const inst = add.ok && run("claude", ["plugin", "install", "ai-ofis@ai-ofis", "--scope", "user"]);
    registered = Boolean(inst && inst.ok);
  }
}
if (registered) {
  log("Eklenti kuruldu. Yeni bir Claude Code oturumu aç, lider hazır.");
} else {
  log("Eklentiyi Claude Code'a kendin ekle. Claude Code'da (uygulamada da olur) şu iki satırı sırayla yaz:");
  log(`  /plugin marketplace add ${root}`);
  log("  /plugin install ai-ofis@ai-ofis");
  log("Ya da terminalde `claude` komutu varsa:");
  log(`  claude plugin marketplace add "${root}"`);
  log("  claude plugin install ai-ofis@ai-ofis --scope user");
}

log("\n3/3 İşçiler");
const { detectAll } = await import(pathToFileURL(path.join(root, "dist/workers/registry.js")).href);
const help = {
  codex: { install: "npm i -g @openai/codex", login: "codex login", plan: "ChatGPT aboneliği" },
  gemini: { install: "PowerShell: irm https://antigravity.google/cli/install.ps1 | iex   (macOS/Linux: antigravity.google/cli)", login: "agy   (açılınca Google OAuth seç, Google hesabınla gir)", plan: "Google hesabı / Google AI aboneliği (Antigravity)" },
  aistudio: { install: "isteğe bağlı: https://aistudio.google.com/apikey adresinden anahtar al", login: "anahtarı GEMINI_API_KEY ortam değişkenine ya da ~/.ai-ofis/gemini-api-key dosyasına koy", plan: "ücretsiz AI Studio API anahtarı (sadece araştırma ve görsel)" },
};
const infos = await detectAll();
for (const w of infos) {
  const h = help[w.id] ?? {};
  if (w.available) {
    log(`  ✓ ${w.id}: hazır (${w.models.slice(0, 3).join(", ") || "varsayılan model"})`);
  } else if (/kurulu değil|not.?installed|ENOENT/i.test(w.reason ?? "")) {
    log(`  · ${w.id}: kurulu değil (${h.plan}). Kurmak için:\n      ${h.install}\n      ${h.login}`);
  } else {
    log(`  · ${w.id}: ${w.reason ?? "kullanılamıyor"}. Giriş için: ${h.login}`);
  }
}
log("\nHiç işçi olmasa da lider tek başına çalışır; kimin aboneliği varsa o işçi devreye girer.");
log("Ofis: her oturumun başında lider adresini söyler (genelde http://127.0.0.1:4777).");
