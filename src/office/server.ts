import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readEvents, watchEvents, type OfisEvent } from "../core/events.js";
import { loadState } from "../core/state.js";
import { ofisHome } from "../core/paths.js";

export const DEFAULT_PORT = 4777;
const PORT_TRIES = 11;
const WEB_DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "dist");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".woff2": "font/woff2",
};

export const officeInfoFile = () => join(ofisHome(), "office.json");

function latestWorkers(): Record<string, OfisEvent> {
  const out: Record<string, OfisEvent> = {};
  for (const e of readEvents()) if (e.kind === "worker_status" && e.from) out[e.from] = e;
  return out;
}

function sendJson(res: ServerResponse, data: unknown) {
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

/** Only requests addressed to this machine by name: blocks DNS-rebinding pages from reading the event log. */
function allowedHost(host: string | undefined, port: number): boolean {
  return !!host && [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host.toLowerCase());
}

function serveStatic(req: IncomingMessage, res: ServerResponse) {
  let urlPath: string;
  try { urlPath = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); }
  catch { res.writeHead(400).end(); return; }
  let file = normalize(join(WEB_DIST, urlPath));
  if (!file.startsWith(WEB_DIST + sep) && file !== WEB_DIST) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(WEB_DIST, "index.html");
  if (!existsSync(file)) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Ofis arayüzü henüz derlenmedi (npm run build)."); return; }
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}

export async function startOfficeServer(opts: { port?: number } = {}): Promise<{ port: number; address: string; close(): Promise<void> }> {
  const clients = new Set<ServerResponse>();
  const server = createServer((req, res) => {
    try { handle(req, res); }
    catch { if (!res.headersSent) res.writeHead(500); res.end(); }
  });
  function handle(req: IncomingMessage, res: ServerResponse) {
    const port = (server.address() as import("node:net").AddressInfo).port;
    if (!allowedHost(req.headers.host, port)) { res.writeHead(403).end(); return; }
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") { res.writeHead(200, { "content-type": "text/plain" }).end("ok"); return; }
    if (url.pathname === "/api/events") { sendJson(res, readEvents({ limit: Number(url.searchParams.get("limit") ?? 500) })); return; }
    if (url.pathname === "/api/state") { sendJson(res, { state: loadState(), workers: latestWorkers() }); return; }
    if (url.pathname === "/api/stream") {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
      res.write(": bağlandı\n\n");
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    serveStatic(req, res);
  }

  const base = opts.port ?? DEFAULT_PORT;
  let port = base;
  for (let i = 0; ; i++) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
      });
      break;
    } catch (e: any) {
      if (e.code !== "EADDRINUSE" || base === 0 || i >= PORT_TRIES - 1) throw e;
      port++;
    }
  }
  const addr = server.address() as import("node:net").AddressInfo;
  writeFileSync(officeInfoFile(), JSON.stringify({ port: addr.port, pid: process.pid }), "utf8");

  const stopWatch = watchEvents(e => { const line = `data: ${JSON.stringify(e)}\n\n`; for (const c of clients) c.write(line); });
  const beat = setInterval(() => { for (const c of clients) c.write(": nabız\n\n"); }, 15_000);

  return {
    port: addr.port, address: addr.address,
    close: () => new Promise<void>(resolve => {
      stopWatch(); clearInterval(beat);
      for (const c of clients) c.end();
      try {
        const info = JSON.parse(readFileSync(officeInfoFile(), "utf8"));
        if (info.pid === process.pid && info.port === addr.port) unlinkSync(officeInfoFile());
      } catch { /* gone */ }
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = await startOfficeServer({ port: Number(process.env.AI_OFIS_PORT ?? DEFAULT_PORT) });
  console.log(`AI Ofis: http://localhost:${s.port}`);
}
