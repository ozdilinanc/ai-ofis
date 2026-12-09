import * as THREE from "three";
import type { LoungeSpot } from "./floor.js";
import { DART_CYCLE, DART_RELEASE, RALLY, type Activity } from "./pose.js";

export const toon = (color: string, extra: Partial<THREE.MeshToonMaterialParameters> = {}) => new THREE.MeshToonMaterial({ color, ...extra });

export function box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  return m;
}
function cyl(rt: number, rb: number, h: number, color: string, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), toon(color));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  return m;
}
const glow = (color: string) => new THREE.MeshBasicMaterial({ color });

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------- the floor plan ----------
// Work happens on the left (desks, leader, meeting table, interns by the door); the right half is the lounge.
export const LEAD_DESK = { x: -3.4, z: -4.4 };
const DESK_GRID = [[-3.9, -1.8], [-1.8, -1.8], [-6.0, -1.8], [-3.9, 0.6], [-1.8, 0.6], [-6.0, 0.6]] as const;
export const DESK_COUNT = DESK_GRID.length;
export function deskPos(slot: number): { x: number; z: number } {
  if (slot < DESK_GRID.length) return { x: DESK_GRID[slot][0], z: DESK_GRID[slot][1] };
  const k = slot - DESK_GRID.length;   // more than six at once: a spare row
  return { x: -6.0 + (k % 3) * 2.1, z: 2.9 + Math.floor(k / 3) * 1.2 };
}
export const MEETING_CENTER = new THREE.Vector3(-2.8, 0, 4.6);
export const DOOR = new THREE.Vector3(-7.2, 0, 4.5);
const INTERN_TABLE = new THREE.Vector3(-6.2, 0, 6.0);
export const INTERN_SEATS = [[-6.8, 5.3], [-5.6, 5.3], [-6.8, 6.7], [-5.6, 6.7]].map(([x, z]) => new THREE.Vector3(x, 0, z));
export const internFacing = (seat: THREE.Vector3) => Math.atan2(INTERN_TABLE.x - seat.x, INTERN_TABLE.z - seat.z);

interface Spot { pos: THREE.Vector3; rot: number; activity: Activity }
const S = (x: number, z: number, rot: number, activity: Activity): Spot => ({ pos: new THREE.Vector3(x, 0, z), rot, activity });
const SPOTS: Record<string, Spot> = {
  dart: S(6.9, -3.5, Math.PI, "dart"),
  arcade: S(1.4, -5.3, Math.PI, "arcade"),
  chessA: S(1.9, 0.85, 0, "chess"),
  chessB: S(1.9, 2.35, Math.PI, "chess"),
  pingA: S(2.6, -1.6, Math.PI / 2, "pingA"),
  pingB: S(6.2, -1.6, -Math.PI / 2, "pingB"),
  couch0: S(4.9, 4.15, 0, "couch"), couch1: S(5.6, 4.15, 0, "couch"), couch2: S(6.3, 4.15, 0, "couch"),
  bean0: S(3.3, 4.5, 0.7, "bean"), bean1: S(3.0, 5.8, 1.3, "bean"), bean2: S(7.4, 5.8, -0.9, "bean"),
};
/** Where a lounge spot is, which way its player faces and what they do there. */
export function loungeSpot(spot: LoungeSpot): Spot {
  const s = SPOTS[spot];
  if (s) return s;
  const n = Number(spot.replace(/\D/g, "")) || 0;   // beyond the named seats: more beanbags along the front
  return S(1.6 + (n % 4) * 1.4, 6.3, 0.2, spot.startsWith("couch") ? "couch" : "bean");
}

// ---------- the room ----------
export function buildRoom(scene: THREE.Scene) {
  // warm plank floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(16, 0.3, 14), toon("#d9a86c"));
  floor.position.y = -0.15; floor.receiveShadow = true; scene.add(floor);
  for (let i = -7; i <= 7; i += 1.4) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 14), glow("#c08f55"));
    line.position.set(i, 0.005, 0); scene.add(line);
  }

  // exposed brick on the back wall, painted sage on the left
  const brick = canvasTexture(512, 256, g => {
    g.fillStyle = "#e9d7c3"; g.fillRect(0, 0, 512, 256);
    const shades = ["#b85a44", "#c4654c", "#a9513e", "#cf7257", "#b9604a"];
    for (let row = 0; row < 8; row++) for (let col = -1; col < 9; col++) {
      const x = col * 64 + (row % 2) * 32, y = row * 32;
      g.fillStyle = shades[(row * 7 + col * 3 + 11) % shades.length];
      g.fillRect(x + 3, y + 3, 58, 26);
    }
  });
  brick.wrapS = brick.wrapT = THREE.RepeatWrapping; brick.repeat.set(5, 3.2);
  const back = new THREE.Mesh(new THREE.BoxGeometry(16, 5, 0.3), new THREE.MeshToonMaterial({ map: brick }));
  back.position.set(0, 2.5, -7); back.receiveShadow = true; scene.add(back);
  scene.add(box(0.3, 5, 14, "#8fbfae", -8, 2.5, 0));
  scene.add(box(16, 0.25, 0.32, "#6e4a3a", 0, 0.12, -6.84));
  scene.add(box(0.32, 0.25, 14, "#5e8d7d", -7.84, 0.12, 0));

  // windows onto a city at night
  const city = canvasTexture(256, 160, g => {
    const sky = g.createLinearGradient(0, 0, 0, 160); sky.addColorStop(0, "#1b2140"); sky.addColorStop(1, "#4a3b6b");
    g.fillStyle = sky; g.fillRect(0, 0, 256, 160);
    g.fillStyle = "#fff6d0"; g.beginPath(); g.arc(205, 30, 11, 0, Math.PI * 2); g.fill();
    let x = 0, seed = 3;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    while (x < 256) {
      const w = 22 + rnd() * 30, h = 50 + rnd() * 90;
      g.fillStyle = rnd() > 0.5 ? "#232845" : "#2c2f52"; g.fillRect(x, 160 - h, w, h);
      for (let wy = 160 - h + 6; wy < 154; wy += 10) for (let wx = x + 4; wx < x + w - 5; wx += 8) if (rnd() > 0.55) { g.fillStyle = rnd() > 0.3 ? "#ffd27a" : "#9fe3ff"; g.fillRect(wx, wy, 4, 5); }
      x += w + 2;
    }
  });
  for (const x of [-6.3, 5.0]) {
    scene.add(box(2.4, 1.7, 0.1, "#2d2a3a", x, 2.9, -6.82));
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.5), new THREE.MeshBasicMaterial({ map: city }));
    glass.position.set(x, 2.9, -6.76); scene.add(glass);
    scene.add(box(0.06, 1.5, 0.06, "#2d2a3a", x, 2.9, -6.72));
    scene.add(box(2.5, 0.08, 0.25, "#2d2a3a", x, 2.02, -6.7));
  }

  // neon sign over the leader
  const neon = canvasTexture(512, 160, g => {
    g.font = "bold 92px 'Trebuchet MS', 'Segoe UI', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "#ff5fa2"; g.shadowBlur = 26; g.fillStyle = "#ffd1e6";
    for (let i = 0; i < 3; i++) g.fillText("ai ofis", 256, 72);
    g.shadowColor = "#5ff2ff"; g.fillStyle = "#c9fbff"; g.font = "bold 30px 'Trebuchet MS', sans-serif";
    g.fillText("ship it ✦", 256, 138);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.72), new THREE.MeshBasicMaterial({ map: neon, transparent: true }));
  sign.position.set(LEAD_DESK.x, 3.55, -6.82); scene.add(sign);

  // fairy lights along the top of both walls
  const bulbs = ["#ffd27a", "#ff9fb0", "#9fe3ff", "#c6ffb0"];
  for (let i = 0; i <= 40; i++) {
    const k = i / 40, x = -7.8 + k * 15.6, y = 4.75 - Math.sin(k * Math.PI * 4) ** 2 * 0.35;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), glow(bulbs[i % 4])); b.position.set(x, y, -6.78); scene.add(b);
  }
  for (let i = 0; i <= 34; i++) {
    const k = i / 34, z = -6.8 + k * 13.6, y = 4.75 - Math.sin(k * Math.PI * 3) ** 2 * 0.35;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), glow(bulbs[(i + 2) % 4])); b.position.set(-7.78, y, z); scene.add(b);
  }

  // whiteboard full of plans, and posters, on the left wall
  scene.add(box(0.06, 1.5, 2.8, "#f7f7f2", -7.8, 2.3, -1.0));
  const ink = ["#e0475b", "#2f7de1", "#27a36b", "#2b2230"];
  for (let i = 0; i < 9; i++) {
    const w = 0.4 + ((i * 37) % 10) / 10;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.04, w), glow(ink[i % 4]));
    m.position.set(-7.76, 2.85 - (i % 5) * 0.24, -2.0 + Math.floor(i / 5) * 1.3 + w / 2); scene.add(m);
  }
  for (const [z, y, c] of [[0.0, 2.7, "#ffe066"], [0.25, 2.45, "#ffb3c7"], [-0.05, 2.15, "#a8e6ff"]] as const) {
    const n = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.2, 0.2), glow(c)); n.position.set(-7.76, y, z); scene.add(n);
  }
  for (const [z, c1, c2] of [[-4.6, "#ff7aa8", "#ffd166"], [-3.4, "#5fd4c4", "#3d3a80"], [2.2, "#ffd166", "#ef476f"]] as const) {
    scene.add(box(0.05, 1.0, 0.75, c1, -7.8, 2.6, z));
    const dot = cyl(0.2, 0.2, 0.02, c2, -7.76, 2.65, z); dot.rotation.z = Math.PI / 2; scene.add(dot);
  }

  // coffee corner
  scene.add(box(2.2, 0.9, 0.7, "#e8e2d6", -6.3, 0.45, -6.4));
  scene.add(box(2.24, 0.06, 0.74, "#6e4a3a", -6.3, 0.92, -6.4));
  scene.add(box(0.45, 0.55, 0.4, "#3b3a46", -6.9, 1.22, -6.45));
  scene.add(box(0.2, 0.08, 0.1, "#ff6f61", -6.9, 1.3, -6.24));
  for (const [x, c] of [[-6.2, "#ffffff"], [-5.95, "#ffd166"], [-5.7, "#5fd4c4"]] as const) scene.add(cyl(0.07, 0.06, 0.14, c, x, 1.02, -6.3, 12));
  // tall fridge with stickers
  scene.add(box(0.8, 2.0, 0.7, "#cfe8ef", -7.45, 1.0, -5.3));
  scene.add(box(0.04, 0.5, 0.05, "#8aa3ab", -7.03, 1.3, -5.05));
  for (const [y, z, c] of [[1.7, -5.45, "#ff7aa8"], [1.45, -5.15, "#ffd166"], [0.9, -5.4, "#7ee0b0"]] as const) {
    const s = new THREE.Mesh(new THREE.CircleGeometry(0.07, 12), glow(c)); s.position.set(-7.04, y, z); s.rotation.y = Math.PI / 2; scene.add(s);
  }

  // bookshelf by the whiteboard
  scene.add(box(0.45, 1.9, 1.1, "#8a5a3c", -7.6, 0.95, 2.3));
  const spines = ["#ef476f", "#ffd166", "#06d6a0", "#118ab2", "#f4a261", "#9b5de5"];
  for (let shelf = 0; shelf < 3; shelf++) {
    scene.add(box(0.47, 0.04, 1.1, "#6e4a3a", -7.6, 0.4 + shelf * 0.55, 2.3));
    for (let b = 0; b < 6; b++) scene.add(box(0.3, 0.32 + ((b * 7 + shelf) % 3) * 0.05, 0.12, spines[(b + shelf * 2) % 6], -7.55, 0.6 + shelf * 0.55, 1.85 + b * 0.16));
  }

  // door (interns come in here) and the interns' table
  scene.add(box(0.12, 2.6, 1.5, "#ff9f6b", -7.82, 1.3, 4.5));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), toon("#ffc93c"));
  knob.position.set(-7.72, 1.3, 4.0); scene.add(knob);
  scene.add(box(2.0, 0.1, 1.1, "#e2b783", INTERN_TABLE.x, 0.72, INTERN_TABLE.z));
  for (const [dx, dz] of [[-0.9, -0.45], [0.9, -0.45], [-0.9, 0.45], [0.9, 0.45]]) scene.add(box(0.07, 0.72, 0.07, "#b5835a", INTERN_TABLE.x + dx, 0.36, INTERN_TABLE.z + dz));

  // meeting table on a rug
  const rug = cyl(2.1, 2.1, 0.03, "#f2c1d1", MEETING_CENTER.x, 0.015, MEETING_CENTER.z, 48); rug.castShadow = false; scene.add(rug);
  scene.add(cyl(1.1, 1.1, 0.12, "#e2b783", MEETING_CENTER.x, 0.75, MEETING_CENTER.z, 32));
  scene.add(cyl(0.12, 0.25, 0.75, "#b5835a", MEETING_CENTER.x, 0.37, MEETING_CENTER.z, 12));
  scene.add(box(0.5, 0.06, 0.5, "#e94f37", MEETING_CENTER.x + 0.3, 0.84, MEETING_CENTER.z - 0.2));   // pizza box

  // plants everywhere
  for (const [x, z, s] of [[7.3, -6.3, 1], [-7.3, 6.5, 0.9], [7.4, 2.6, 0.8], [0.4, -6.4, 0.7], [-0.2, 3.0, 0.6]] as const) plant(scene, x, z, s);
}

function plant(scene: THREE.Scene, x: number, z: number, s: number) {
  scene.add(cyl(0.32 * s, 0.25 * s, 0.55 * s, "#c4704f", x, 0.27 * s, z, 14));
  for (const [dx, dz, r] of [[0, 0, 0.62], [0.24, 0.1, 0.45], [-0.2, 0.14, 0.5], [0.05, -0.2, 0.42]] as const) {
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 0), toon("#5fae6e"));
    leaf.position.set(x + dx * s, (0.95 + r * 0.45) * s, z + dz * s); leaf.castShadow = true; scene.add(leaf);
  }
}

// ---------- the lounge ----------
/** Couch, beanbags, darts, chess, ping-pong and an arcade cabinet; update() animates the props that are in play. */
export function buildLounge(scene: THREE.Scene) {
  // rug under the couch corner
  const rug = box(4.6, 0.03, 3.2, "#ffd166", 5.2, 0.015, 5.0); rug.castShadow = false; scene.add(rug);
  // couch facing the room
  scene.add(box(2.7, 0.42, 0.95, "#5b6ee1", 5.6, 0.32, 4.25));
  scene.add(box(2.7, 0.75, 0.3, "#4a5bc9", 5.6, 0.75, 3.75));
  for (const sx of [-1, 1]) scene.add(box(0.3, 0.6, 0.95, "#4a5bc9", 5.6 + sx * 1.35, 0.5, 4.25));
  for (const x of [4.9, 5.6, 6.3]) scene.add(box(0.62, 0.12, 0.8, "#7183ee", x, 0.58, 4.3));
  // coffee table with a laptop and snacks
  scene.add(box(1.4, 0.08, 0.7, "#2b2230", 5.6, 0.45, 5.35));
  for (const [dx, dz] of [[-0.6, -0.28], [0.6, -0.28], [-0.6, 0.28], [0.6, 0.28]]) scene.add(box(0.06, 0.42, 0.06, "#2b2230", 5.6 + dx, 0.21, 5.35 + dz));
  scene.add(box(0.5, 0.03, 0.35, "#c9ccd6", 5.3, 0.51, 5.35));
  scene.add(cyl(0.16, 0.12, 0.1, "#ef476f", 5.95, 0.54, 5.3, 14));
  // beanbags
  for (const [x, z, c] of [[3.3, 4.5, "#ef476f"], [3.0, 5.8, "#06d6a0"], [7.4, 5.8, "#9b5de5"]] as const) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 12), toon(c));
    b.scale.set(1, 0.55, 1); b.position.set(x, 0.28, z); b.castShadow = b.receiveShadow = true; scene.add(b);
  }

  // dart board on the brick wall
  const DB = new THREE.Vector3(6.9, 1.7, -6.8);
  const ringC = ["#2b2230", "#f3efe6", "#e0475b", "#27a36b", "#2b2230"];
  ringC.forEach((c, i) => { const r = cyl(0.36 - i * 0.075, 0.36 - i * 0.075, 0.04 + i * 0.005, c, DB.x, DB.y, DB.z + 0.02 + i * 0.004, 28); r.rotation.x = Math.PI / 2; scene.add(r); });
  const dart = new THREE.Group();
  const dBody = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6), toon("#ffc93c")); dBody.rotation.x = Math.PI / 2; dart.add(dBody);
  const dFin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.07, 4), toon("#ef476f")); dFin.rotation.x = -Math.PI / 2; dFin.position.z = 0.1; dart.add(dFin);
  dart.visible = false; scene.add(dart);

  // ping-pong table
  const PT = new THREE.Vector3(4.4, 0, -1.6);
  scene.add(box(2.4, 0.06, 1.3, "#1f7a5c", PT.x, 0.76, PT.z));
  scene.add(box(2.42, 0.01, 0.03, "#ffffff", PT.x, 0.795, PT.z));
  scene.add(box(0.03, 0.15, 1.36, "#f3efe6", PT.x, 0.86, PT.z));
  for (const [dx, dz] of [[-1.05, -0.55], [1.05, -0.55], [-1.05, 0.55], [1.05, 0.55]]) scene.add(box(0.06, 0.76, 0.06, "#2b2230", PT.x + dx, 0.38, PT.z + dz));
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glow("#ffffff")); ball.visible = false; scene.add(ball);

  // chess table with two stools
  const CT = new THREE.Vector3(1.9, 0, 1.6);
  const checker = canvasTexture(128, 128, g => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { g.fillStyle = (i + j) % 2 ? "#6e4a3a" : "#f3e2c3"; g.fillRect(i * 16, j * 16, 16, 16); } });
  scene.add(cyl(0.5, 0.5, 0.06, "#8a5a3c", CT.x, 0.62, CT.z, 24));
  scene.add(cyl(0.07, 0.2, 0.6, "#6e4a3a", CT.x, 0.3, CT.z, 12));
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), new THREE.MeshBasicMaterial({ map: checker }));
  board.rotation.x = -Math.PI / 2; board.position.set(CT.x, 0.655, CT.z); scene.add(board);
  const pieces: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Mesh(i % 3 === 0 ? new THREE.ConeGeometry(0.03, 0.1, 8) : new THREE.CylinderGeometry(0.02, 0.03, 0.07, 8), toon(i < 4 ? "#fbf8f3" : "#2b2230"));
    p.position.set(CT.x - 0.2 + (i % 4) * 0.13, 0.7, CT.z + (i < 4 ? -0.2 : 0.2)); scene.add(p); pieces.push(p);
  }
  for (const dz of [-0.75, 0.75]) scene.add(cyl(0.22, 0.2, 0.42, "#ffd166", CT.x, 0.21, CT.z + dz, 16));

  // arcade cabinet against the brick
  const AC = new THREE.Vector3(1.4, 0, -6.35);
  scene.add(box(0.9, 1.9, 0.7, "#9b5de5", AC.x, 0.95, AC.z));
  scene.add(box(0.92, 0.25, 0.72, "#ffd166", AC.x, 1.78, AC.z));
  scene.add(box(0.9, 0.12, 0.35, "#2b2230", AC.x, 1.0, AC.z + 0.45));
  for (const [dx, c] of [[-0.2, "#ef476f"], [0.05, "#06d6a0"], [0.22, "#ffd166"]] as const) scene.add(cyl(0.04, 0.04, 0.04, c, AC.x + dx, 1.08, AC.z + 0.5, 10));
  const screenMat = glow("#2b2a4a");
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.5), screenMat); scr.position.set(AC.x, 1.42, AC.z + 0.36); scene.add(scr);

  const dartFrom = loungeSpot("dart").pos.clone().add(new THREE.Vector3(0.15, 1.45, -0.3));
  const scratch = new THREE.Vector3();
  const update = (t: number, playing: Set<string>) => {
    // darts: one leaves the hand at release, flies to the board and stays until the next aim
    dart.visible = playing.has("dart");
    if (dart.visible) {
      const p = t % DART_CYCLE, n = Math.floor(t / DART_CYCLE);
      const hitAt = scratch.set(DB.x + Math.sin(n * 2.3) * 0.16, DB.y + Math.cos(n * 1.7) * 0.14, DB.z + 0.12);
      if (p < DART_RELEASE) dart.visible = false;
      else {
        const k = Math.min(1, (p - DART_RELEASE) / 0.35);
        dart.position.lerpVectors(dartFrom, hitAt, k); dart.position.y += Math.sin(k * Math.PI) * 0.25;
        dart.lookAt(hitAt.x, hitAt.y, hitAt.z + 5);
      }
    }
    // ping-pong ball: a bouncing rally between the two paddles
    ball.visible = playing.has("pingA") && playing.has("pingB");
    if (ball.visible) {
      const p = (t % RALLY) / RALLY, half = p < 0.5 ? p * 2 : (p - 0.5) * 2;
      const [x0, x1] = p < 0.5 ? [PT.x - 1.35, PT.x + 1.35] : [PT.x + 1.35, PT.x - 1.35];
      ball.position.set(x0 + (x1 - x0) * half, 0.8 + Math.abs(Math.sin(half * Math.PI * 2)) * 0.35, PT.z + Math.sin(t * 1.3) * 0.3);
    }
    // chess: every few seconds a piece slides a square
    const moves = Math.floor(t / 3.5);
    pieces.forEach((pc, i) => { const base = (i < 4 ? -0.2 : 0.2); pc.position.z = CT.z + base + (playing.has("chessA") && playing.has("chessB") ? ((moves + i) % 4 === 0 ? (i < 4 ? 0.07 : -0.07) : 0) : 0); });
    // arcade screen: busy colours while someone plays, a slow attract glow otherwise
    if (playing.has("arcade")) screenMat.color.setHSL((t * 0.6) % 1, 0.75, 0.55 + Math.sin(t * 13) * 0.08);
    else screenMat.color.setHSL(0.72, 0.4, 0.22 + Math.sin(t * 1.5) * 0.05);
  };
  return { update };
}

// ---------- desks ----------
/** A worker desk with a monitor (glows in the occupant's colour while working), a chair, a mug and a little plant. */
export function buildDesk(lead = false, seed = 0) {
  const g = new THREE.Group();
  const w = lead ? 2.3 : 1.6;
  g.add(box(w, 0.1, 0.9, lead ? "#c98f5a" : "#f2e6d4", 0, 0.75, 0));
  for (const sx of [-1, 1]) g.add(box(0.06, 0.72, 0.8, lead ? "#8a5a3c" : "#ff9f6b", sx * (w / 2 - 0.08), 0.37, 0));
  const screens: THREE.MeshBasicMaterial[] = [];
  for (const dx of lead ? [-0.45, 0.45] : [0]) {
    g.add(box(0.8, 0.52, 0.06, "#2b2230", dx, 1.13, 0.2));
    g.add(box(0.1, 0.25, 0.1, "#2b2230", dx, 0.88, 0.2));
    const m = glow("#3a3550"); screens.push(m);
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.02), m); s.position.set(dx, 1.13, 0.16); g.add(s);
  }
  g.add(box(0.55, 0.03, 0.18, "#e8e8ef", 0, 0.81, -0.12));
  g.add(cyl(0.06, 0.05, 0.12, ["#ffd166", "#5fd4c4", "#ef476f", "#ffffff"][seed % 4], w / 2 - 0.22, 0.86, -0.15, 12));
  if (seed % 2 === 0) {
    g.add(cyl(0.07, 0.06, 0.1, "#c4704f", -w / 2 + 0.2, 0.85, 0.15, 10));
    const l = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), toon("#5fae6e")); l.position.set(-w / 2 + 0.2, 0.98, 0.15); g.add(l);
  }
  // chair behind the desk, where the worker sits
  const chair = new THREE.Group();
  chair.add(box(0.55, 0.08, 0.5, lead ? "#d97757" : "#3b3a46", 0, 0.48, 0));
  chair.add(box(0.55, 0.6, 0.08, lead ? "#d97757" : "#3b3a46", 0, 0.8, -0.26));
  chair.add(cyl(0.04, 0.04, 0.42, "#2b2230", 0, 0.23, 0, 8));
  chair.position.z = -0.95; g.add(chair);
  const setScreen = (color: string | null) => screens.forEach(m => m.color.set(color ?? "#3a3550"));
  return { group: g, setScreen };
}

/** A framed board on the back wall for a skill; glows while the skill is active. */
export function buildSkillBoard(index: number) {
  const g = new THREE.Group();
  const x = -1.6 + (index % 4) * 1.15, y = 3.6 - Math.floor(index / 4) * 0.95;
  g.position.set(x, y, -6.8);
  const frame = box(1, 0.75, 0.06, "#7b5a8f", 0, 0, 0);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.63, 0.02), new THREE.MeshBasicMaterial({ color: "#fbf8f3" }));
  face.position.z = 0.04;
  g.add(frame, face);
  const setActive = (on: boolean) => (face.material as THREE.MeshBasicMaterial).color.set(on ? "#e9dcff" : "#fbf8f3");
  return { group: g, setActive, anchor: new THREE.Vector3(x, y, -6.7) };
}
