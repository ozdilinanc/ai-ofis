import type { AgentStatus } from "../reducer.js";

/**
 * arms: shoulder rotation (radians, negative = forward/up) for [left, right]; overrides armSwing when set.
 * sit: how far the body is lowered (sitting on a chair, stool, couch or beanbag).
 */
export interface Pose { bob: number; armSwing: number; eyes: "open" | "closed" | "happy"; zzz: boolean; headTilt: number; lookAt?: [number, number, number]; arms?: [number, number]; sit?: number }

/** Blink for ~120 ms roughly every 3.7 s (deterministic in t, seconds). */
const blinking = (t: number) => (t % 3.7) < 0.12;
const open = (t: number) => (blinking(t) ? "closed" : "open");

export function poseFor(status: AgentStatus, t: number): Pose {
  switch (status) {
    case "resting": return { bob: 0, armSwing: 0, eyes: "closed", zzz: true, headTilt: 0.35 };
    case "working": return { bob: Math.sin(t * 9) * 0.015, armSwing: 0.35 + Math.sin(t * 18) * 0.3, eyes: open(t), zzz: false, headTilt: 0.08 };
    case "asking": return { bob: Math.abs(Math.sin(t * 5)) * 0.12, armSwing: 0.9, eyes: "open", zzz: false, headTilt: Math.sin(t * 2) * 0.15 };
    case "thinking": return { bob: Math.sin(t * 1.6) * 0.03, armSwing: 0.15, eyes: open(t), zzz: false, headTilt: -0.2 };
    case "meeting": return { bob: Math.sin(t * 3) * 0.03, armSwing: 0.2 + Math.sin(t * 4) * 0.15, eyes: (t % 2.5) < 0.9 ? "happy" : "open", zzz: false, headTilt: Math.sin(t * 1.3) * 0.1 };
    case "absent": return { bob: 0, armSwing: 0, eyes: "closed", zzz: false, headTilt: 0 };
    default: return { bob: Math.sin(t * 2) * 0.03, armSwing: 0, eyes: open(t), zzz: false, headTilt: 0 };
  }
}

export type Activity = "dart" | "chess" | "pingA" | "pingB" | "arcade" | "bean" | "couch";

/** One dart every DART_CYCLE s; it leaves the hand at DART_RELEASE into the cycle. */
export const DART_CYCLE = 2.6, DART_RELEASE = 0.9;
/** A ping-pong rally: A hits at 0, B at RALLY/2. */
export const RALLY = 1.6;

const ease = (x: number) => x * x * (3 - 2 * x);

/** Poses for workers with nothing to do, playing in the lounge. t is the shared clock so props stay in step. */
export function activityPose(a: Activity, t: number): Pose {
  switch (a) {
    case "dart": {
      const p = t % DART_CYCLE;
      // aim (arm up and back), throw forward, then relax
      const arm = p < 0.6 ? -2.6 * ease(p / 0.6) : p < DART_RELEASE ? -2.6 + 1.4 * ease((p - 0.6) / 0.3) : -1.2 * (1 - ease(Math.min(1, (p - DART_RELEASE) / 0.8)));
      return { bob: p > 0.6 && p < 1.1 ? 0.03 : 0, armSwing: 0, arms: [0, arm], eyes: p < 1 ? "open" : (p > 1.4 && p < 2.2 ? "happy" : open(t)), zzz: false, headTilt: p < 0.9 ? -0.08 : 0 };
    }
    case "chess": {
      // think, and every few seconds reach out to move a piece
      const p = t % 7;
      const reach = p > 5.6 && p < 6.6 ? -1.3 * Math.sin(((p - 5.6) / 1) * Math.PI) : 0;
      return { bob: 0, armSwing: 0, arms: [0, reach], eyes: open(t), zzz: false, headTilt: -0.22 + Math.sin(t * 0.7) * 0.06, sit: 0.2 };
    }
    case "pingA": case "pingB": {
      const off = a === "pingA" ? 0 : RALLY / 2;
      const p = ((t - off) % RALLY + RALLY) % RALLY;
      const hit = Math.exp(-((p - 0) ** 2) / 0.02) + Math.exp(-((p - RALLY) ** 2) / 0.02);
      return { bob: Math.abs(Math.sin(t * 6)) * 0.04, armSwing: 0, arms: [-0.2, -0.3 - 1.2 * hit], eyes: "open", zzz: false, headTilt: Math.sin(t * Math.PI * 2 / RALLY) * 0.08 };
    }
    case "arcade":
      return { bob: Math.sin(t * 7) * 0.015, armSwing: 0, arms: [-0.95 + Math.sin(t * 23) * 0.12, -0.95 + Math.sin(t * 19 + 1) * 0.14], eyes: open(t), zzz: false, headTilt: Math.sin(t * 1.9) * 0.08 };
    case "bean":
      return { bob: Math.sin(t * 1.2) * 0.02, armSwing: 0, arms: [-0.5, -0.5], eyes: (t % 6) < 1.2 ? "happy" : open(t), zzz: false, headTilt: 0.25, sit: 0.32 };
    case "couch":
      return { bob: Math.sin(t * 0.9) * 0.01, armSwing: 0, arms: [0, 0], eyes: "closed", zzz: true, headTilt: 0.4, sit: 0.12 };
  }
}
