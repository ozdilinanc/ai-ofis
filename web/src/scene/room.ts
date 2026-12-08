import * as THREE from "three";

export const toon = (color: string, extra: Partial<THREE.MeshToonMaterialParameters> = {}) => new THREE.MeshToonMaterial({ color, ...extra });

export function box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
  return m;
}

/** Floor, two back walls with windows, a plant, the door and the meeting table. */
export function buildRoom(scene: THREE.Scene) {
  const floor = new THREE.Mesh(new THREE.BoxGeometry(16, 0.3, 14), toon("#d9a86c"));
  floor.position.y = -0.15; floor.receiveShadow = true; scene.add(floor);
  // wood planks
  for (let i = -7; i <= 7; i += 1.4) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 14), new THREE.MeshBasicMaterial({ color: "#c08f55" }));
    line.position.set(i, 0.005, 0); scene.add(line);
  }
  const rug = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.04, 48), toon("#a8d8c4"));
  rug.position.set(0, 0.02, 0.6); rug.receiveShadow = true; scene.add(rug);

  const wallColor = "#9aa3c7";
  scene.add(box(16, 5, 0.3, wallColor, 0, 2.5, -7));
  scene.add(box(0.3, 5, 14, "#8d96bd", -8, 2.5, 0));
  // skirting
  scene.add(box(16, 0.25, 0.32, "#7b83aa", 0, 0.12, -6.84));
  // windows on the back wall
  for (const x of [-5, 5]) {
    scene.add(box(2.4, 1.7, 0.1, "#f3efe6", x, 2.9, -6.82));
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.4, 0.05), new THREE.MeshBasicMaterial({ color: "#bfe3f2" }));
    glass.position.set(x, 2.9, -6.76); scene.add(glass);
    scene.add(box(0.08, 1.4, 0.06, "#f3efe6", x, 2.9, -6.72));
  }
  // plant
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.28, 0.6, 14), toon("#c4704f"));
  pot.position.set(-7, 0.3, -6); pot.castShadow = true; scene.add(pot);
  for (const [dx, dz, s] of [[0, 0, 0.7], [0.25, 0.1, 0.5], [-0.2, 0.15, 0.55]] as const) {
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), toon("#5fae6e"));
    leaf.position.set(-7 + dx, 1.05 + s * 0.4, -6 + dz); leaf.castShadow = true; scene.add(leaf);
  }
  // door on the left wall (interns come in here)
  scene.add(box(0.12, 2.6, 1.5, "#b5835a", -7.82, 1.3, 4.5));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), toon("#ffc93c"));
  knob.position.set(-7.72, 1.3, 4.0); scene.add(knob);
  // intern table
  scene.add(box(2.2, 0.12, 1, "#e2b783", -6, 0.75, 2.2));
  for (const [x, z] of [[-6.95, 1.8], [-5.05, 1.8], [-6.95, 2.6], [-5.05, 2.6]]) scene.add(box(0.08, 0.75, 0.08, "#b5835a", x, 0.37, z));
  // meeting table
  const top = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.12, 32), toon("#e2b783"));
  top.position.set(0, 0.75, 4.2); top.castShadow = top.receiveShadow = true; scene.add(top);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, 0.75, 12), toon("#b5835a"));
  leg.position.set(0, 0.37, 4.2); scene.add(leg);
}

export const MEETING_CENTER = new THREE.Vector3(0, 0, 4.2);
export const DOOR = new THREE.Vector3(-7.2, 0, 4.5);
export const INTERN_SEATS = [new THREE.Vector3(-6.6, 0, 1.4), new THREE.Vector3(-5.4, 0, 1.4), new THREE.Vector3(-6.6, 0, 3.1), new THREE.Vector3(-5.4, 0, 3.1)];

/** A desk with a monitor whose screen glows in the agent's color while working. */
export function buildDesk(color: string, lead = false) {
  const g = new THREE.Group();
  const w = lead ? 2.2 : 1.6;
  g.add(box(w, 0.12, 0.9, lead ? "#c98f5a" : "#e2b783", 0, 0.75, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.08, 0.75, 0.08, "#b5835a", sx * (w / 2 - 0.1), 0.37, sz * 0.35));
  g.add(box(0.8, 0.52, 0.06, "#2b2230", 0, 1.13, 0.2));
  g.add(box(0.1, 0.25, 0.1, "#2b2230", 0, 0.88, 0.2));
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.02), new THREE.MeshBasicMaterial({ color: "#3a3550" }));
  screen.position.set(0, 1.13, 0.16); g.add(screen);
  const sign = new THREE.Group();
  sign.add(box(0.7, 0.3, 0.04, "#f3efe6", 0, 0.98, -0.42));
  sign.visible = false; g.add(sign);
  const setScreen = (on: boolean, dim = false) => (screen.material as THREE.MeshBasicMaterial).color.set(on ? color : dim ? "#1f1c2b" : "#3a3550");
  return { group: g, setScreen, sign };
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
