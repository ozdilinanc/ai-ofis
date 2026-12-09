import { existsSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "../workers/process.js";

const ID_ENV = { GIT_AUTHOR_NAME: "ai-ofis", GIT_AUTHOR_EMAIL: "ai-ofis@localhost", GIT_COMMITTER_NAME: "ai-ofis", GIT_COMMITTER_EMAIL: "ai-ofis@localhost" };

// Snapshots must keep exact bytes (no CRLF/LF conversion) and paths must come back unquoted (Turkish names).
const RAW = ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "core.eol=lf", "-c", "core.quotePath=false"];

async function gitRaw(cwd: string, args: string[], opts: { env?: NodeJS.ProcessEnv; stdin?: string } = {}) {
  const r = await runProcess("git", [...RAW, ...args], { cwd, timeoutMs: 120_000, stdin: opts.stdin, env: { ...process.env, ...opts.env } });
  if (r.code !== 0) throw new Error(`git ${args[0]}: ${r.stderr.trim() || r.spawnError}`);
  return r.stdout;
}
const git = async (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) => (await gitRaw(cwd, args, { env })).trim();
const split0 = (s: string) => s.split("\0").filter(Boolean);

async function topLevel(cwd: string): Promise<string | null> {
  const r = await runProcess("git", ["rev-parse", "--show-toplevel"], { cwd, timeoutMs: 30_000 });
  return r.code === 0 ? r.stdout.trim() : null;
}
async function headSha(root: string): Promise<string | null> {
  const h = await runProcess("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, timeoutMs: 30_000 });
  return h.code === 0 ? h.stdout.trim() : null;
}

const refName = (taskId: string) => `refs/ai-ofis/${taskId}`;
const afterRef = (taskId: string) => `refs/ai-ofis/${taskId}-after`;

/** Commits the current worktree (HEAD's files + every non-ignored change) to `ref`, without touching worktree, index or HEAD. */
async function snapshot(root: string, taskId: string, ref: string): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), "ofis-idx-"));
  try {
    const env = { GIT_INDEX_FILE: join(tmp, "index") };
    const head = await headSha(root);
    // Start from HEAD so committed files that match .gitignore are part of the snapshot too.
    if (head) await git(root, ["read-tree", head], env);
    await git(root, ["add", "-A"], env);
    const tree = await git(root, ["write-tree"], env);
    const sha = await git(root, ["commit-tree", tree, ...(head ? ["-p", head] : []), "-m", `ai-ofis checkpoint ${taskId}`], ID_ENV);
    await git(root, ["update-ref", ref, sha]);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Snapshot before a worker starts. */
export async function createCheckpoint(cwd: string, taskId: string): Promise<{ ok: true; ref: string } | { ok: false; reason: string }> {
  const root = await topLevel(cwd);
  if (!root) return { ok: false, reason: "git deposu değil, geri alma yok" };
  await snapshot(root, taskId, refName(taskId));
  return { ok: true, ref: refName(taskId) };
}

/** Snapshot after the worker returns, so undo can tell the worker's changes from later ones. Safe to call again after a resume. */
export async function sealCheckpoint(cwd: string, taskId: string): Promise<void> {
  const root = await topLevel(cwd);
  if (!root) return;
  const before = await runProcess("git", ["rev-parse", "--verify", "-q", refName(taskId)], { cwd: root, timeoutMs: 30_000 });
  if (before.code !== 0) return;
  await snapshot(root, taskId, afterRef(taskId));
}

async function blobs(root: string, sha: string): Promise<Map<string, string>> {
  // "<mode> blob <sha>\t<path>\0"
  return new Map(split0(await gitRaw(root, ["ls-tree", "-r", "-z", sha])).map(e => {
    const tab = e.indexOf("\t");
    return [e.slice(tab + 1), e.slice(0, tab).split(" ")[2]] as [string, string];
  }));
}

async function restorePaths(root: string, sha: string, paths: string[]) {
  if (paths.length) await gitRaw(root, ["restore", `--source=${sha}`, "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul"], { stdin: paths.join("\0") });
}
function removeFiles(root: string, paths: string[]) {
  for (const f of paths) { try { unlinkSync(join(root, f)); } catch { /* already gone */ } }
}

export interface RestoreResult { restored: string[]; removed: string[]; skipped: string[] }

/**
 * Undoes a worker task. When the task was sealed, only the files the worker changed are put back,
 * and a file someone changed again after the worker is left alone (listed in `skipped`).
 * Without a seal (task never returned), the whole worktree goes back to the pre-task snapshot.
 */
export async function restoreCheckpoint(cwd: string, taskId: string, opts: { others?: string[] } = {}): Promise<RestoreResult> {
  const root = await topLevel(cwd);
  if (!root) throw new Error("git deposu değil");
  const before = await git(root, ["rev-parse", "--verify", refName(taskId)]);
  const sealed = await runProcess("git", ["rev-parse", "--verify", "-q", afterRef(taskId)], { cwd: root, timeoutMs: 30_000 });

  // Tasks that ran at the same time in this repo: their changes sit inside this task's snapshots too.
  const foreign = new Set<string>();
  for (const o of opts.others ?? []) {
    const ob = await runProcess("git", ["rev-parse", "--verify", "-q", refName(o)], { cwd: root, timeoutMs: 30_000 });
    if (ob.code !== 0) continue;   // no undo point (not a git task): nothing of its own to protect
    const oa = await runProcess("git", ["rev-parse", "--verify", "-q", afterRef(o)], { cwd: root, timeoutMs: 30_000 });
    if (oa.code !== 0) throw new Error(`aynı anda çalışan ${o} görevi bitmeden bu görev geri alınamaz`);
    for (const p of split0(await gitRaw(root, ["diff-tree", "-r", "-z", "--no-renames", "--name-only", ob.stdout.trim(), oa.stdout.trim()]))) foreign.add(p);
  }
  if (sealed.code !== 0 && opts.others?.length) throw new Error("görev hiç bitmemiş ve aynı anda başka işler de çalışmış; tüm klasörü geri almak onların işini de silerdi");

  if (sealed.code !== 0) {
    const snap = await blobs(root, before);
    const now = split0(await gitRaw(root, ["ls-files", "-co", "--exclude-standard", "-z"]));
    const removed = [...new Set(now)].filter(f => !snap.has(f)).sort();
    removeFiles(root, removed);
    await git(root, ["restore", `--source=${before}`, "--worktree", "--", "."]);
    return { restored: [...snap.keys()].sort(), removed, skipped: [] };
  }

  const after = sealed.stdout.trim();
  const changed = split0(await gitRaw(root, ["diff-tree", "-r", "-z", "--no-renames", "--name-only", before, after]));
  const [b, a] = await Promise.all([blobs(root, before), blobs(root, after)]);
  const present = changed.filter(p => existsSync(join(root, p)));
  const hashes = present.length
    ? (await gitRaw(root, ["hash-object", "--no-filters", "--stdin-paths"], { stdin: present.join("\n") + "\n" })).split("\n").filter(Boolean)
    : [];
  const current = new Map(present.map((p, i) => [p, hashes[i]]));

  const restored: string[] = [], removed: string[] = [], skipped: string[] = [];
  for (const p of changed.sort()) {
    if (current.get(p) !== a.get(p) || foreign.has(p)) { skipped.push(p); continue; }  // changed again later, or another task's file
    (b.has(p) ? restored : removed).push(p);
  }
  removeFiles(root, removed);
  await restorePaths(root, before, restored);
  return { restored, removed, skipped };
}
