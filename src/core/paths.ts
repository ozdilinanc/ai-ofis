import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix, win32 } from "node:path";

/** State directory: $AI_OFIS_HOME or ~/.ai-ofis (created if missing). */
export function ofisHome(): string {
  const dir = process.env.AI_OFIS_HOME ?? join(homedir(), ".ai-ofis");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * A project as the office sees it: `project` is the folder name shown to people, `projectPath` tells
 * same-named folders apart (C:/isler/backend vs C:/okul/backend). One spelling per folder: forward slashes,
 * no trailing separator, and lower case on Windows, where paths are case-insensitive.
 */
export function projectRef(cwd: string, platform: string = process.platform): { project: string; projectPath: string } {
  const win = platform === "win32";
  const full = (win ? win32 : posix).resolve(cwd);
  let key = win ? full.replace(/\\/g, "/").toLowerCase() : full;
  if (key.length > 1 && !/^[a-z]:\/$/.test(key)) key = key.replace(/\/+$/, "");
  const name = (win ? win32 : posix).basename(full) || key;
  return { project: name, projectPath: key };
}
