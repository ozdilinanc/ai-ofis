import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export function freshHome(): string {
  const d = mkdtempSync(join(tmpdir(), "ofis-test-"));
  process.env.AI_OFIS_HOME = d;
  return d;
}
