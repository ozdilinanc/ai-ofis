import type { AgentStatus } from "../reducer.js";

export interface Pose { bob: number; armSwing: number; eyes: "open" | "closed" | "happy"; zzz: boolean; headTilt: number; lookAt?: [number, number, number] }

/** Blink for ~120 ms roughly every 3.7 s (deterministic in t, seconds). */
const blinking = (t: number) => (t % 3.7) < 0.12;

export function poseFor(status: AgentStatus, t: number): Pose {
  switch (status) {
    case "resting": return { bob: 0, armSwing: 0, eyes: "closed", zzz: true, headTilt: 0.35 };
    case "working": return { bob: Math.sin(t * 9) * 0.015, armSwing: 0.35 + Math.sin(t * 18) * 0.3, eyes: blinking(t) ? "closed" : "open", zzz: false, headTilt: 0.08 };
    case "asking": return { bob: Math.abs(Math.sin(t * 5)) * 0.12, armSwing: 0.9, eyes: "open", zzz: false, headTilt: Math.sin(t * 2) * 0.15 };
    case "thinking": return { bob: Math.sin(t * 1.6) * 0.03, armSwing: 0.15, eyes: blinking(t) ? "closed" : "open", zzz: false, headTilt: -0.2 };
    case "meeting": return { bob: Math.sin(t * 3) * 0.03, armSwing: 0.2 + Math.sin(t * 4) * 0.15, eyes: (t % 2.5) < 0.9 ? "happy" : "open", zzz: false, headTilt: Math.sin(t * 1.3) * 0.1 };
    case "absent": return { bob: 0, armSwing: 0, eyes: "closed", zzz: false, headTilt: 0 };
    default: return { bob: Math.sin(t * 2) * 0.03, armSwing: 0, eyes: blinking(t) ? "closed" : "open", zzz: false, headTilt: 0 };
  }
}
