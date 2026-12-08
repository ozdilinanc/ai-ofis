import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createCharacter, type Accessory } from "./scene/character.js";
import { poseFor } from "./scene/pose.js";
import type { AgentStatus } from "./reducer.js";

const stage = document.getElementById("stage")!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color("#26304a");
const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
cam.position.set(0, 2.6, 7.2);
const controls = new OrbitControls(cam, renderer.domElement);
controls.target.set(0, 0.8, 0);
controls.enableDamping = true;
controls.minDistance = 3; controls.maxDistance = 12;

scene.add(new THREE.HemisphereLight("#fff3e2", "#4a4f7a", 1.6));
const sun = new THREE.DirectionalLight("#fff6ea", 2.2);
sun.position.set(3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 6;
scene.add(sun);

const rug = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.08, 64), new THREE.MeshToonMaterial({ color: "#a8d8c4" }));
rug.receiveShadow = true; rug.position.y = -0.04; scene.add(rug);
const rugEdge = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.06, 8, 64), new THREE.MeshToonMaterial({ color: "#f3efe6" }));
rugEdge.rotation.x = Math.PI / 2; scene.add(rugEdge);

const cast: { label: string; color: string; acc: Accessory; x: number }[] = [
  { label: "Codex", color: "#10a37f", acc: "headphones", x: -1.7 },
  { label: "Claude · lider", color: "#d97757", acc: "crown", x: 0 },
  { label: "Gemini", color: "#4b8bf5", acc: "beret", x: 1.7 },
];
const chars = cast.map(c => {
  const ch = createCharacter({ color: c.color, accessory: c.acc });
  ch.group.position.x = c.x; ch.group.rotation.y = -c.x * 0.12;
  scene.add(ch.group);
  const tag = document.createElement("div"); tag.className = "tag"; tag.textContent = c.label; tag.style.background = c.color; stage.appendChild(tag);
  const zzz = document.createElement("div"); zzz.className = "zzz"; zzz.textContent = "z z z"; stage.appendChild(zzz);
  return { ...c, ch, tag, zzz };
});

let status: AgentStatus = "idle";
document.querySelectorAll<HTMLButtonElement>(".bar button").forEach(b => b.addEventListener("click", () => {
  status = b.dataset.s as AgentStatus;
  document.querySelectorAll(".bar button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
}));

const v = new THREE.Vector3();
const toScreen = (p: THREE.Vector3) => { v.copy(p).project(cam); return [(v.x * 0.5 + 0.5) * stage.clientWidth, (-v.y * 0.5 + 0.5) * stage.clientHeight]; };
function resize() { renderer.setSize(stage.clientWidth, stage.clientHeight); cam.aspect = stage.clientWidth / stage.clientHeight; cam.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  chars.forEach((c, i) => {
    const pose = poseFor(status, t + i * 0.7);
    c.ch.setPose(pose);
    const [tx, ty] = toScreen(c.ch.group.localToWorld(new THREE.Vector3(0, -0.05, 0.4)));
    c.tag.style.left = tx + "px"; c.tag.style.top = ty + "px";
    const [zx, zy] = toScreen(c.ch.group.localToWorld(new THREE.Vector3(0.35, 1.75, 0)));
    c.zzz.style.left = zx + "px"; c.zzz.style.top = zy + "px"; c.zzz.style.display = pose.zzz ? "block" : "none";
  });
  controls.update();
  renderer.render(scene, cam);
});
