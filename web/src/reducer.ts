import type { AgentId, OfisEvent } from "../../src/core/events.js";

export type AgentStatus = "idle" | "working" | "thinking" | "asking" | "resting" | "absent" | "meeting";
export interface AgentView { id: AgentId; label: string; status: AgentStatus; restUntil?: string; bubble?: { text: string; until: number }; lastTaskId?: string; note?: string; project?: string; lastSeen?: number }
export interface Packet { id: string; from: AgentId; to: AgentId; kind: "task" | "result" | "question" | "answer"; born: number }
export interface TaskView { title: string; to: AgentId; status: string; files: string[]; durationMs?: number; score?: number; lastText?: string; reason?: string; project?: string }
export interface OfficeState {
  agents: Record<AgentId, AgentView>; packets: Packet[]; skillsUsed: Record<string, number>;
  activeSkill?: { name: string; until: number }; interns: AgentId[];
  tasks: Record<string, TaskView>; meeting?: { participants: AgentId[] }; project?: string;
}

export const BUBBLE_MS = 3500, PACKET_MS = 1500, SKILL_MS = 4000;
const NOT_AGENTS = new Set(["kullanici"]);

export function labelFor(id: AgentId): string {
  if (id === "claude") return "Claude · lider";
  if (id.startsWith("sub:")) return id.slice(4);
  const [w, m] = id.split(":");
  const name = w === "aistudio" ? "AI Studio" : w.charAt(0).toUpperCase() + w.slice(1);
  return m ? `${name} · ${m}` : name;
}

export function initialState(): OfficeState {
  return { agents: { claude: { id: "claude", label: labelFor("claude"), status: "idle" } }, packets: [], skillsUsed: {}, interns: [], tasks: {} };
}

const clip = (s: string | undefined, n = 60) => { const t = (s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

export function reduce(prev: OfficeState, e: OfisEvent, now: number): OfficeState {
  const s: OfficeState = structuredClone(prev);
  const agent = (id?: AgentId) => {
    if (!id || NOT_AGENTS.has(id) || id.startsWith("sub:")) return undefined;
    return (s.agents[id] ??= { id, label: labelFor(id), status: "idle" });
  };
  const say = (id: AgentId | undefined, text: string | undefined) => { const a = agent(id); if (a && text) a.bubble = { text: clip(text), until: now + BUBBLE_MS }; };
  const packet = (kind: Packet["kind"]) => { if (e.from && e.to) s.packets.push({ id: e.id, from: e.from, to: e.to, kind, born: now }); };
  const setStatus = (id: AgentId | undefined, st: AgentStatus) => { const a = agent(id); if (a) a.status = st; };
  const task = () => (e.taskId ? s.tasks[e.taskId] : undefined);
  s.project = e.project ?? s.project;

  switch (e.kind) {
    case "task_assigned":
      setStatus(e.to, "working"); Object.assign(agent(e.to)!, { lastTaskId: e.taskId, project: projectKey(e), lastSeen: Date.parse(e.ts) || now });
      packet("task"); say("claude", `${labelFor(e.to!).split(" · ")[0]}: ${e.text}`);
      if (e.taskId) s.tasks[e.taskId] = { title: e.text ?? "", to: e.to!, status: "çalışıyor", files: [], reason: e.meta?.reason as string | undefined, project: projectKey(e) };
      break;
    case "task_question":
      setStatus(e.from, "asking"); packet("question"); say(e.from, `❓ ${e.text}`);
      if (task()) task()!.status = "soru soruyor";
      break;
    case "task_answered":
      setStatus(e.to, "working"); packet("answer"); say("claude", e.text);
      if (task()) task()!.status = "çalışıyor";
      break;
    case "task_done":
      setStatus(e.from, "idle"); packet("result"); say(e.from, "bitti ✓"); if (agent(e.from)) delete agent(e.from)!.project;
      if (task()) Object.assign(task()!, { status: "bitti", files: e.files ?? [], durationMs: e.durationMs, lastText: e.text });
      break;
    case "task_failed":
      setStatus(e.from, "idle"); say(e.from, "olmadı ✗"); if (agent(e.from)) delete agent(e.from)!.project;
      if (task()) Object.assign(task()!, { status: "hata", lastText: e.text });
      break;
    case "task_scored":
      if (task()) task()!.score = e.score;
      say("claude", `${"★".repeat(e.score ?? 0)}`);
      break;
    case "worker_cooldown": {
      const a = agent(e.from); if (a) { a.status = "resting"; a.restUntil = e.meta?.until as string | undefined; }
      break;
    }
    case "worker_status": {
      // The leader's roster: workers or models that left the team (ended subscription, retired model) leave the office.
      if (Array.isArray(e.meta?.roster)) {
        const keep = new Set(e.meta.roster as string[]);
        for (const id of Object.keys(s.agents)) if (id !== "claude" && !keep.has(id)) delete s.agents[id];
        break;
      }
      const a = agent(e.from); if (!a) break;
      a.note = e.text;
      if (e.meta?.available === false) a.status = "absent";
      else if (/^dinleniyor/.test(e.text ?? "")) { a.status = "resting"; a.restUntil = (e.meta?.until as string) ?? a.restUntil; }
      else if (e.text === "müsait" && a.status === "working") {
        // The server says it is not running anything: a task left over from a crashed or closed session.
        a.status = "idle";
        for (const t of Object.values(s.tasks)) if (t.to === a.id && t.status === "çalışıyor") t.status = "yarım kaldı";
      }
      else if (a.status === "absent" || a.status === "resting") a.status = "idle";
      break;
    }
    case "skill_use":
      s.skillsUsed[e.text ?? "skill"] = (s.skillsUsed[e.text ?? "skill"] ?? 0) + 1;
      s.activeSkill = { name: e.text ?? "skill", until: now + SKILL_MS };
      break;
    case "subagent_start": if (e.to && !s.interns.includes(e.to)) s.interns.push(e.to); break;
    case "subagent_stop": { const i = s.interns.indexOf(e.from ?? ""); if (i >= 0) s.interns.splice(i, 1); break; }
    case "meeting_start": {
      const ps = (e.meta?.participants as AgentId[]) ?? [];
      s.meeting = { participants: ps }; ps.forEach(p => setStatus(p, "meeting")); say("claude", `Toplantı: ${e.text ?? ""}`);
      break;
    }
    case "meeting_turn": say(e.from, e.text); break;
    case "meeting_end": (s.meeting?.participants ?? []).forEach(p => setStatus(p, "idle")); s.meeting = undefined; break;
    case "user_prompt": setStatus("claude", "thinking"); break;
    case "tool_use": if (s.agents.claude.status === "idle") setStatus("claude", "working"); break;
    case "needs_user": setStatus("claude", "asking"); say("claude", e.text); break;
    case "checkpoint_restored": say("claude", "↩ geri alındı"); break;
    case "session_start": setStatus("claude", "idle"); break;
    default: return prev;
  }
  return s;
}

// ---------- several projects, one office ----------
// Limits, cooldowns and the roster belong to the user's accounts, not to one project: they show in every view.
const ACCOUNT_WIDE = new Set(["worker_status", "worker_cooldown"]);

/** What tells projects apart: the full folder path; old events without one fall back to the folder name. */
export const projectKey = (e: Pick<OfisEvent, "project" | "projectPath">): string => e.projectPath ?? e.project;

export interface ProjectRef { key: string; label: string }

/**
 * Projects seen in the log, most recently active first. The label is the folder name; when two folders
 * share a name (C:/isler/backend, C:/okul/backend) the parent folder is added: "backend · isler".
 */
export function projectsOf(events: OfisEvent[]): ProjectRef[] {
  const names = new Map<string, string>();   // key → folder name, most recent first
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]; if (!e.project) continue;
    const k = projectKey(e); if (!names.has(k)) names.set(k, e.project);
  }
  const count = new Map<string, number>();
  for (const n of names.values()) count.set(n, (count.get(n) ?? 0) + 1);
  return [...names].map(([key, name]) => {
    if ((count.get(name) ?? 0) < 2 || key === name) return { key, label: name };
    const parts = key.split("/").filter(Boolean);
    return { key, label: `${name} · ${parts.at(-2) ?? key}` };
  });
}

/** Whether an event belongs in the view for `filter` (a project key; undefined = all projects). */
export function visibleFor(e: OfisEvent, filter: string | undefined): boolean {
  return !filter || projectKey(e) === filter || ACCOUNT_WIDE.has(e.kind);
}

/** Builds the office for one project (or all) from history: no packets, no bubbles. */
export function replay(events: OfisEvent[], filter: string | undefined, now: number): OfficeState {
  let s = initialState();
  for (const e of events) if (visibleFor(e, filter)) s = reduce(s, e, now - 60_000);
  s = tick({ ...s, packets: [] }, now);
  return { ...s, project: filter };
}

/** Time-based expiry: bubbles, packets, active skill, finished rests. Returns prev when nothing changed. */
export function tick(prev: OfficeState, now: number): OfficeState {
  let changed = false;
  const s: OfficeState = { ...prev, agents: { ...prev.agents } };
  for (const [id, a] of Object.entries(prev.agents)) {
    let b = a;
    if (a.bubble && a.bubble.until <= now) { b = { ...b, bubble: undefined }; }
    if (a.status === "resting" && a.restUntil && Date.parse(a.restUntil) <= now) b = { ...b, status: "idle", restUntil: undefined };
    if (b !== a) { s.agents[id] = b; changed = true; }
  }
  const packets = prev.packets.filter(p => now - p.born < PACKET_MS);
  if (packets.length !== prev.packets.length) { s.packets = packets; changed = true; }
  if (prev.activeSkill && prev.activeSkill.until <= now) { s.activeSkill = undefined; changed = true; }
  return changed ? s : prev;
}
