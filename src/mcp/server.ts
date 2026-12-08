import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { makeContext, type ToolContext } from "./context.js";
import { registerEkipDurumu } from "./tools/ekip-durumu.js";
import { registerGorevVer } from "./tools/gorev-ver.js";
import { registerGorselUret } from "./tools/gorsel-uret.js";
import { registerToplanti } from "./tools/toplanti.js";
import { registerGeriAl, registerLimitAyarla, registerPuanla } from "./tools/puanla.js";

export function createServer(p: Partial<Pick<ToolContext, "adapters" | "session" | "project" | "cwd" | "rng" | "now">> = {}): McpServer {
  const ctx = makeContext(p);
  const server = new McpServer({ name: "ofis", version: "0.1.0" });
  registerEkipDurumu(server, ctx);
  registerGorevVer(server, ctx);
  registerGorselUret(server, ctx);
  registerToplanti(server, ctx);
  registerPuanla(server, ctx);
  registerGeriAl(server, ctx);
  registerLimitAyarla(server, ctx);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await createServer().connect(new StdioServerTransport());
}
