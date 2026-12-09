import type { AgentView } from "../reducer.js";

/** Where an agent is in the office. Desks are for work; the lounge is for workers with nothing to do. */
export type Placement =
  | { at: "lead" }
  | { at: "desk"; slot: number }
  | { at: "meeting" }
  | { at: "lounge"; spot: LoungeSpot }
  | { at: "hidden" };

export type LoungeSpot = "chessA" | "chessB" | "pingA" | "pingB" | "dart" | "arcade" | `bean${number}` | `couch${number}`;

export const familyOf = (id: string) => id.split(":")[0];

const BUSY = new Set(["working", "asking", "thinking"]);

/** Spots for idle workers: two play chess together, a lone one throws darts. */
function playSpots(n: number): LoungeSpot[] {
  if (n <= 1) return ["dart"].slice(0, n) as LoungeSpot[];
  if (n === 2) return ["chessA", "chessB"];
  if (n === 3) return ["chessA", "chessB", "dart"];
  const base: LoungeSpot[] = ["chessA", "chessB", "pingA", "pingB", "dart", "arcade"];
  for (let i = 0; base.length < n; i++) base.push(`bean${i}`);
  return base.slice(0, n);
}

/**
 * Decides who stands where. Each model that is working gets a desk (and keeps it, given the previous plan);
 * a worker with nothing running shows once, in the lounge, as its most recently used model; the rest are hidden.
 */
export function planFloor(agents: AgentView[], prev: Record<string, Placement> = {}): Record<string, Placement> {
  const out: Record<string, Placement> = {};
  const families = new Map<string, AgentView[]>();
  for (const a of agents) {
    if (a.id === "claude") { out.claude = a.status === "meeting" ? { at: "meeting" } : { at: "lead" }; continue; }
    if (!families.has(familyOf(a.id))) families.set(familyOf(a.id), []);
    families.get(familyOf(a.id))!.push(a);
  }

  const busy: string[] = [], playing: string[] = [], sleeping: string[] = [];
  for (const [, members] of [...families].sort(([x], [y]) => x.localeCompare(y))) {
    const active = members.filter(m => BUSY.has(m.status) || m.status === "meeting");
    for (const m of members) out[m.id] = { at: "hidden" };
    if (active.length) {
      for (const m of active) if (m.status === "meeting") out[m.id] = { at: "meeting" }; else busy.push(m.id);
      continue;
    }
    const present = members.filter(m => m.status !== "absent");
    if (!present.length) continue;
    const rep = [...present].sort((x, y) =>
      Number(y.status === "resting") - Number(x.status === "resting") ||
      (y.lastSeen ?? -1) - (x.lastSeen ?? -1) ||
      Number(x.id.includes(":")) - Number(y.id.includes(":")) ||
      x.id.localeCompare(y.id))[0];
    (rep.status === "resting" ? sleeping : playing).push(rep.id);
  }

  // desks: keep the slot an agent already had, give newcomers the lowest free one
  const taken = new Set<number>();
  for (const id of busy) { const p = prev[id]; if (p?.at === "desk" && !taken.has(p.slot)) { out[id] = p; taken.add(p.slot); } }
  for (const id of busy) {
    if (out[id].at === "desk") continue;
    let s = 0; while (taken.has(s)) s++;
    taken.add(s); out[id] = { at: "desk", slot: s };
  }
  playSpots(playing.length).forEach((spot, i) => (out[playing[i]] = { at: "lounge", spot }));
  sleeping.forEach((id, i) => (out[id] = { at: "lounge", spot: `couch${i}` }));
  return out;
}
