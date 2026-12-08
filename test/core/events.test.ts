import { describe, it, expect, beforeEach } from "vitest";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fork } from "node:child_process";
import { freshHome } from "../helpers.js";
import { appendEvent, readEvents, watchEvents } from "../../src/core/events.js";
import { ofisHome } from "../../src/core/paths.js";

let home: string;
beforeEach(() => { home = freshHome(); });

describe("event log", () => {
  it("ofisHome uses AI_OFIS_HOME", () => { expect(ofisHome()).toBe(home); });

  it("appends and reads back an event with id and ts", () => {
    const e = appendEvent({ session: "s1", project: "p", kind: "user_prompt", text: "merhaba" });
    const all = readEvents();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: "user_prompt", text: "merhaba", id: e.id });
    expect(typeof all[0].ts).toBe("string");
  });

  it("round-trips Turkish text exactly", () => {
    appendEvent({ session: "s", project: "p", kind: "task_assigned", text: "Görseli üret: ğüşiöç" });
    expect(readEvents()[0].text).toBe("Görseli üret: ğüşiöç");
  });

  it("skips malformed lines", () => {
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "a" });
    appendFileSync(join(home, "events.jsonl"), "{bozuk satır\n");
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "b" });
    expect(readEvents().map(e => e.text)).toEqual(["a", "b"]);
  });

  it("readEvents sinceId returns only later events", () => {
    const a = appendEvent({ session: "s", project: "p", kind: "tool_use", text: "1" });
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "2" });
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "3" });
    expect(readEvents({ sinceId: a.id }).map(e => e.text)).toEqual(["2", "3"]);
  });

  it("readEvents limit returns the last N", () => {
    for (const t of ["1", "2", "3"]) appendEvent({ session: "s", project: "p", kind: "tool_use", text: t });
    expect(readEvents({ limit: 2 }).map(e => e.text)).toEqual(["2", "3"]);
  });

  it("survives 4 concurrent writers", async () => {
    const runs = Array.from({ length: 4 }, () => new Promise<void>((res, rej) => {
      const c = fork(join(__dirname, "../fixtures/append-many.ts"), ["200"], { execArgv: ["--import", "tsx"], env: { ...process.env } });
      c.on("exit", code => code === 0 ? res() : rej(new Error("exit " + code)));
    }));
    await Promise.all(runs);
    const lines = readFileSync(join(home, "events.jsonl"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(800);
    expect(readEvents()).toHaveLength(800);
  });

  it("watchEvents keeps a multi-byte character split across two writes intact", async () => {
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "old" });
    const got: string[] = [];
    const stop = watchEvents(e => got.push(e.text ?? ""), 50);
    const line = Buffer.from(JSON.stringify({ id: "x1", ts: "t", session: "s", project: "p", kind: "tool_use", text: "ağaç" }) + "\n", "utf8");
    const mid = line.indexOf(Buffer.from("ğ", "utf8")) + 1; // inside the 2-byte "ğ"
    appendFileSync(join(home, "events.jsonl"), line.subarray(0, mid));
    await new Promise(r => setTimeout(r, 200));
    appendFileSync(join(home, "events.jsonl"), line.subarray(mid));
    await new Promise(r => setTimeout(r, 200));
    stop();
    expect(got).toEqual(["ağaç"]);
  });

  it("watchEvents delivers new events", async () => {
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "old" });
    const got: string[] = [];
    const stop = watchEvents(e => got.push(e.text ?? ""));
    appendEvent({ session: "s", project: "p", kind: "tool_use", text: "new" });
    await new Promise(r => setTimeout(r, 800));
    stop();
    expect(got).toEqual(["new"]);
  });
});
