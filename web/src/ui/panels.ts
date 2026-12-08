import type { OfficeState } from "../reducer.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const STATUS_TR: Record<string, string> = {
  idle: "Boşta", working: "Çalışıyor", thinking: "Düşünüyor", asking: "Soru soruyor",
  resting: "Dinleniyor", absent: "Kullanılamıyor", meeting: "Toplantıda",
};

export function renderHud(el: HTMLElement, s: OfficeState, live: boolean) {
  const active = Object.values(s.tasks).filter(t => t.status === "çalışıyor" || t.status === "soru soruyor").length;
  const skills = Object.entries(s.skillsUsed).sort((a, b) => b[1] - a[1]);
  el.innerHTML = `
    <div class="hud-top"><span class="live ${live ? "on" : ""}" title="${live ? "Canlı" : "Bağlanıyor"}"></span>
      <strong>${esc(s.project ?? "AI Ofis")}</strong></div>
    <div class="hud-line">${active ? `${active} görev sürüyor` : "Şu an görev yok"}</div>
    ${skills.length ? `<div class="chips">${skills.map(([n, c]) => `<span class="chip${s.activeSkill?.name === n ? " hot" : ""}">${esc(n)}${c > 1 ? ` ×${c}` : ""}</span>`).join("")}</div>` : ""}`;
}

export function renderDrawer(el: HTMLElement, s: OfficeState, agentId: string | null) {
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
        <div class="t-meta">${esc(t.status)}${t.durationMs ? ` · ${Math.round(t.durationMs / 1000)} sn` : ""}${t.score ? ` · ${"★".repeat(t.score)}` : ""}</div>
        ${t.reason ? `<div class="t-why">Neden: ${esc(t.reason)}</div>` : ""}
        ${t.files.length ? `<div class="t-files">${t.files.map(f => `<code>${esc(f)}</code>`).join(" ")}</div>` : ""}
        ${t.lastText ? `<div class="t-text">${esc(t.lastText)}</div>` : ""}
        <div class="t-id">#${esc(id)}</div></li>`).join("")}</ul>`
      : `<p class="empty">${agentId === "claude" ? "Lider görevleri dağıtır; dağıttıkları burada değil, işçilerin kartında görünür." : "Henüz bu işçiye görev verilmedi."}</p>`}`;
}
