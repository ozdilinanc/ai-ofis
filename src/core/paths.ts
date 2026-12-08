import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** State directory: $AI_OFIS_HOME or ~/.ai-ofis (created if missing). */
export function ofisHome(): string {
  const dir = process.env.AI_OFIS_HOME ?? join(homedir(), ".ai-ofis");
  mkdirSync(dir, { recursive: true });
  return dir;
}
