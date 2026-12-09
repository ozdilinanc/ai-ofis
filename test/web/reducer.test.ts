import { describe, it, expect } from "vitest";
import { initialState, reduce, tick, labelFor, projectsOf, visibleFor, replay } from "../../web/src/reducer.js";
import type { OfisEvent } from "../../src/core/events.js";

let n = 0;
const ev = (p: Partial<OfisEvent>): OfisEvent => ({ id: `e${++n}`, ts: "t", session: "s", project: "focus", kind: "tool_use", ...p } as OfisEvent);
const T = 1_000_000;

describe("office reducer", () => {
  it("starts with only the leader", () => {
    expect(Object.keys(initialState().agents)).toEqual(["claude"]);
  });

  it("labels", () => {
    expect(labelFor("claude")).toBe("Claude · lider");
    expect(labelFor("codex:gpt-6.2-sol")).toBe("Codex · gpt-6.2-sol");
    expect(labelFor("gemini")).toBe("Gemini");
    expect(labelFor("aistudio:gemini-4-flash")).toBe("AI Studio · gemini-4-flash");
    expect(labelFor("sub:Explore")).toBe("Explore");
  });

  it("task_assigned → worker working, task packet, bubble on leader, task recorded", () => {
    const s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "t1", text: "Robot çiz" }), T);
    expect(s.agents.codex.status).toBe("working");
    expect(s.packets).toEqual([expect.objectContaining({ from: "claude", to: "codex", kind: "task" })]);
    expect(s.agents.claude.bubble?.text).toContain("Robot çiz");
    expect(s.tasks.t1).toMatchObject({ title: "Robot çiz", to: "codex", status: "çalışıyor" });
  });

  it("task_question → worker asking with question packet", () => {
    let s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "t1", text: "x" }), T);
    s = reduce(s, ev({ kind: "task_question", from: "codex", to: "claude", taskId: "t1", text: "hangi renk?" }), T);
    expect(s.agents.codex.status).toBe("asking");
    expect(s.agents.codex.bubble?.text).toContain("hangi renk?");
    expect(s.packets.at(-1)).toMatchObject({ kind: "question", from: "codex", to: "claude" });
  });

  it("task_answered → answer packet, worker working again", () => {
    let s = reduce(initialState(), ev({ kind: "task_question", from: "codex", to: "claude", taskId: "t1", text: "?" }), T);
    s = reduce(s, ev({ kind: "task_answered", from: "claude", to: "codex", taskId: "t1", text: "kırmızı" }), T);
    expect(s.agents.codex.status).toBe("working");
    expect(s.packets.at(-1)).toMatchObject({ kind: "answer" });
  });

  it("task_done → idle, result packet, files on task", () => {
    let s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "t1", text: "x" }), T);
    s = reduce(s, ev({ kind: "task_done", from: "codex", to: "claude", taskId: "t1", text: "bitti", files: ["robot.png"], durationMs: 900 }), T);
    expect(s.agents.codex.status).toBe("idle");
    expect(s.packets.at(-1)).toMatchObject({ kind: "result", from: "codex" });
    expect(s.tasks.t1).toMatchObject({ status: "bitti", files: ["robot.png"], durationMs: 900 });
  });

  it("task_failed → idle, task status hata", () => {
    let s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "t1", text: "x" }), T);
    s = reduce(s, ev({ kind: "task_failed", from: "codex", to: "claude", taskId: "t1", text: "429" }), T);
    expect(s.agents.codex.status).toBe("idle");
    expect(s.tasks.t1.status).toBe("hata");
  });

  it("worker_cooldown → resting until", () => {
    const s = reduce(initialState(), ev({ kind: "worker_cooldown", from: "gemini:pro", meta: { until: "2026-12-08T13:00:00Z" } }), T);
    expect(s.agents["gemini:pro"]).toMatchObject({ status: "resting", restUntil: "2026-12-08T13:00:00Z" });
  });

  it("worker_status unavailable → absent; available → idle", () => {
    let s = reduce(initialState(), ev({ kind: "worker_status", from: "gemini", text: "yok: kurulu değil", meta: { available: false } }), T);
    expect(s.agents.gemini.status).toBe("absent");
    s = reduce(s, ev({ kind: "worker_status", from: "gemini", text: "müsait", meta: { available: true } }), T);
    expect(s.agents.gemini.status).toBe("idle");
  });

  it("roster removes workers that left the team and keeps the leader", () => {
    let s = reduce(initialState(), ev({ kind: "worker_status", from: "gemini:old-pro", text: "müsait", meta: { available: true } }), T);
    s = reduce(s, ev({ kind: "worker_status", from: "gemini:new-carbon", text: "müsait", meta: { available: true } }), T);
    s = reduce(s, ev({ kind: "worker_status", from: "claude", meta: { roster: ["gemini:new-carbon"] } }), T);
    expect(Object.keys(s.agents).sort()).toEqual(["claude", "gemini:new-carbon"]);
  });

  it("'müsait' clears a stuck working status and marks its unfinished task", () => {
    let s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex:a", taskId: "t1", text: "iş" }), T);
    s = reduce(s, ev({ kind: "worker_status", from: "codex:a", text: "müsait", meta: { available: true } }), T);
    expect(s.agents["codex:a"].status).toBe("idle");
    expect(s.tasks.t1.status).toBe("yarım kaldı");
  });

  it("skill_use → counted and active", () => {
    let s = reduce(initialState(), ev({ kind: "skill_use", from: "claude", text: "graphify" }), T);
    s = reduce(s, ev({ kind: "skill_use", from: "claude", text: "graphify" }), T);
    expect(s.skillsUsed.graphify).toBe(2);
    expect(s.activeSkill?.name).toBe("graphify");
  });

  it("subagent start/stop → interns", () => {
    let s = reduce(initialState(), ev({ kind: "subagent_start", from: "claude", to: "sub:Explore" }), T);
    expect(s.interns).toEqual(["sub:Explore"]);
    s = reduce(s, ev({ kind: "subagent_stop", from: "sub:Explore", to: "claude" }), T);
    expect(s.interns).toEqual([]);
  });

  it("meeting start/turn/end", () => {
    let s = reduce(initialState(), ev({ kind: "meeting_start", from: "claude", meta: { participants: ["codex", "gemini"] } }), T);
    expect(s.meeting?.participants).toEqual(["codex", "gemini"]);
    expect(s.agents.codex.status).toBe("meeting");
    s = reduce(s, ev({ kind: "meeting_turn", from: "gemini", text: "React derim" }), T);
    expect(s.agents.gemini.bubble?.text).toContain("React");
    s = reduce(s, ev({ kind: "meeting_end", from: "claude", meta: { participants: ["codex", "gemini"] } }), T);
    expect(s.meeting).toBeUndefined();
    expect(s.agents.codex.status).toBe("idle");
  });

  it("task_scored → score on task", () => {
    let s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "t1", text: "x" }), T);
    s = reduce(s, ev({ kind: "task_scored", from: "claude", to: "codex", taskId: "t1", score: 4 }), T);
    expect(s.tasks.t1.score).toBe(4);
  });

  it("user_prompt → leader thinking; needs_user → leader asking", () => {
    let s = reduce(initialState(), ev({ kind: "user_prompt", from: "kullanici", to: "claude", text: "logo yap" }), T);
    expect(s.agents.claude.status).toBe("thinking");
    expect(s.agents.kullanici).toBeUndefined();
    s = reduce(s, ev({ kind: "needs_user", from: "claude", text: "onay lazım" }), T);
    expect(s.agents.claude.status).toBe("asking");
  });

  it("tick clears bubbles after 3.5 s, packets after 1.5 s, and wakes rested workers", () => {
    let s = reduce(initialState(), ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "t1", text: "x" }), T);
    s = reduce(s, ev({ kind: "worker_cooldown", from: "gemini", meta: { until: new Date(T + 2000).toISOString() } }), T);
    s = tick(s, T + 1600);
    expect(s.packets).toHaveLength(0);
    expect(s.agents.claude.bubble).toBeDefined();
    s = tick(s, T + 4000);
    expect(s.agents.claude.bubble).toBeUndefined();
    expect(s.agents.gemini.status).toBe("idle");
  });

  it("unknown kind returns the same state object", () => {
    const s0 = initialState();
    expect(reduce(s0, ev({ kind: "checkpoint_restored" as any, from: "claude" }), T)).not.toBe(undefined);
    expect(reduce(s0, ev({ kind: "uydurma" as any }), T)).toBe(s0);
  });
});

describe("several projects in one office", () => {
  const a1 = () => ev({ kind: "task_assigned", from: "claude", to: "codex", taskId: "a1", text: "logo", project: "focus" });
  const b1 = () => ev({ kind: "task_assigned", from: "claude", to: "gemini", taskId: "b1", text: "araştır", project: "blog" });

  it("projectsOf: each project once, most recently active first", () => {
    expect(projectsOf([a1(), b1(), ev({ kind: "tool_use", project: "focus" })]).map(p => p.key)).toEqual(["focus", "blog"]);
    expect(projectsOf([a1()])).toEqual([{ key: "focus", label: "focus" }]);
    expect(projectsOf([])).toEqual([]);
  });

  // Same folder name in two places (C:/isler/backend and C:/okul/backend): two projects, told apart by the parent folder.
  const at = (path: string, p: Partial<OfisEvent>) => ev({ project: "backend", projectPath: path, ...p });
  const isler = () => at("c:/isler/backend", { kind: "task_assigned", from: "claude", to: "codex", taskId: "i1", text: "api" });
  const okul = () => at("c:/okul/backend", { kind: "task_assigned", from: "claude", to: "gemini", taskId: "o1", text: "ödev" });

  it("same-named projects in different folders stay apart, labelled with their parent folder", () => {
    expect(projectsOf([isler(), okul()])).toEqual([
      { key: "c:/okul/backend", label: "backend · okul" },
      { key: "c:/isler/backend", label: "backend · isler" },
    ]);
  });

  it("a filter by path shows only that folder's work", () => {
    expect(visibleFor(okul(), "c:/isler/backend")).toBe(false);
    const s = replay([isler(), okul()], "c:/okul/backend", T);
    expect(Object.keys(s.tasks)).toEqual(["o1"]);
    expect(s.agents.codex).toBeUndefined();
  });

  it("agents and tasks remember the project key, not just the name", () => {
    const s = reduce(initialState(), okul(), T);
    expect(s.agents.gemini.project).toBe("c:/okul/backend");
    expect(s.tasks.o1.project).toBe("c:/okul/backend");
  });

  it("old events without a path still group by name", () => {
    expect(visibleFor(a1(), "focus")).toBe(true);
    expect(reduce(initialState(), a1(), T).agents.codex.project).toBe("focus");
  });

  it("visibleFor: no filter shows all; a filter shows its project; account-wide worker events show everywhere", () => {
    expect(visibleFor(a1(), undefined)).toBe(true);
    expect(visibleFor(a1(), "focus")).toBe(true);
    expect(visibleFor(b1(), "focus")).toBe(false);
    expect(visibleFor(ev({ kind: "worker_cooldown", from: "codex", project: "blog" }), "focus")).toBe(true);
    expect(visibleFor(ev({ kind: "worker_status", from: "codex", project: "blog", text: "müsait" }), "focus")).toBe(true);
  });

  it("a working agent knows which project it works for, until the task ends", () => {
    let s = reduce(initialState(), a1(), T);
    expect(s.agents.codex.project).toBe("focus");
    expect(s.tasks.a1.project).toBe("focus");
    s = reduce(s, ev({ kind: "task_done", from: "codex", to: "claude", taskId: "a1", project: "focus" }), T);
    expect(s.agents.codex.project).toBeUndefined();
  });

  it("replay with a filter: only that project's tasks, no packets or bubbles from history", () => {
    const s = replay([a1(), b1()], "blog", T);
    expect(Object.keys(s.tasks)).toEqual(["b1"]);
    expect(s.agents.gemini.status).toBe("working");
    expect(s.agents.codex).toBeUndefined();
    expect(s.packets).toEqual([]);
    expect(s.agents.claude.bubble).toBeUndefined();
    expect(s.project).toBe("blog");
  });

  it("replay without a filter: everything, and no single project name in the header", () => {
    const s = replay([a1(), b1()], undefined, T);
    expect(Object.keys(s.tasks).sort()).toEqual(["a1", "b1"]);
    expect(s.project).toBeUndefined();
  });
});
