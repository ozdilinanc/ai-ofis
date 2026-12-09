import * as THREE from "three";
import type { Pose } from "./pose.js";

export type Accessory = "crown" | "headphones" | "beret" | "cap" | "none";

const SKIN = "#ffd9bf";
const INK = "#2b2230";

function mat(color: string, opts: Partial<THREE.MeshToonMaterialParameters> = {}) {
  return new THREE.MeshToonMaterial({ color, ...opts });
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

function shade(hex: string, k: number) {
  return "#" + new THREE.Color(hex).multiplyScalar(k).getHexString();
}

/**
 * A chibi worker: big round head (about 0.9× body height), dot eyes with a highlight,
 * blush cheeks, stubby arms and legs. Faces +z. Origin at the feet.
 */
export function createCharacter(opts: { color: string; accessory: Accessory }) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const cloth = mat(opts.color);
  const clothDark = mat(shade(opts.color, 0.78));
  const skin = mat(SKIN);
  const ink = new THREE.MeshBasicMaterial({ color: INK });
  const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });

  // legs + feet
  for (const sx of [-0.13, 0.13]) {
    body.add(mesh(new THREE.CapsuleGeometry(0.075, 0.1, 4, 10), clothDark, sx, 0.13, 0));
    body.add(mesh(new THREE.SphereGeometry(0.095, 14, 10), mat(INK), sx, 0.05, 0.04));
  }

  // torso: a soft rounded bean
  const torso = mesh(new THREE.CapsuleGeometry(0.24, 0.16, 6, 16), cloth, 0, 0.46, 0);
  torso.scale.set(1, 1, 0.85);
  body.add(torso);
  // tummy patch
  const patch = mesh(new THREE.SphereGeometry(0.14, 16, 12), mat(shade(opts.color, 1.18)), 0, 0.42, 0.15);
  patch.scale.set(1, 1.1, 0.35);
  body.add(patch);

  // arms (pivot at shoulder)
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.27, 0.58, 0);
    const arm = mesh(new THREE.CapsuleGeometry(0.065, 0.16, 4, 10), cloth, 0, -0.1, 0);
    pivot.add(arm);
    pivot.add(mesh(new THREE.SphereGeometry(0.075, 12, 10), skin, 0, -0.22, 0));
    pivot.rotation.z = side * 0.25;
    body.add(pivot);
    arms.push(pivot);
  }

  // head (pivot at neck)
  const head = new THREE.Group();
  head.position.set(0, 0.74, 0);
  body.add(head);
  const skull = mesh(new THREE.SphereGeometry(0.4, 28, 22), skin, 0, 0.34, 0);
  skull.scale.set(1.05, 0.95, 1);
  head.add(skull);
  // hair cap in a darker shade of the agent color
  const hair = mesh(new THREE.SphereGeometry(0.415, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.42), mat(shade(opts.color, 0.6)), 0, 0.36, -0.01);
  hair.scale.set(1.06, 0.98, 1.02);
  head.add(hair);
  // fringe tufts
  for (const [x, r] of [[-0.14, 0.35], [0, 0], [0.14, -0.35]] as const) {
    const tuft = mesh(new THREE.SphereGeometry(0.1, 12, 10), mat(shade(opts.color, 0.6)), x, 0.58, 0.3);
    tuft.scale.set(1, 0.7, 0.6);
    tuft.rotation.z = r;
    head.add(tuft);
  }

  // eyes: open (dot + highlight), closed (flat line), happy (arc)
  const eyes = { open: new THREE.Group(), closed: new THREE.Group(), happy: new THREE.Group() };
  for (const sx of [-0.14, 0.14]) {
    const dot = mesh(new THREE.SphereGeometry(0.055, 14, 12), ink, sx, 0.33, 0.36);
    dot.scale.set(0.85, 1.15, 0.5);
    eyes.open.add(dot);
    eyes.open.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), white, sx + 0.018, 0.36, 0.39));
    const line = mesh(new THREE.BoxGeometry(0.1, 0.018, 0.02), ink, sx, 0.31, 0.38);
    eyes.closed.add(line);
    const arc = mesh(new THREE.TorusGeometry(0.045, 0.012, 6, 16, Math.PI), ink, sx, 0.31, 0.38);
    eyes.happy.add(arc);
  }
  Object.values(eyes).forEach(g => head.add(g));

  // blush + tiny mouth
  for (const sx of [-0.23, 0.23]) {
    const b = mesh(new THREE.CircleGeometry(0.055, 16), new THREE.MeshBasicMaterial({ color: "#ff9fb0", transparent: true, opacity: 0.75 }), sx, 0.24, 0.355);
    b.rotation.y = sx * 1.1;
    head.add(b);
  }
  const mouth = mesh(new THREE.TorusGeometry(0.03, 0.01, 6, 12, Math.PI), ink, 0, 0.22, 0.39);
  mouth.rotation.z = Math.PI;
  head.add(mouth);

  addAccessory(head, opts.accessory, opts.color);

  const setPose = (p: Pose) => {
    body.position.y = p.bob;
    head.rotation.z = p.headTilt;
    arms[0].rotation.x = -p.armSwing;
    arms[1].rotation.x = -p.armSwing * (p.armSwing > 0.5 ? 1 : 0.6) + (p.armSwing > 0.5 ? 0 : Math.sin(p.armSwing * 9) * 0.2);
    if (p.armSwing > 0.8) arms[1].rotation.z = 2.4; else arms[1].rotation.z = 0.25; // raised hand when asking
    if (p.arms) { arms[0].rotation.x = p.arms[0]; arms[1].rotation.x = p.arms[1]; arms[1].rotation.z = 0.25; }
    eyes.open.visible = p.eyes === "open";
    eyes.closed.visible = p.eyes === "closed";
    eyes.happy.visible = p.eyes === "happy";
  };
  setPose({ bob: 0, armSwing: 0, eyes: "open", zzz: false, headTilt: 0 });
  return { group, setPose };
}

function addAccessory(head: THREE.Group, a: Accessory, color: string) {
  if (a === "crown") {
    const gold = mat("#ffc93c", { emissive: new THREE.Color("#5a3d00") });
    const ring = mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.08, 20, 1, true), gold, 0, 0.76, 0);
    (ring.material as THREE.Material).side = THREE.DoubleSide;
    head.add(ring);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      head.add(mesh(new THREE.ConeGeometry(0.045, 0.1, 6), gold, Math.sin(ang) * 0.17, 0.84, Math.cos(ang) * 0.17));
      head.add(mesh(new THREE.SphereGeometry(0.022, 8, 6), mat("#ff6f91"), Math.sin(ang) * 0.17, 0.9, Math.cos(ang) * 0.17));
    }
  }
  if (a === "headphones") {
    const dark = mat("#33323d");
    const band = mesh(new THREE.TorusGeometry(0.42, 0.035, 8, 28, Math.PI), dark, 0, 0.36, 0);
    head.add(band);
    for (const sx of [-1, 1]) {
      const cup = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 18), dark, sx * 0.42, 0.33, 0);
      cup.rotation.z = Math.PI / 2;
      head.add(cup);
      const pad = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.085, 18), mat(color), sx * 0.43, 0.33, 0);
      pad.rotation.z = Math.PI / 2;
      head.add(pad);
    }
  }
  if (a === "beret") {
    const b = mesh(new THREE.SphereGeometry(0.3, 22, 14), mat(shade(color, 0.85)), 0.06, 0.7, -0.02);
    b.scale.set(1.2, 0.35, 1.15);
    b.rotation.z = -0.2;
    head.add(b);
    head.add(mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.07, 8), mat(shade(color, 0.6)), 0.06, 0.8, -0.02));
  }
  if (a === "cap") {
    const c = mesh(new THREE.SphereGeometry(0.4, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat(color), 0, 0.42, 0);
    head.add(c);
    const brim = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 20, 1, false, -Math.PI / 2, Math.PI), mat(shade(color, 0.8)), 0, 0.44, 0.3);
    head.add(brim);
  }
}
