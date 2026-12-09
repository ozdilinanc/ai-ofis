import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { OfisEvent } from "../../src/core/events.js";
import { initialState, projectsOf, reduce, replay, tick, visibleFor, type OfficeState, type AgentStatus, type ProjectRef } from "./reducer.js";
import { createCharacter } from "./scene/character.js";
import { poseFor } from "./scene/pose.js";
import { appearanceFor, deskSpot } from "./scene/layout.js";
import { buildDesk, buildRoom, buildSkillBoard, DOOR, INTERN_SEATS, MEETING_CENTER } from "./scene/room.js";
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
const placeCamera = () => { cam.position.set(Math.sin(orbitAngle) * 14.5, 9.5, Math.cos(orbitAngle) * 14.5 + 0.4); };
placeCamera();

scene.add(new THREE.HemisphereLight("#fff3e2", "#4a4f7a", 1.5));
const sun = new THREE.DirectionalLight("#fff6ea", 2.1);
sun.position.set(5, 12, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
scene.add(sun);
buildRoom(scene);

// ---------- agents in the scene ----------
interface Actor {
  id: string; ch: ReturnType<typeof createCharacter>; desk?: ReturnType<typeof buildDesk>;
  home: THREE.Vector3; target: THREE.Vector3; homeRot: number;
  tag: HTMLDivElement; bubble: HTMLDivElement; zzz: HTMLDivElement; phase: number; scale: number;
}
const actors = new Map<string, Actor>();
const boards = new Map<string, ReturnType<typeof buildSkillBoard> & { label: HTMLDivElement }>();

function el(cls: string, text = "") { const d = document.createElement("div"); d.className = cls; d.textContent = text; overlay.appendChild(d); return d; }

function makeActor(id: string, label: string): Actor {
  const look = appearanceFor(id);
  const ch = createCharacter({ color: look.color, accessory: look.accessory });
  ch.group.scale.setScalar(look.scale);
  ch.group.userData.agentId = id;
  ch.group.traverse(o => (o.userData.agentId = id));
  scene.add(ch.group);
  const tag = el("tag", label); tag.style.background = look.color; tag.dataset.label = label;
  tag.tabIndex = 0; tag.setAttribute("role", "button"); tag.setAttribute("aria-label", `${label} ayrıntıları`);
  tag.addEventListener("click", () => select(id));
  tag.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(id); } });
  const a: Actor = { id, ch, home: new THREE.Vector3(), target: new THREE.Vector3(), homeRot: 0, tag, bubble: el("bubble"), zzz: el("zzz", "z z z"), phase: Math.random() * 10, scale: look.scale };
  if (!id.startsWith("sub:")) { a.desk = buildDesk(look.color, id === "claude"); scene.add(a.desk.group); }
  actors.set(id, a);
  return a;
}

function removeActor(id: string) {
  const a = actors.get(id); if (!a) return;
  scene.remove(a.ch.group); if (a.desk) scene.remove(a.desk.group);
  a.tag.remove(); a.bubble.remove(); a.zzz.remove();
  actors.delete(id);
}

/** Lays desks out again whenever the set of workers changes. */
function layoutDesks(s: OfficeState) {
  const workers = Object.keys(s.agents).filter(id => id !== "claude").sort();
  const place = (a: Actor, x: number, z: number, rotY: number) => {
    a.desk!.group.position.set(x, 0, z); a.desk!.group.rotation.y = rotY;
    // the character stands behind the desk, facing the room
    const behind = new THREE.Vector3(0, 0, -0.85).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    a.home.set(x + behind.x, 0, z + behind.z); a.homeRot = rotY;
    if (a.target.lengthSq() === 0) { a.target.copy(a.home); a.ch.group.position.copy(a.home); }
  };
  const lead = actors.get("claude")!; const ls = deskSpot(0, 1, true); place(lead, ls.x, ls.z, ls.rotY);
  workers.forEach((id, i) => { const p = deskSpot(i, workers.length, false); place(actors.get(id)!, p.x, p.z, p.rotY); });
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
  sync();
}

function select(id: string | null) { selected = id; renderDrawer(drawerEl, state, selected, projects); }
drawerEl.addEventListener("click", e => { if ((e.target as HTMLElement).closest(".close")) select(null); });
addEventListener("keydown", e => { if (e.key === "Escape") select(null); });

function sync() {
  let workersChanged = false;
  for (const [id, a] of Object.entries(state.agents)) if (!actors.has(id)) { makeActor(id, a.label); workersChanged = true; }
  // workers that left the team (roster) lose their desk
  for (const id of [...actors.keys()]) if (!id.startsWith("sub:") && !state.agents[id]) {
    removeActor(id); workersChanged = true;
    if (selected === id) select(null);
  }
  if (workersChanged) layoutDesks(state);
  // interns
  for (const id of state.interns) if (!actors.has(id)) {
    const a = makeActor(id, id.slice(4));
    a.ch.group.position.copy(DOOR); a.home.copy(INTERN_SEATS[state.interns.indexOf(id) % INTERN_SEATS.length]); a.target.copy(a.home); a.homeRot = Math.PI / 2;
  }
  for (const id of [...actors.keys()]) if (id.startsWith("sub:") && !state.interns.includes(id)) {
    const a = actors.get(id)!; a.target.copy(DOOR); setTimeout(() => removeActor(id), 1800);
  }
  // skills on the wall
  for (const name of Object.keys(state.skillsUsed)) if (!boards.has(name)) {
    const b = buildSkillBoard(boards.size); scene.add(b.group);
    boards.set(name, { ...b, label: el("board-label", name) });
  }
  // meeting seats
  const ps = state.meeting?.participants ?? [];
  for (const [id, a] of actors) {
    if (id.startsWith("sub:")) continue;
    const k = ps.indexOf(id);
    if (k >= 0) { const ang = (k / ps.length) * Math.PI * 2; a.target.set(MEETING_CENTER.x + Math.sin(ang) * 1.7, 0, MEETING_CENTER.z + Math.cos(ang) * 1.7); }
    else a.target.copy(a.home);
  }
  // packets
  for (const p of state.packets) if (!seenPackets.has(p.id) && actors.has(p.from) && actors.has(p.to)) {
    seenPackets.add(p.id);
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: PACKET_COLOR[p.kind] }));
    scene.add(m); flying.push({ mesh: m, from: p.from, to: p.to, born: performance.now() });
  }
  // in the all-projects view a working agent shows which project it works for
  const showProject = !filter && projects.length > 1;
  for (const [id, a] of actors) {
    const key = showProject ? state.agents[id]?.project : undefined;
    const p = key ? projectLabel(projects, key) : undefined;
    if ((a.tag.dataset.project ?? "") === (p ?? "")) continue;
    if (p) { const small = document.createElement("small"); small.textContent = p; a.tag.replaceChildren(a.tag.dataset.label ?? "", small); a.tag.dataset.project = p; }
    else { a.tag.textContent = a.tag.dataset.label ?? ""; delete a.tag.dataset.project; }
    a.tag.classList.toggle("with-project", !!p);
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
  makeActor("claude", state.agents.claude.label); layoutDesks(state);
  try {
    const evs: OfisEvent[] = await (await fetch("./api/events?limit=500")).json();
    events.push(...evs.slice(-MAX_EVENTS));
    projects = projectsOf(events);
    state = replay(events, filter, Date.now());   // history: no bubbles or packets replayed
  } catch { /* server not reachable yet: stream will retry */ }
  sync();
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
  const hit = ray.intersectObjects([...actors.values()].map(a => a.ch.group), true)[0];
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

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime, now = performance.now();
  const next = tick(state, Date.now());
  if (next !== state) { state = next; hud(); if (selected) renderDrawer(drawerEl, state, selected, projects); }

  if (!reduceMotion && now > pausedUntil) { orbitAngle += dt * 0.04; placeCamera(); }

  for (const a of actors.values()) {
    const view = state.agents[a.id];
    const status: AgentStatus = view?.status ?? (a.id.startsWith("sub:") ? "working" : "idle");
    const g = a.ch.group;
    const absent = status === "absent";
    g.visible = !absent;
    a.desk?.sign && (a.desk.sign.visible = absent);
    a.desk?.setScreen(status === "working" || status === "asking", absent || status === "resting");
    // walk towards target
    const d = v.copy(a.target).sub(g.position); d.y = 0;
    const walking = d.length() > 0.05;
    if (walking) { g.position.addScaledVector(d.normalize(), Math.min(dt * 2.6, d.length())); g.rotation.y = Math.atan2(d.x, d.z); }
    else g.rotation.y += ((a.target.equals(a.home) ? a.homeRot : Math.atan2(MEETING_CENTER.x - g.position.x, MEETING_CENTER.z - g.position.z)) - g.rotation.y) * 0.1;
    const pose = poseFor(walking ? "asking" : status, t + a.phase);
    if (walking) { pose.bob = Math.abs(Math.sin(t * 10)) * 0.06; pose.armSwing = 0.4 + Math.sin(t * 10) * 0.4; }
    if (reduceMotion) { pose.bob = 0; }
    a.ch.setPose(pose);

    const head = g.localToWorld(new THREE.Vector3(0, 2.05, 0));
    const feet = g.localToWorld(new THREE.Vector3(0, -0.1, 0.5));
    pos(a.tag, toScreen(feet)); a.tag.style.display = absent ? "none" : "";
    const text = view?.bubble?.text;
    a.bubble.textContent = text ?? ""; a.bubble.style.display = text && !absent ? "" : "none"; pos(a.bubble, toScreen(head));
    a.zzz.style.display = pose.zzz ? "" : "none"; pos(a.zzz, toScreen(g.localToWorld(new THREE.Vector3(0.35, 1.8, 0))));
  }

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
