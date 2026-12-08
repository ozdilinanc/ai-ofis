import type { Accessory } from "./character.js";

export const LEADER_Z = -3.2;

/** Leader at the back centre; workers on an arc in front of the leader, spaced at least ~2.3 units apart. */
export function deskSpot(i: number, n: number, lead: boolean): { x: number; z: number; rotY: number } {
  if (lead) return { x: 0, z: LEADER_Z, rotY: 0 };
  const spread = n === 1 ? 0 : Math.min(150, 40 * (n - 1)) * Math.PI / 180;
  const step = n === 1 ? 0 : spread / (n - 1);
  const r = n === 1 ? 4.4 : Math.max(4.4, 1.15 / Math.sin(step / 2));
  const a = -spread / 2 + step * i;
  return { x: Math.sin(a) * r, z: LEADER_Z + Math.cos(a) * r, rotY: a * 0.5 };
}

const BRAND: Record<string, { color: string; accessory: Accessory }> = {
  claude: { color: "#d97757", accessory: "crown" },
  codex: { color: "#10a37f", accessory: "headphones" },
  gemini: { color: "#4b8bf5", accessory: "beret" },
  aistudio: { color: "#f4b400", accessory: "beret" },
};

function hash(s: string) { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
function tint(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + (255 - v) * k))).toString(16).padStart(2, "0");
  return "#" + ch(n >> 16) + ch((n >> 8) & 255) + ch(n & 255);
}

/** Colour, accessory and size for an agent id like "codex:gpt-6.2-sol", "gemini", "sub:Explore". */
export function appearanceFor(id: string): { color: string; accessory: Accessory; scale: number } {
  if (id.startsWith("sub:")) return { color: "#a77bf3", accessory: "cap", scale: 0.72 };
  const [w, m] = id.split(":");
  const b = BRAND[w];
  if (!b) return { color: `hsl(${hash(w) % 360}, 55%, 55%)`, accessory: "cap", scale: 1 };
  return { color: m ? tint(b.color, (hash(m) % 5) * 0.09) : b.color, accessory: b.accessory, scale: 1 };
}
