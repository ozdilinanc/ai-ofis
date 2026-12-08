import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createCheckpoint, restoreCheckpoint } from "../../src/core/checkpoint.js";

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
