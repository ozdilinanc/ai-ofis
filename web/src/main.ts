import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { OfisEvent } from "../../src/core/events.js";
import { initialState, labelFor, projectsOf, reduce, replay, tick, visibleFor, type OfficeState, type AgentStatus, type ProjectRef } from "./reducer.js";
import { createCharacter } from "./scene/character.js";
import { activityPose, poseFor, type Activity } from "./scene/pose.js";
import { appearanceFor } from "./scene/layout.js";
import { familyOf, planFloor, type Placement } from "./scene/floor.js";
import { buildDesk, buildLounge, buildRoom, buildSkillBoard, deskPos, DESK_COUNT, DOOR, INTERN_SEATS, internFacing, LEAD_DESK, loungeSpot, MEETING_CENTER } from "./scene/room.js";
import { projectLabel, renderDrawer, renderHud } from "./ui/panels.js";

const stage = document.getElementById("stage")!;
const overlay = document.getElementById("overlay")!;
const hudEl = document.getElementById("hud")!;
const drawerEl = document.getElementById("drawer")!;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- three.js setup ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color("#26304a");
const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
const controls = new OrbitControls(cam, renderer.domElement);
controls.target.set(0, 0.8, 0.4);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.44;
controls.minDistance = 8; controls.maxDistance = 30;
let orbitAngle = 0.5, pausedUntil = 0;
controls.addEventListener("start", () => (pausedUntil = performance.now() + 10_000));
const placeCamera = () => { cam.position.set(Math.sin(orbitAngle) * 15.5, 10, Math.cos(orbitAngle) * 15.5 + 0.4); };
placeCamera();

scene.add(new THREE.HemisphereLight("#fff3e2", "#4a4f7a", 1.5));
const sun = new THREE.DirectionalLight("#fff6ea", 2.1);
sun.position.set(5, 12, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
scene.add(sun);
buildRoom(scene);
const lounge = buildLounge(scene);

// ---------- desks: fixed furniture, taken by whoever is working ----------
const leadDesk = buildDesk(true, 1);
leadDesk.group.position.set(LEAD_DESK.x, 0, LEAD_DESK.z); scene.add(leadDesk.group);
const desks: ReturnType<typeof buildDesk>[] = [];
function ensureDesks(n: number) {
  while (desks.length < Math.max(n, DESK_COUNT)) {
    const d = buildDesk(false, desks.length), p = deskPos(desks.length);
    d.group.position.set(p.x, 0, p.z); scene.add(d.group); desks.push(d);
  }
}
ensureDesks(DESK_COUNT);
const CHAIR = 0.95;   // the chair sits this far behind the desk
/** How high the body sits once seated (chibi legs are short, so chairs lift them). */
const SEAT_Y: Partial<Record<Activity | "desk", number>> = { desk: 0.36, chess: 0.27, bean: 0.3, couch: 0.36 };

// ---------- agents in the scene ----------
interface Actor {
  id: string; ch: ReturnType<typeof createCharacter>;
  target: THREE.Vector3; homeRot: number; seat: number; activity?: Activity; spot?: string; shown: boolean;
  tag: HTMLDivElement; bubble: HTMLDivElement; zzz: HTMLDivElement; phase: number; color: string;
}
const actors = new Map<string, Actor>();
const boards = new Map<string, ReturnType<typeof buildSkillBoard> & { label: HTMLDivElement }>();
let plan: Record<string, Placement> = {};
let deskOf = new Map<number, string>();

function el(cls: string, text = "") { const d = document.createElement("div"); d.className = cls; d.textContent = text; overlay.appendChild(d); return d; }

function makeActor(id: string): Actor {
  const look = appearanceFor(id);
  const ch = createCharacter({ color: look.color, accessory: look.accessory });
  ch.group.scale.setScalar(look.scale);
  ch.group.traverse(o => (o.userData.agentId = id));
  scene.add(ch.group);
  const tag = el("tag"); tag.style.background = look.color;
  tag.tabIndex = 0; tag.setAttribute("role", "button");
  tag.addEventListener("click", () => select(id));
  tag.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(id); } });
  const a: Actor = { id, ch, target: new THREE.Vector3(), homeRot: 0, seat: 0, shown: false, tag, bubble: el("bubble"), zzz: el("zzz", "z z z"), phase: Math.random() * 10, color: look.color };
  actors.set(id, a);
  return a;
}

function removeActor(id: string) {
  const a = actors.get(id); if (!a) return;
  scene.remove(a.ch.group); a.tag.remove(); a.bubble.remove(); a.zzz.remove();
  actors.delete(id);
}

/** Sends everyone to where the floor plan says; `snap` places them there at once (page load, project switch). */
function placeActors(snap: boolean) {
  const before = new Map<string, THREE.Vector3>();   // where each worker family was visible, to hand over from
  for (const a of actors.values()) if (a.shown && !a.id.startsWith("sub:")) before.set(familyOf(a.id), a.ch.group.position.clone());
  plan = planFloor(Object.values(state.agents), plan);
  deskOf = new Map();
  const ps = state.meeting?.participants ?? [];
  for (const [id, a] of actors) {
    if (id.startsWith("sub:")) continue;
    const p = plan[id] ?? { at: "hidden" };
    const wasShown = a.shown;
    a.shown = p.at !== "hidden"; a.activity = undefined; a.spot = undefined; a.seat = 0;
    if (p.at === "lead") { a.target.set(LEAD_DESK.x, 0, LEAD_DESK.z - CHAIR); a.homeRot = 0; a.seat = SEAT_Y.desk!; }
    else if (p.at === "desk") {
      ensureDesks(p.slot + 1); deskOf.set(p.slot, id);
      const d = deskPos(p.slot); a.target.set(d.x, 0, d.z - CHAIR); a.homeRot = 0; a.seat = SEAT_Y.desk!;
    } else if (p.at === "meeting") {
      const k = Math.max(0, ps.indexOf(id)), ang = (k / Math.max(1, ps.length)) * Math.PI * 2;
      a.target.set(MEETING_CENTER.x + Math.sin(ang) * 1.7, 0, MEETING_CENTER.z + Math.cos(ang) * 1.7);
      a.homeRot = Math.atan2(MEETING_CENTER.x - a.target.x, MEETING_CENTER.z - a.target.z);
    } else if (p.at === "lounge") {
      const s = loungeSpot(p.spot); a.target.copy(s.pos); a.homeRot = s.rot; a.activity = s.activity; a.spot = p.spot; a.seat = SEAT_Y[s.activity] ?? 0;
    }
    if (a.shown && (snap || !wasShown)) {
      // a model that starts working takes over from wherever its worker was (say, the chess table)
      const from = snap ? a.target : before.get(familyOf(id)) ?? DOOR;
      a.ch.group.position.set(from.x, snap ? a.seat : 0, from.z);
      if (snap) a.ch.group.rotation.y = a.homeRot;
    }
  }
}

// ---------- packets ----------
interface Flying { mesh: THREE.Mesh; from: string; to: string; born: number }
const flying: Flying[] = [];
const PACKET_COLOR = { task: "#ffc93c", result: "#7ee0b0", question: "#ff8fa3", answer: "#cdb6ff" };
const seenPackets = new Set<string>();

// ---------- state ----------
let state = initialState();
let selected: string | null = null;
let live = false;
// Several projects share one office: the log is kept here and the view is rebuilt for the picked project.
const MAX_EVENTS = 2000;
const events: OfisEvent[] = [];
let projects: ProjectRef[] = [];
let filter: string | undefined = localStorage.getItem("ofis.proje") || undefined;
const hud = () => renderHud(hudEl, state, live, { projects, filter, onPick: pickProject });

function pickProject(p: string | undefined) {
  filter = p;
  if (p) localStorage.setItem("ofis.proje", p); else localStorage.removeItem("ofis.proje");
  state = replay(events, filter, Date.now());
  sync(true);
}

function select(id: string | null) { selected = id; renderDrawer(drawerEl, state, selected, projects); }
drawerEl.addEventListener("click", e => { if ((e.target as HTMLElement).closest(".close")) select(null); });
addEventListener("keydown", e => { if (e.key === "Escape") select(null); });

function sync(snap = false) {
  for (const id of Object.keys(state.agents)) if (!actors.has(id)) makeActor(id);
  // workers that left the team (roster) leave the office
  for (const id of [...actors.keys()]) if (!id.startsWith("sub:") && !state.agents[id]) { removeActor(id); if (selected === id) select(null); }
  placeActors(snap);
  // interns come in through the door and sit at their table
  for (const id of state.interns) if (!actors.has(id)) {
    const a = makeActor(id), seat = INTERN_SEATS[state.interns.indexOf(id) % INTERN_SEATS.length];
    a.shown = true; a.ch.group.position.copy(DOOR); a.target.copy(seat); a.homeRot = internFacing(seat);
  }
  for (const id of [...actors.keys()]) if (id.startsWith("sub:") && !state.interns.includes(id)) {
    const a = actors.get(id)!; a.target.copy(DOOR); setTimeout(() => removeActor(id), 1800);
  }
  // skills on the wall
  for (const name of Object.keys(state.skillsUsed)) if (!boards.has(name)) {
    const b = buildSkillBoard(boards.size); scene.add(b.group);
    boards.set(name, { ...b, label: el("board-label", name) });
  }
  // packets
  for (const p of state.packets) if (!seenPackets.has(p.id) && actors.has(p.from) && actors.has(p.to)) {
    seenPackets.add(p.id);
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: PACKET_COLOR[p.kind] }));
    scene.add(m); flying.push({ mesh: m, from: p.from, to: p.to, born: performance.now() });
  }
  // name tags: in the lounge a worker is just "Codex"; at a desk it shows the model, and in the
  // all-projects view also the project it works for
  const showProject = !filter && projects.length > 1;
  for (const [id, a] of actors) {
    const view = state.agents[id];
    const label = id.startsWith("sub:") ? id.slice(4) : a.activity ? labelFor(familyOf(id)) : view?.label ?? id;
    const key = showProject ? view?.project : undefined;
    const p = key ? projectLabel(projects, key) : "";
    const sig = `${label}|${p}`;
    if (a.tag.dataset.sig === sig) continue;
    a.tag.dataset.sig = sig;
    if (p) { const small = document.createElement("small"); small.textContent = p; a.tag.replaceChildren(label, small); }
    else a.tag.textContent = label;
    a.tag.setAttribute("aria-label", `${label} ayrıntıları`);
    a.tag.classList.toggle("with-project", !!p);
    a.tag.classList.toggle("off-duty", !!a.activity);
  }
  hud();
  if (selected) renderDrawer(drawerEl, state, selected, projects);
}

function apply(e: OfisEvent) {
  events.push(e); if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  projects = projectsOf(events);
  if (visibleFor(e, filter)) state = { ...reduce(state, e, Date.now()), project: filter };
  sync();
}

// ---------- data ----------
async function boot() {
  try {
    const evs: OfisEvent[] = await (await fetch("./api/events?limit=500")).json();
    events.push(...evs.slice(-MAX_EVENTS));
    projects = projectsOf(events);
    state = replay(events, filter, Date.now());   // history: no bubbles or packets replayed
  } catch { /* server not reachable yet: stream will retry */ }
  sync(true);
  connect(1000);
}
function connect(delay: number) {
  const es = new EventSource("./api/stream");
  es.onopen = () => { live = true; hud(); delay = 1000; };
  es.onmessage = m => { try { apply(JSON.parse(m.data)); } catch { /* ignore */ } };
  es.onerror = () => { live = false; hud(); es.close(); setTimeout(() => connect(Math.min(delay * 2, 15_000)), delay); };
}

// ---------- picking ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
renderer.domElement.addEventListener("click", ev => {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, cam);
  const hit = ray.intersectObjects([...actors.values()].filter(a => a.shown).map(a => a.ch.group), true)[0];
  select(hit ? (hit.object.userData.agentId as string) : null);
});

// ---------- frame loop ----------
const v = new THREE.Vector3();
function toScreen(p: THREE.Vector3): [number, number, boolean] {
  v.copy(p).project(cam);
  return [(v.x * 0.5 + 0.5) * stage.clientWidth, (-v.y * 0.5 + 0.5) * stage.clientHeight, v.z < 1];
}
const pos = (x: HTMLElement, p: [number, number, boolean]) => { x.style.transform = `translate(${p[0]}px, ${p[1]}px)`; x.style.visibility = p[2] ? "visible" : "hidden"; };
function resize() { renderer.setSize(stage.clientWidth, stage.clientHeight); cam.aspect = stage.clientWidth / stage.clientHeight; cam.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();
const turn = (from: number, to: number) => { let d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const LIT = new Set<AgentStatus>(["working", "asking", "thinking"]);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime, now = performance.now();
  const next = tick(state, Date.now());
  if (next !== state) { state = next; placeActors(false); hud(); if (selected) renderDrawer(drawerEl, state, selected, projects); }

  if (!reduceMotion && now > pausedUntil) { orbitAngle += dt * 0.04; placeCamera(); }

  const playing = new Set<string>();
  for (const a of actors.values()) {
    const view = state.agents[a.id];
    const status: AgentStatus = view?.status ?? (a.id.startsWith("sub:") ? "working" : "idle");
    const g = a.ch.group;
    g.visible = a.shown;
    // walk towards the target, then sit or settle facing the right way
    const d = v.copy(a.target).sub(g.position); d.y = 0;
    const walking = d.length() > 0.05;
    if (walking) { g.position.addScaledVector(d.normalize(), Math.min(dt * 2.6, d.length())); g.rotation.y += turn(g.rotation.y, Math.atan2(d.x, d.z)) * 0.3; }
    else g.rotation.y += turn(g.rotation.y, a.homeRot) * 0.12;
    g.position.y += ((walking ? 0 : a.seat) - g.position.y) * Math.min(1, dt * 10);
    if (!walking && a.spot) playing.add(a.spot);
    const pose = walking ? poseFor("asking", t + a.phase) : a.activity ? activityPose(a.activity, t) : poseFor(status, t + a.phase);
    if (walking) { pose.bob = Math.abs(Math.sin(t * 10)) * 0.06; pose.armSwing = 0.4 + Math.sin(t * 10) * 0.4; pose.arms = undefined; }
    if (reduceMotion) pose.bob = 0;
    a.ch.setPose(pose);

    const head = g.localToWorld(new THREE.Vector3(0, 2.05, 0));
    const feet = g.localToWorld(new THREE.Vector3(0, -0.1, 0.5));
    pos(a.tag, toScreen(feet)); a.tag.style.display = a.shown ? "" : "none";
    const text = view?.bubble?.text;
    a.bubble.textContent = text ?? ""; a.bubble.style.display = text && a.shown ? "" : "none"; pos(a.bubble, toScreen(head));
    a.zzz.style.display = pose.zzz && a.shown ? "" : "none"; pos(a.zzz, toScreen(g.localToWorld(new THREE.Vector3(0.35, 1.8, 0))));
  }
  lounge.update(t, playing);

  // monitors glow in the colour of whoever works at them
  leadDesk.setScreen(LIT.has(state.agents.claude?.status) ? actors.get("claude")?.color ?? null : null);
  desks.forEach((dk, i) => {
    const id = deskOf.get(i), a = id ? actors.get(id) : undefined;
    dk.setScreen(a && LIT.has(state.agents[a.id]?.status) ? a.color : null);
  });

  for (const [name, b] of boards) { b.setActive(state.activeSkill?.name === name); pos(b.label, toScreen(b.anchor)); }

  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i], from = actors.get(f.from), to = actors.get(f.to);
    const k = (now - f.born) / 1400;
    if (!from || !to || k >= 1) { scene.remove(f.mesh); flying.splice(i, 1); continue; }
    const a = from.ch.group.position, b = to.ch.group.position;
    f.mesh.position.set(a.x + (b.x - a.x) * k, 1.9 + Math.sin(k * Math.PI) * 1.8, a.z + (b.z - a.z) * k);
    f.mesh.rotation.y += dt * 6;
  }

  controls.update();
  renderer.render(scene, cam);
});

boot();
