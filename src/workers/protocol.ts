import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const WORKER_SUFFIX = [
  "---",
  "Bu görevi bir ekip lideri (Claude) verdi. Kullanıcıya soru sorma.",
  "Bir karar gerekiyorsa işi durdur ve son mesajının son satırına `SORU: <soru>` yaz; lider cevaplayacak.",
  "Uzun çıktıları dosyaya yaz. Son mesajında kısa bir özet ve oluşturduğun/değiştirdiğin dosyaların yollarını ver.",
].join("\n");

export function parseFinal(text: string): { text: string; question?: string } {
  const lines = text.replace(/\r\n/g, "\n").trimEnd().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^\s*SORU:\s*(.+)$/.exec(lines[i]);
    if (m) {
      const rest = lines.filter((_, j) => j !== i).join("\n").trim();
      return { text: rest, question: m[1].trim() };
    }
  }
  return { text: text.trim() };
}

const SKIP = new Set([".git", "node_modules", ".superpowers"]);

/** Project files (relative paths) modified at or after sinceMs. */
export function listNewFiles(cwd: string, sinceMs: number, limit = 200): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: import("node:fs").Dirent[];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= limit) return;
      if (SKIP.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else { try { if (statSync(p).mtimeMs >= sinceMs) out.push(relative(cwd, p)); } catch { /* vanished */ } }
    }
  };
  walk(cwd);
  return out;
}
