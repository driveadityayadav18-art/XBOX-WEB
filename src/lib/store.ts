import type Lenis from "lenis";

// Mutable, non-reactive state shared between the React UI and the WebGL loop.
export type Mode = "short" | "full";

export const store = {
  /** eased scene position 0..4 */
  s: 0,
  pointer: { x: 0, y: 0 },
  drag: { active: false, yaw: 0, pitch: 0 },
  mode: "short" as Mode,
  live: false,
  liveTourStep: 0,
  hairTrigger: false,
  gyroEnabled: false,
  bootScanAt: -1,
  hapticPulseAt: -1,
  hudEvent: {
    text: "READY · 1000Hz",
    color: "rgba(255,255,255,0.55)",
    dot: false,
    at: -1,
    spikeAmp: 0,
    spikeColor: "#D8F328",
    spikeAt: -1,
  },
  hoveredNode: null as string | null,
  input: {
    axes: [0, 0, 0, 0] as number[],
    buttons: new Array(19).fill(0) as number[],
  },
  pointerButtons: new Array(19).fill(0) as number[],
  onInputActivity: null as ((kind: "stick" | "face" | "trigger" | "paddle") => void) | null,
  highlight: null as string | null,
  spinAt: -1,
  narrow: false,
  lenis: null as Lenis | null,
  pollLiveInput: null as (() => void) | null,
};

export type Pose = {
  x: number; // fraction of stage width (-0.5..0.5 ≈ edges)
  y: number; // fraction of stage height (+ up)
  z: number; // curved 3D depth swoop
  w: number; // model width as a fraction of the stage unit
  rx: number;
  ry: number;
  rz: number;
  ex: number; // explode 0..1
  o: number; // opacity
};

const P = (x: number, y: number, w: number, rx: number, ry: number, rz: number, ex = 0, o = 1, z = 0): Pose => ({
  x, y, z, w, rx, ry, rz, ex, o,
});

export const POSES: Pose[] = [
  // 0 · Precision (hero: overlaps lower ~35-40% of C I S I O, right grip dips into sunlit cloud puff)
  P(0.01, 0.068, 0.61, 0.11, -0.24, -0.04),
  // 1 · Zero drift (exploded 4-layer diagonal fan cutting across D R I F T)
  P(0.11, 0.045, 0.54, 0.25, -0.74, -0.06, 1),
  // 2 · Craft (rear-angled on left, showing rear spine, trigger locks & metal paddles)
  P(-0.19, 0.01, 0.74, 0.14, -2.62, -0.18),
  // 3 · Live test (front-facing centered subtle left-3/4 turn with crisp colored ABXY)
  P(0.0, -0.01, 0.66, 0.11, -0.20, -0.04),
  // 4 · Reserve (fades cleanly out while clouds return softly)
  P(0.0, 0.04, 0.62, 0.12, 0.22, 0, 0, 0),
];

export const POSES_NARROW: Pose[] = [
  P(0.0, 0.05, 0.78, 0.11, -0.24, -0.04),
  P(0.0, 0.06, 0.66, 0.25, -0.74, -0.06, 1),
  P(0.0, 0.16, 0.90, 0.21, -2.62, -0.18),
  P(0.0, 0.14, 0.80, 0.11, -0.20, -0.04),
  P(0.0, 0.16, 0.65, 0.12, 0.22, 0, 0, 0),
];

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Raw scroll position (0..4) -> eased scene float with holds on every scene. */
export function easeScene(raw: number) {
  if (raw >= 4) return 4;
  if (raw <= 0) return 0;
  const i = Math.floor(raw);
  const f = raw - i;
  return i + smooth(0.26, 0.74, f);
}

export function samplePose(s: number, narrow: boolean): Pose {
  const list = narrow ? POSES_NARROW : POSES;
  const i = Math.min(3, Math.floor(s));
  const f = clamp(s - i);
  // Non-linear power2.inOut easing + curved 3D Z/X/Y arc swoop between holds
  const e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
  const arc = Math.sin(e * Math.PI);
  const xArc = arc * (i === 0 ? -0.045 : i === 1 ? 0.055 : 0);
  const yArc = arc * 0.022;
  const zArc = i < 3 ? arc * 0.35 : 0;

  const a = list[i];
  const b = list[i + 1];
  const o = i >= 3 ? clamp(1 - smooth(3.05, 3.62, s)) : lerp(a.o, b.o, e);
  return {
    x: lerp(a.x, b.x, e) + xArc,
    y: lerp(a.y, b.y, e) + yArc,
    z: lerp(a.z, b.z, e) + zArc,
    w: lerp(a.w, b.w, e),
    rx: lerp(a.rx, b.rx, e),
    ry: lerp(a.ry, b.ry, e),
    rz: lerp(a.rz, b.rz, e),
    ex: lerp(a.ex, b.ex, e),
    o,
  };
}
