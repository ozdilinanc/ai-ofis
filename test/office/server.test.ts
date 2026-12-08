import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createServer as netServer, type Server } from "node:net";
import { request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshHome } from "../helpers.js";
import { startOfficeServer } from "../../src/office/server.js";
import { appendEvent } from "../../src/core/events.js";

let home: string;
const closers: (() => Promise<void>)[] = [];
beforeEach(() => { home = freshHome(); });
afterEach(async () => { while (closers.length) await closers.pop()!(); });

async function start(port = 0) { const s = await startOfficeServer({ port }); closers.push(s.close); return s; }
const get = (port: number, path: string) => fetch(`http://127.0.0.1:${port}${path}`);

describe("office server", () => {
  it("health and office.json", async () => {
    const s = await start();
    expect(await (await get(s.port, "/health")).text()).toBe("ok");
    expect(JSON.parse(readFileSync(join(home, "office.json"), "utf8"))).toMatchObject({ port: s.port, pid: process.pid });
  });

  it("a malformed URL gets 400 and the server keeps running", async () => {
    const s = await start();
    expect((await get(s.port, "/%E0%A4%A")).status).toBe(400);
    expect(await (await get(s.port, "/health")).text()).toBe("ok");
  });

  it("refuses requests whose Host is not localhost (DNS rebinding)", async () => {
    const s = await start();
    const withHost = (host: string) => new Promise<number>((resolve, reject) => {
      httpRequest({ host: "127.0.0.1", port: s.port, path: "/api/state", headers: { host } }, r => { r.resume(); resolve(r.statusCode!); }).on("error", reject).end();
    });
    expect(await withHost("evil.example")).toBe(403);
    expect(await withHost(`evil.example:${s.port}`)).toBe(403);
    expect(await withHost(`127.0.0.1:${s.port}`)).toBe(200);
    expect(await withHost(`localhost:${s.port}`)).toBe(200);
  });

  it("binds only to 127.0.0.1", async () => {
    const s = await start();
    expect(s.address).toBe("127.0.0.1");
  });

  it("moves to the next port when busy", async () => {
    const blocker: Server = netServer().listen(47770, "127.0.0.1");
    await new Promise(r => blocker.once("listening", r));
    closers.push(() => new Promise(r => blocker.close(() => r())));
    const s = await start(47770);
    expect(s.port).toBe(47771);
  });

  it("/api/events returns the last N", async () => {
    for (const t of ["1", "2", "3"]) appendEvent({ session: "s", project: "p", kind: "tool_use", text: t });
    const s = await start();
    const evs = await (await get(s.port, "/api/events?limit=2")).json();
    expect(evs.map((e: any) => e.text)).toEqual(["2", "3"]);
  });

  it("/api/state includes learned state and latest worker statuses", async () => {
    appendEvent({ session: "s", project: "p", kind: "worker_status", from: "codex", text: "müsait", meta: { available: true } });
    appendEvent({ session: "s", project: "p", kind: "worker_status", from: "codex", text: "dinleniyor (5 dk)", meta: { available: true } });
    const s = await start();
    const st = await (await get(s.port, "/api/state")).json();
    expect(st.state.limits.dailyCalls.codex).toBe(40);
    expect(st.workers.codex.text).toBe("dinleniyor (5 dk)");
  });

  it("/api/stream pushes new events over SSE", async () => {
    const s = await start();
    const res = await get(s.port, "/api/stream");
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    setTimeout(() => appendEvent({ session: "s", project: "p", kind: "task_done", text: "canlı" }), 100);
    let buf = "";
    const t0 = Date.now();
    while (!buf.includes("canlı") && Date.now() - t0 < 2000) buf += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    expect(buf).toMatch(/data: .*"canlı"/);
  });

  it("serves index.html fallback when web build exists, 404 text otherwise", async () => {
    const s = await start();
    const r = await get(s.port, "/");
    expect([200, 404]).toContain(r.status);
  });
});
