import type { OfficeState, ProjectRef } from "../reducer.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const STATUS_TR: Record<string, string> = {
  idle: "Boşta", working: "Çalışıyor", thinking: "Düşünüyor", asking: "Soru soruyor",
  resting: "Dinleniyor", absent: "Kullanılamıyor", meeting: "Toplantıda",
};

export interface HudView { projects: ProjectRef[]; filter?: string; onPick: (project: string | undefined) => void }
/** Short name for a project key (falls back to the key itself). */
export const projectLabel = (projects: ProjectRef[], key: string) => projects.find(p => p.key === key)?.label ?? key;

export function renderHud(el: HTMLElement, s: OfficeState, live: boolean, view: HudView) {
  if (!el.querySelector(".hud-body")) {
    el.innerHTML = `<div class="hud-top"><span class="live"></span><strong class="hud-title"></strong>
      <select class="hud-proj" aria-label="Hangi projeyi göster"></select></div><div class="hud-body"></div>`;
    el.querySelector("select")!.addEventListener("change", ev => view.onPick((ev.target as HTMLSelectElement).value || undefined));
  }
  const dot = el.querySelector(".live")!, title = el.querySelector<HTMLElement>(".hud-title")!, pick = el.querySelector("select")!;
  dot.className = `live${live ? " on" : ""}`; dot.setAttribute("title", live ? "Canlı" : "Bağlanıyor");
  // One project: its name. Several: a picker ("Tüm projeler" or one of them).
  const known = view.projects.some(p => p.key === view.filter);
  const several = view.projects.length > 1 || (!!view.filter && !known);
  title.textContent = several ? "" : (view.projects[0]?.label ?? "AI Ofis");
  title.hidden = several; pick.hidden = !several;
  const options: ProjectRef[] = [{ key: "", label: "Tüm projeler" }, ...view.projects,
    ...(view.filter && !known ? [{ key: view.filter, label: view.filter }] : [])];
  const key = JSON.stringify(options);
  if (pick.dataset.key !== key) {   // rebuilt only when the list changes, so an open picker is not reset
    pick.innerHTML = options.map(p => `<option value="${esc(p.key)}"${p.key ? ` title="${esc(p.key)}"` : ""}>${esc(p.label)}</option>`).join("");
    pick.dataset.key = key;
  }
  if (pick.value !== (view.filter ?? "")) pick.value = view.filter ?? "";
  const active = Object.values(s.tasks).filter(t => t.status === "çalışıyor" || t.status === "soru soruyor").length;
  const skills = Object.entries(s.skillsUsed).sort((a, b) => b[1] - a[1]);
  el.querySelector(".hud-body")!.innerHTML = `
    <div class="hud-line">${active ? `${active} görev sürüyor` : "Şu an görev yok"}</div>
    ${skills.length ? `<div class="chips">${skills.map(([n, c]) => `<span class="chip${s.activeSkill?.name === n ? " hot" : ""}">${esc(n)}${c > 1 ? ` ×${c}` : ""}</span>`).join("")}</div>` : ""}`;
}

export function renderDrawer(el: HTMLElement, s: OfficeState, agentId: string | null, projects: ProjectRef[] = []) {
  if (!agentId || !s.agents[agentId]) { el.classList.remove("open"); el.setAttribute("aria-hidden", "true"); return; }
  const a = s.agents[agentId];
  const tasks = Object.entries(s.tasks).filter(([, t]) => t.to === agentId).reverse().slice(0, 6);
  el.classList.add("open"); el.setAttribute("aria-hidden", "false");
  el.innerHTML = `
    <button class="close" aria-label="Kapat">×</button>
    <h2>${esc(a.label)}</h2>
    <p class="status s-${a.status}">${STATUS_TR[a.status] ?? a.status}${a.restUntil ? ` · ${new Date(a.restUntil).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}'e kadar` : ""}</p>
    ${a.note && a.status === "absent" ? `<p class="note">${esc(a.note)}</p>` : ""}
    ${a.bubble ? `<blockquote>${esc(a.bubble.text)}</blockquote>` : ""}
    <h3>Görevler</h3>
    ${tasks.length ? `<ul class="tasks">${tasks.map(([id, t]) => `
      <li><div class="t-title">${esc(t.title)}</div>
        <div class="t-meta">${!s.project && t.project ? `${esc(projectLabel(projects, t.project))} · ` : ""}${esc(t.status)}${t.durationMs ? ` · ${Math.round(t.durationMs / 1000)} sn` : ""}${t.score ? ` · ${"★".repeat(t.score)}` : ""}</div>
        ${t.reason ? `<div class="t-why">Neden: ${esc(t.reason)}</div>` : ""}
        ${t.files.length ? `<div class="t-files">${t.files.map(f => `<code>${esc(f)}</code>`).join(" ")}</div>` : ""}
        ${t.lastText ? `<div class="t-text">${esc(t.lastText)}</div>` : ""}
        <div class="t-id">#${esc(id)}</div></li>`).join("")}</ul>`
      : `<p class="empty">${agentId === "claude" ? "Lider görevleri dağıtır; dağıttıkları burada değil, işçilerin kartında görünür." : "Henüz bu işçiye görev verilmedi."}</p>`}`;
}
