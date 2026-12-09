import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createCheckpoint, restoreCheckpoint, sealCheckpoint } from "../../src/core/checkpoint.js";

const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });
function repo(commit = true): string {
  const d = mkdtempSync(join(tmpdir(), "ckpt-"));
  git(d, "init", "-q"); git(d, "config", "user.email", "t@t"); git(d, "config", "user.name", "t");
  git(d, "config", "core.autocrlf", "false");
  writeFileSync(join(d, ".gitignore"), "ignored.txt\n");
  writeFileSync(join(d, "a.txt"), "A\n");
  writeFileSync(join(d, "b.txt"), "B\n");
  if (commit) { git(d, "add", "-A"); git(d, "commit", "-qm", "init"); }
  return d;
}

describe("checkpoints", () => {
  it("restores modified, added and deleted files in a clean repo", async () => {
    const d = repo();
    const before = git(d, "status", "--porcelain");
    const c = await createCheckpoint(d, "t1");
    expect(c.ok).toBe(true);
    writeFileSync(join(d, "a.txt"), "değişti\n");
    writeFileSync(join(d, "yeni.txt"), "yeni\n");
    unlinkSync(join(d, "b.txt"));
    writeFileSync(join(d, "ignored.txt"), "dokunma\n");
    const r = await restoreCheckpoint(d, "t1");
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("A\n");
    expect(existsSync(join(d, "b.txt"))).toBe(true);
    expect(existsSync(join(d, "yeni.txt"))).toBe(false);
    expect(existsSync(join(d, "ignored.txt"))).toBe(true);
    expect(r.removed).toEqual(["yeni.txt"]);
    expect(git(d, "status", "--porcelain")).toBe(before);
  });

  it("keeps uncommitted edits that existed before the checkpoint", async () => {
    const d = repo();
    writeFileSync(join(d, "a.txt"), "kirli\n");
    writeFileSync(join(d, "taslak.txt"), "izlenmeyen\n");
    await createCheckpoint(d, "t2");
    writeFileSync(join(d, "a.txt"), "işçi bozdu\n");
    unlinkSync(join(d, "taslak.txt"));
    await restoreCheckpoint(d, "t2");
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("kirli\n");
    expect(readFileSync(join(d, "taslak.txt"), "utf8")).toBe("izlenmeyen\n");
  });

  it("works in a repo with no commits", async () => {
    const d = repo(false);
    expect((await createCheckpoint(d, "t3")).ok).toBe(true);
    writeFileSync(join(d, "a.txt"), "x\n");
    await restoreCheckpoint(d, "t3");
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("A\n");
  });

  it("restores exact bytes (LF and CRLF) even with core.autocrlf=true", async () => {
    const d = repo();
    git(d, "config", "core.autocrlf", "true");
    const LF = ["bir", "iki", ""].join(String.fromCharCode(10));
    const CRLF = ["bir", "iki", ""].join(String.fromCharCode(13, 10));
    writeFileSync(join(d, "lf.txt"), LF);
    writeFileSync(join(d, "crlf.txt"), CRLF);
    await createCheckpoint(d, "eol");
    writeFileSync(join(d, "lf.txt"), "x"); writeFileSync(join(d, "crlf.txt"), "x");
    await restoreCheckpoint(d, "eol");
    expect(readFileSync(join(d, "lf.txt"), "utf8")).toBe(LF);
    expect(readFileSync(join(d, "crlf.txt"), "utf8")).toBe(CRLF);
  });

  it("never deletes a committed file that matches .gitignore", async () => {
    const d = repo();
    writeFileSync(join(d, ".gitignore"), "ignored.txt\n*.env\n");
    writeFileSync(join(d, "secret.env"), "KEY=1\n");
    git(d, "add", "-f", "secret.env"); git(d, "add", ".gitignore"); git(d, "commit", "-qm", "env");
    await createCheckpoint(d, "ign");
    writeFileSync(join(d, "a.txt"), "işçi\n");
    const r = await restoreCheckpoint(d, "ign");
    expect(readFileSync(join(d, "secret.env"), "utf8")).toBe("KEY=1\n");
    expect(r.removed).not.toContain("secret.env");
  });

  it("removes a new file with a Turkish name and reports it readably", async () => {
    const d = repo();
    await createCheckpoint(d, "tr");
    writeFileSync(join(d, "yeni-ğüş.txt"), "x\n");
    const r = await restoreCheckpoint(d, "tr");
    expect(existsSync(join(d, "yeni-ğüş.txt"))).toBe(false);
    expect(r.removed).toEqual(["yeni-ğüş.txt"]);
  });

  it("after sealing, undo reverts only the worker's changes and keeps later edits by others", async () => {
    const d = repo();
    await createCheckpoint(d, "w");
    writeFileSync(join(d, "a.txt"), "işçi yazdı\n");
    writeFileSync(join(d, "isci.txt"), "işçi\n");
    await sealCheckpoint(d, "w");
    writeFileSync(join(d, "b.txt"), "lider sonra düzeltti\n");
    writeFileSync(join(d, "lider.txt"), "lider\n");
    const r = await restoreCheckpoint(d, "w");
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("A\n");
    expect(existsSync(join(d, "isci.txt"))).toBe(false);
    expect(readFileSync(join(d, "b.txt"), "utf8")).toBe("lider sonra düzeltti\n");
    expect(readFileSync(join(d, "lider.txt"), "utf8")).toBe("lider\n");
    expect(r).toMatchObject({ restored: ["a.txt"], removed: ["isci.txt"], skipped: [] });
  });

  it("after sealing, a file someone changed again is left alone and reported", async () => {
    const d = repo();
    await createCheckpoint(d, "w2");
    writeFileSync(join(d, "a.txt"), "işçi yazdı\n");
    await sealCheckpoint(d, "w2");
    writeFileSync(join(d, "a.txt"), "lider üstüne yazdı\n");
    const r = await restoreCheckpoint(d, "w2");
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("lider üstüne yazdı\n");
    expect(r.skipped).toEqual(["a.txt"]);
  });

  it("not a repo → ok:false with Turkish reason", async () => {
    const d = mkdtempSync(join(tmpdir(), "norepo-"));
    expect(await createCheckpoint(d, "t4")).toEqual({ ok: false, reason: "git deposu değil, geri alma yok" });
  });

  it("does not touch index or status when creating", async () => {
    const d = repo();
    writeFileSync(join(d, "a.txt"), "kirli\n");
    git(d, "add", "a.txt");
    writeFileSync(join(d, "c.txt"), "yeni\n");
    const st = git(d, "status", "--porcelain"), idx = git(d, "diff", "--cached", "--name-only");
    await createCheckpoint(d, "t5");
    expect(git(d, "status", "--porcelain")).toBe(st);
    expect(git(d, "diff", "--cached", "--name-only")).toBe(idx);
  });
});

// Two workers at once in one repo: undoing one must not undo the other's files.
describe("checkpoints with tasks that ran at the same time", () => {
  it("files the other task changed are left alone (listed as skipped)", async () => {
    const d = repo();
    await createCheckpoint(d, "A");
    await createCheckpoint(d, "B");
    writeFileSync(join(d, "b.txt"), "B işçisi\n");
    await sealCheckpoint(d, "B");                     // B finishes first
    writeFileSync(join(d, "a.txt"), "A işçisi\n");
    await sealCheckpoint(d, "A");
    const r = await restoreCheckpoint(d, "A", { others: ["B"] });
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("A\n");
    expect(readFileSync(join(d, "b.txt"), "utf8")).toBe("B işçisi\n");
    expect(r.restored).toEqual(["a.txt"]);
    expect(r.skipped).toEqual(["b.txt"]);
  });

  it("refuses while a task that ran at the same time has not finished", async () => {
    const d = repo();
    await createCheckpoint(d, "A");
    await createCheckpoint(d, "B");                   // B never sealed: still running
    writeFileSync(join(d, "a.txt"), "A işçisi\n");
    await sealCheckpoint(d, "A");
    await expect(restoreCheckpoint(d, "A", { others: ["B"] })).rejects.toThrow(/bitmeden/);
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("A işçisi\n");
  });
});
