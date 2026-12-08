import { mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "../workers/process.js";

const ID_ENV = { GIT_AUTHOR_NAME: "ai-ofis", GIT_AUTHOR_EMAIL: "ai-ofis@localhost", GIT_COMMITTER_NAME: "ai-ofis", GIT_COMMITTER_EMAIL: "ai-ofis@localhost" };

// Snapshots must keep exact bytes: no CRLF/LF conversion on the way in or out.
const RAW = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "core.eol=lf"];

async function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  const r = await runProcess("git", [...RAW, ...args], { cwd, timeoutMs: 120_000, env: { ...process.env, ...env } });
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${r.stderr.trim() || r.spawnError}`);
  return r.stdout.trim();
}

async function topLevel(cwd: string): Promise<string | null> {
  const r = await runProcess("git", ["rev-parse", "--show-toplevel"], { cwd, timeoutMs: 30_000 });
  return r.code === 0 ? r.stdout.trim() : null;
}

const refName = (taskId: string) => `refs/ai-ofis/${taskId}`;

/** Snapshots tracked + untracked (non-ignored) files without touching the worktree, index or HEAD. */
export async function createCheckpoint(cwd: string, taskId: string): Promise<{ ok: true; ref: string } | { ok: false; reason: string }> {
  const root = await topLevel(cwd);
  if (!root) return { ok: false, reason: "git deposu değil, geri alma yok" };
  const tmp = mkdtempSync(join(tmpdir(), "ofis-idx-"));
  try {
    const env = { GIT_INDEX_FILE: join(tmp, "index") };
    await git(root, ["add", "-A"], env);
    const tree = await git(root, ["write-tree"], env);
    const head = await runProcess("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, timeoutMs: 30_000 });
    const parent = head.code === 0 ? ["-p", head.stdout.trim()] : [];
    const sha = await git(root, ["commit-tree", tree, ...parent, "-m", `ai-ofis checkpoint ${taskId}`], ID_ENV);
    await git(root, ["update-ref", refName(taskId), sha]);
    return { ok: true, ref: refName(taskId) };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Restores the worktree to the snapshot; removes non-ignored files that did not exist then. Index and HEAD stay as they are. */
export async function restoreCheckpoint(cwd: string, taskId: string): Promise<{ restored: string[]; removed: string[] }> {
  const root = await topLevel(cwd);
  if (!root) throw new Error("git deposu değil");
  const sha = await git(root, ["rev-parse", "--verify", refName(taskId)]);
  const snap = new Set((await git(root, ["ls-tree", "-r", "--name-only", sha])).split("\n").filter(Boolean));
  const now = (await git(root, ["ls-files", "-co", "--exclude-standard"])).split("\n").filter(Boolean);
  const removed = [...new Set(now)].filter(f => !snap.has(f)).sort();
  for (const f of removed) { try { unlinkSync(join(root, f)); } catch { /* already gone */ } }
  await git(root, ["restore", `--source=${sha}`, "--worktree", "--", "."]);
  return { restored: [...snap].sort(), removed };
}
