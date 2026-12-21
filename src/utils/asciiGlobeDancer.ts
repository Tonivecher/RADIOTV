import { getReactiveAudioState } from '../audio/reactiveTelemetry';
import { createDanceScore, type DancePose } from './danceScore';

export type Rgb = [number, number, number];
export type DancerId = 0 | 1 | 2 | 3;
export type DancerArchetype = 'male' | 'female' | 'funk' | 'rave';
export type DancerGender = DancerArchetype;

export interface GlobeDancerPalette {
  head: Rgb;
  arms: Rgb;
  body: Rgb;
  skirt: Rgb;
  legs: Rgb;
  accent: Rgb;
  hair: Rgb;
}

export interface GlobeDancerRenderOptions {
  /** Stable dancer instance id (0 = male, 1 = female, 2 = funk on Saturn, 3 = rave on Disco ball). */
  dancerId: DancerId;
  /** Silhouette & choreography archetype. */
  gender: DancerArchetype;
  /** Globe center X on target canvas (px). */
  globeCx: number;
  /** Globe center Y on target canvas (px). */
  globeCy: number;
  /** Globe radius in px. */
  globeRadius: number;
  /** Target canvas width & height. */
  canvasWidth: number;
  canvasHeight: number;
  /** Frame delta time in seconds. */
  dt: number;
  /** Elapsed time in seconds. */
  timeSec: number;
  /** Channel groove tempo in BPM. */
  grooveBpm: number;
  /** Whether animation is active. */
  animate: boolean;
  /** Normalized globe horizontal velocity (u/s) for balance inertia. */
  globeVelU: number;
  /** Normalized globe vertical velocity (v/s) for hop/inertia feedback. */
  globeVelV: number;
  /** Globe spin speed (rad/s). */
  globeSpinSpeed: number;
  /** 0..1 collision glow when the two globes bounce. */
  collisionGlow: number;
  /** Whether the user is currently dragging this globe. */
  isDragging: boolean;
  /** 0..1 portal glitch intensity. */
  glitchStrength: number;
  /** 0..1 fallback audio level passed from renderer. */
  audioLevel: number;
  /** Palette derived from the host globe so channel crossfades stay unified. */
  palette: GlobeDancerPalette;
}

interface V3 {
  x: number;
  y: number;
  z: number;
}

interface Limb {
  /** Upper segment lateral angle in XY plane (rad, 0 = straight down). */
  a1: number;
  /** Upper segment forward/back pitch in Z (rad, + = forward toward viewer). */
  f1: number;
  /** Lower segment lateral angle in XY plane (rad). */
  a2: number;
  /** Lower segment forward/back pitch in Z (rad). */
  f2: number;
}

interface Pose {
  hipX: number;
  /** Vertical offset: > 0 hops high off the globe, < 0 drops into deep squat. */
  hop: number;
  /** Lateral torso lean (rad). */
  lean: number;
  /** Whole-body tilt/roll (rad) for b-boy freezes, dips, and dramatic leans. */
  bodyRoll: number;
  /** Forward/back torso pitch (rad, + = lean forward, - = arch back). */
  torsoPitch: number;
  shoulderYaw: number;
  hipYaw: number;
  globalYaw: number;
  headTilt: number;
  headNod: number;
  hairSwing: number;
  skirtFlare: number;
  armL: Limb;
  armR: Limb;
  legL: Limb;
  legR: Limb;
}

interface Projected {
  x: number;
  y: number;
  z: number;
  k: number;
}

interface DrawItem {
  z: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

interface BodyStyle {
  shoulderW: number;
  hipW: number;
  torsoLow: number;
  torsoHigh: number;
  headR: number;
  thigh: number;
  armThick: number;
  ponytail: boolean;
  skirt: boolean;
  afro: boolean;
  visor: boolean;
  twinBuns: boolean;
  legWarmers: boolean;
}

/**
 * Beat context passed into every move so choreography locks tightly onto
 * the 1-2-3-4 beat grid AND reacts to real-time bass/mid/high audio transients.
 */
interface RhythmCtx {
  /** Continuous beat counter aligned to channel BPM. */
  beat: number;
  /** 0..1 progress inside the current 4-beat bar. */
  u: number;
  /** 0..1 sharp downbeat pulse peaking on every quarter-note kick (1, 2, 3, 4). */
  downbeat: number;
  /** 0..1 offbeat accent peaking on the "and" between beats. */
  upbeat: number;
  /** 0..1 snare/clap pulse peaking on beats 2 and 4. */
  backbeat: number;
  /** Overall movement amplitude (0.95..1.55). */
  amp: number;
  /** Real-time kick transient impulse (0..1). */
  kick: number;
  /** Real-time high-frequency shimmer (0..1). */
  high: number;
}

type MoveFn = (r: RhythmCtx) => Pose;

// ─────────────── Crisp ASCII Rasterizer Geometry (wide headroom for big moves) ───────────────

// 30x32 gives generous clearance for huge star-jumps, arabesques, wide arms, and flying ponytail
// while keeping each glyph crisp and unmistakable at 8-10px bold monospace on dpr=1.
const COLS = 30;
const ROWS = 32;
const SS = 3;
const GROUND_Y = ROWS - 2.1;
const RAMP = [':', '-', '=', '+', '*', '#', '%', '@'];
const LIGHT = { x: -0.58, y: -0.8 };
const THICK = 1.08;

const dancerCell = (radius: number) => Math.max(3.8, Math.min(5.5, radius * 0.084));

// Keep the full grid above the contact point available for jumps and raised arms.
export function dancerHeight(radius: number): number {
  return GROUND_Y * dancerCell(radius);
}

const MALE_STYLE: BodyStyle = {
  shoulderW: 3.25,
  hipW: 1.6,
  torsoLow: 2.0,
  torsoHigh: 2.8,
  headR: 2.3,
  thigh: 1.5,
  armThick: 1.06,
  ponytail: false,
  skirt: false,
  afro: false,
  visor: false,
  twinBuns: false,
  legWarmers: false,
};

const FEMALE_STYLE: BodyStyle = {
  shoulderW: 2.5,
  hipW: 2.0,
  torsoLow: 1.9,
  torsoHigh: 2.05,
  headR: 2.2,
  thigh: 1.35,
  armThick: 0.92,
  ponytail: true,
  skirt: true,
  afro: false,
  visor: false,
  twinBuns: false,
  legWarmers: false,
};

const FUNK_STYLE: BodyStyle = {
  shoulderW: 3.55,
  hipW: 1.72,
  torsoLow: 2.15,
  torsoHigh: 3.05,
  headR: 2.25,
  thigh: 1.54,
  armThick: 1.1,
  ponytail: false,
  skirt: false,
  afro: true,
  visor: true,
  twinBuns: false,
  legWarmers: false,
};

const RAVE_STYLE: BodyStyle = {
  shoulderW: 2.55,
  hipW: 1.95,
  torsoLow: 1.85,
  torsoHigh: 2.1,
  headR: 2.18,
  thigh: 1.36,
  armThick: 0.94,
  ponytail: false,
  skirt: true,
  afro: false,
  visor: false,
  twinBuns: true,
  legWarmers: true,
};

// ─────────────── Math & Expressive Easing Helpers ───────────────

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const clamp255 = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const lerpAngle = (a: number, b: number, t: number): number =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** Smooth fluid dancer curve: gentle musical phrasing without harsh frame-to-frame jumps. */
const snapSin = (rad: number, _punch = 1): number => Math.sin(rad);

const snapCos = (rad: number, _punch = 1): number => Math.cos(rad);

const limb = (a1: number, f1: number, a2: number, f2: number): Limb => ({ a1, f1, a2, f2 });

const lerpLimb = (a: Limb, b: Limb, t: number): Limb => ({
  a1: lerp(a.a1, b.a1, t),
  f1: lerp(a.f1, b.f1, t),
  a2: lerp(a.a2, b.a2, t),
  f2: lerp(a.f2, b.f2, t),
});

const blendPose = (a: Pose, b: Pose, t: number): Pose => ({
  hipX: lerp(a.hipX, b.hipX, t),
  hop: lerp(a.hop, b.hop, t),
  lean: lerp(a.lean, b.lean, t),
  bodyRoll: lerp(a.bodyRoll, b.bodyRoll, t),
  torsoPitch: lerp(a.torsoPitch, b.torsoPitch, t),
  shoulderYaw: lerp(a.shoulderYaw, b.shoulderYaw, t),
  hipYaw: lerp(a.hipYaw, b.hipYaw, t),
  globalYaw: lerpAngle(a.globalYaw, b.globalYaw, t),
  headTilt: lerp(a.headTilt, b.headTilt, t),
  headNod: lerp(a.headNod, b.headNod, t),
  hairSwing: lerp(a.hairSwing, b.hairSwing, t),
  skirtFlare: lerp(a.skirtFlare, b.skirtFlare, t),
  armL: lerpLimb(a.armL, b.armL, t),
  armR: lerpLimb(a.armR, b.armR, t),
  legL: lerpLimb(a.legL, b.legL, t),
  legR: lerpLimb(a.legR, b.legR, t),
});

const dirOf = (a: number, f: number): V3 => ({
  x: Math.sin(a) * Math.cos(f),
  y: Math.cos(a) * Math.cos(f),
  z: Math.sin(f),
});

const along = (p: V3, d: V3, len: number): V3 => ({
  x: p.x + d.x * len,
  y: p.y + d.y * len,
  z: p.z + d.z * len,
});

const rotY = (p: V3, g: number): V3 => {
  const c = Math.cos(g);
  const s = Math.sin(g);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c };
};

const rotZ = (p: V3, g: number): V3 => {
  const c = Math.cos(g);
  const s = Math.sin(g);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c, z: p.z };
};

const tone = (c: Rgb, f: number): string =>
  `rgb(${clamp255(c[0] * f)},${clamp255(c[1] * f)},${clamp255(c[2] * f)})`;

const spinWindow = (u: number, start: number, end: number, turns = 1): { yaw: number; bump: number } => {
  const t = clamp01((u - start) / (end - start));
  const eased = t * t * (3 - 2 * t);
  return { yaw: eased * Math.PI * 2 * turns, bump: Math.sin(t * Math.PI) };
};

const stepHold = (phase: number, sharpness = 2.6): number => {
  const s = Math.min(3.2, sharpness);
  const f = Math.floor(phase);
  const frac = phase - f;
  const k = 0.5 + (0.5 * Math.tanh((frac - 0.5) * s)) / Math.tanh(0.5 * s);
  return f + k;
};

// ─────────────── Reusable High-Energy Limb Primitives ───────────────

const neutralPose = (): Pose => ({
  hipX: 0,
  hop: 0,
  lean: 0,
  bodyRoll: 0,
  torsoPitch: 0,
  shoulderYaw: 0,
  hipYaw: 0,
  globalYaw: 0,
  headTilt: 0,
  headNod: 0,
  hairSwing: 0,
  skirtFlare: 0,
  armL: limb(-0.42, 0.14, -0.66, 0.34),
  armR: limb(0.42, 0.14, 0.66, 0.34),
  legL: limb(-0.22, 0.05, -0.1, -0.08),
  legR: limb(0.22, 0.05, 0.1, -0.08),
});

const armLeft = (lift: number, trail: number, flare = 0, fwd = 0): Limb => {
  const a1 = -(0.44 + 2.48 * lift + flare);
  const f1 = 0.1 + 0.24 * (1 - lift) + fwd;
  const a2 = a1 - (0.36 + trail) * (0.4 + 0.6 * lift) - 0.18 * (1 - lift);
  const f2 = 0.32 * (1 - lift) + fwd * 0.65;
  return limb(a1, f1, a2, f2);
};

const armRight = (lift: number, trail: number, flare = 0, fwd = 0): Limb => {
  const a1 = 0.44 + 2.48 * lift + flare;
  const f1 = 0.1 + 0.24 * (1 - lift) + fwd;
  const a2 = a1 + (0.36 + trail) * (0.4 + 0.6 * lift) + 0.18 * (1 - lift);
  const f2 = 0.32 * (1 - lift) + fwd * 0.65;
  return limb(a1, f1, a2, f2);
};

/** Punchy 4-on-the-floor knee drop on downbeat + springy launch on upbeat. */
const legsBeatBounce = (r: RhythmCtx, spread = 0.34) => {
  const dip = r.downbeat * (0.62 * r.amp + 0.28 * r.kick);
  const pop = r.upbeat * 1.45 * r.amp + r.kick * 0.65;
  return {
    hop: pop - dip * 0.95,
    legL: limb(-spread, 0.16 + dip, -spread * 0.55, -(0.2 + dip * 1.35)),
    legR: limb(spread, 0.16 + dip, spread * 0.55, -(0.2 + dip * 1.35)),
  };
};

const legsBeatMarch = (r: RhythmCtx) => {
  const s = snapSin(Math.PI * r.beat, 1.9);
  const liftL = Math.max(0, s);
  const liftR = Math.max(0, -s);
  return {
    hop: r.upbeat * 1.35 * r.amp + r.kick * 0.6,
    legL: limb(-0.22, 1.12 * liftL * r.amp + 0.16 * r.downbeat, -0.1, -0.95 * liftL * r.amp - 0.1),
    legR: limb(0.22, 1.12 * liftR * r.amp + 0.16 * r.downbeat, 0.1, -0.95 * liftR * r.amp - 0.1),
  };
};

const legsTogetherBounce = (r: RhythmCtx) => {
  const dip = r.downbeat * 0.36 * r.amp;
  return {
    hop: r.upbeat * 1.25 * r.amp + r.kick * 0.55,
    legL: limb(-0.08, 0.12 + dip, -0.04, -(0.16 + dip * 1.3)),
    legR: limb(0.08, 0.12 + dip, 0.04, -(0.16 + dip * 1.3)),
  };
};

// ─────────────── 24 Expressive Male Moves (Club / Breakdance / Street / DJ / Viral) ───────────────

const MALE_MOVES: readonly MoveFn[] = [
  // 0. Explosive House Jack & Alternating Sky Pump
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.2);
    const half = snapSin(Math.PI * r.beat * 0.5, 1.8);
    const k = 0.5 + 0.5 * s;
    return {
      ...neutralPose(),
      ...legsBeatMarch(r),
      hipX: half * 1.65 * r.amp,
      lean: half * 0.24 * r.amp,
      torsoPitch: r.downbeat * 0.24 * r.amp,
      shoulderYaw: half * 0.72 * r.amp,
      hipYaw: -half * 0.45 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.48,
      headTilt: Math.cos(Math.PI * r.beat) * 0.22 * r.amp,
      headNod: r.downbeat * (0.34 + r.high * 0.18),
      armL: armLeft(k, 0.32 * s + r.high * 0.2, 0.16 * k),
      armR: armRight(1 - k, -0.32 * s - r.high * 0.2, 0.16 * (1 - k)),
    };
  },

  // 1. Big Saturday Night Disco Point
  (r) => {
    const m = snapSin(Math.PI * r.beat * 0.5, 2.4);
    const k = smooth(0.5 + m * 1.15);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.4),
      hipX: m * 2.0 * r.amp,
      lean: -m * 0.28 * r.amp,
      bodyRoll: -m * 0.12,
      shoulderYaw: m * 0.68 * r.amp,
      hipYaw: -m * 0.68 * r.amp,
      globalYaw: m * 0.58,
      headTilt: m * 0.28,
      headNod: r.downbeat * 0.3,
      armL: armLeft(1 - k, 0.42 * r.downbeat, 0.26 * (1 - k)),
      armR: armRight(k, 0.42 * r.downbeat, 0.26 * k),
    };
  },

  // 2. Full 360° Spin + Deep Drop Freeze
  (r) => {
    const sp = spinWindow(r.u, 0.06, 0.62);
    const lift = sp.bump;
    const land = smooth((r.u - 0.62) / 0.18);
    const legs = legsTogetherBounce(r);
    return {
      ...neutralPose(),
      ...legs,
      hop: legs.hop + lift * 2.1 * r.amp - land * 1.2 * r.downbeat,
      bodyRoll: land * 0.22,
      globalYaw: sp.yaw,
      shoulderYaw: -lift * 0.34,
      headNod: r.downbeat * 0.28,
      armL: limb(-(1.55 + 0.72 * lift), 0.18 * lift, -(1.9 + 0.78 * lift), 0.28 * r.high),
      armR: armRight(0.88 + 0.16 * lift, 0.24 * r.downbeat, 0.16 * lift),
      legR: limb(0.2 + 0.32 * lift, -0.12 * lift, 0.42 * lift, -1.2 * lift),
    };
  },

  // 3. Hardcore Running Man / Shuffle
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.0);
    const c = snapCos(Math.PI * r.beat, 2.0);
    const stride = r.amp * 1.1;
    const fL = s * 1.05 * stride;
    const fR = -s * 1.05 * stride;
    const bendL = Math.max(0, c) * 0.98 * stride;
    const bendR = Math.max(0, -c) * 0.98 * stride;
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.85 * r.amp + r.kick * 0.8,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 0.85 * r.amp,
      lean: 0.1 * s,
      torsoPitch: 0.24 * r.amp,
      shoulderYaw: -s * 0.72 * r.amp,
      hipYaw: s * 0.58 * r.amp,
      globalYaw: 0.85 * Math.sin(Math.PI * r.beat * 0.25) + 0.62,
      headNod: r.downbeat * 0.34,
      armL: limb(-0.48, -s * 0.95 * r.amp, -0.56, -s * 0.95 * r.amp + 1.32),
      armR: limb(0.48, s * 0.95 * r.amp, 0.56, s * 0.95 * r.amp + 1.32),
      legL: limb(-0.16, fL + bendL * 0.55, -0.1, fL - bendL * 1.25 - 0.15),
      legR: limb(0.16, fR + bendR * 0.55, 0.1, fR - bendR * 1.25 - 0.15),
    };
  },

  // 4. Smooth Robot / Locking (fluid stepped poses without harsh snaps)
  (r) => {
    const st = stepHold(r.beat, 2.8);
    const q = Math.sin(st * Math.PI * 0.5);
    const q2 = Math.cos(st * Math.PI * 0.5);
    const foldL = smooth(0.5 + q2 * 0.9);
    const foldR = smooth(0.5 - q2 * 0.9);
    const tick = Math.sin(stepHold(r.beat * 1.5, 2.6) * Math.PI * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 0.45 * r.amp + r.kick * 0.3,
      hipX: q * 1.15 * r.amp,
      lean: q * 0.24 * r.amp,
      shoulderYaw: q * 0.68 * r.amp,
      hipYaw: -q2 * 0.35 * r.amp,
      globalYaw: tick * 0.38,
      headTilt: tick * 0.32,
      headNod: q2 * 0.22,
      armL: limb(-(1.45 + q * 0.55), 0.15, -(1.45 + q * 0.55) - lerp(-0.35, 1.48, foldL), 0.4),
      armR: limb(1.45 - q * 0.55, 0.15, 1.45 - q * 0.55 + lerp(-0.35, 1.48, foldR), 0.4),
      legL: limb(-0.3, 0.26 * Math.max(0, q), -0.2, -0.3 * Math.max(0, q)),
      legR: limb(0.3, 0.26 * Math.max(0, -q), 0.2, -0.3 * Math.max(0, -q)),
    };
  },

  // 5. Wide Liquid Arm Wave
  (r) => {
    const w = Math.PI * r.beat;
    const half = Math.sin(w * 0.5);
    const l1 = Math.sin(w) * r.amp;
    const l2 = Math.sin(w - 0.85) * r.amp;
    const r1 = Math.sin(w - 2.15) * r.amp;
    const r2 = Math.sin(w - 3.0) * r.amp;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.38),
      hipX: -half * 1.75 * r.amp,
      lean: -half * 0.24 * r.amp,
      shoulderYaw: Math.sin(w - 1.1) * 0.68 * r.amp,
      hipYaw: -half * 0.64 * r.amp,
      globalYaw: Math.sin(w * 0.25 + 0.8) * 0.68,
      headTilt: Math.sin(w - 1.1) * 0.3,
      headNod: r.downbeat * 0.24,
      armL: limb(-(1.56 + 0.78 * l1), 0.28 * Math.cos(w), -(1.56 + 1.12 * l2), 0.4 * r.high),
      armR: limb(1.56 + 0.78 * r1, 0.28 * Math.cos(w - 2.1), 1.56 + 1.12 * r2, 0.4 * r.high),
    };
  },

  // 6. Rave Sky-High Hands-Up Jump
  (r) => {
    const sway = snapSin(Math.PI * r.beat * 0.5, 1.8);
    const pump = 0.65 + 0.35 * r.upbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 2.85 * r.amp + r.kick * 1.1 - r.downbeat * 0.85,
      hipX: sway * 1.35 * r.amp,
      lean: sway * 0.24 * r.amp,
      shoulderYaw: sway * 0.48 * r.amp,
      hipYaw: -sway * 0.38 * r.amp,
      globalYaw: sway * 0.44,
      headTilt: -sway * 0.24,
      headNod: r.downbeat * 0.34,
      armL: armLeft(0.82 + 0.2 * pump, 0.3 * r.downbeat + r.high * 0.18, 0.18),
      armR: armRight(0.82 + 0.2 * pump, -0.3 * r.downbeat - r.high * 0.18, 0.18),
      legL: limb(-0.28 - 0.22 * r.upbeat, 0.45 * r.downbeat + 0.35 * r.upbeat, -0.2, -0.85 * r.upbeat),
      legR: limb(0.28 + 0.22 * r.upbeat, 0.45 * r.downbeat + 0.35 * r.upbeat, 0.2, -0.85 * r.upbeat),
    };
  },

  // 7. Wide Side-Step & Power Backbeat Clap
  (r) => {
    const clap = r.backbeat;
    const step = snapSin(Math.PI * r.beat * 0.5, 2.2);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.3 * r.amp + r.kick * 0.6,
      hipX: step * 2.2 * r.amp,
      lean: step * 0.24 * r.amp,
      shoulderYaw: -step * 0.46 * r.amp,
      hipYaw: step * 0.52 * r.amp,
      globalYaw: step * 0.4,
      headTilt: -step * 0.24,
      headNod: clap * 0.3,
      armL: limb(-(1.52 - 1.02 * clap), 0.18 + 1.02 * clap, -(1.75 - 1.65 * clap), 0.26 + 1.25 * clap),
      armR: limb(1.52 - 1.02 * clap, 0.18 + 1.02 * clap, 1.75 - 1.65 * clap, 0.26 + 1.25 * clap),
      legL: limb(-0.4 - Math.max(0, -step) * 0.35, 0.48 * r.downbeat, -0.24, -0.58 * r.downbeat),
      legR: limb(0.4 + Math.max(0, step) * 0.35, 0.48 * r.downbeat, 0.24, -0.58 * r.downbeat),
    };
  },

  // 8. Slick Moonwalk Glide (smooth profile turn + fluid knee wave)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const popL = smooth(0.5 + s * 0.85);
    const popR = 1 - popL;
    const dir = Math.sin(Math.PI * r.beat * 0.25);
    return {
      ...neutralPose(),
      hop: 0.3 * r.upbeat * r.amp + r.kick * 0.22,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 1.45 * r.amp,
      lean: -dir * 0.18 * r.amp,
      torsoPitch: -0.12 * r.amp,
      shoulderYaw: s * 0.4 * r.amp,
      hipYaw: -s * 0.34 * r.amp,
      globalYaw: dir * 1.15,
      headTilt: dir * 0.2,
      headNod: r.downbeat * 0.22,
      armL: limb(-0.62, 0.52, -1.85, 0.9),
      armR: limb(1.25 + 0.3 * s, -0.3, 1.56 + 0.38 * s, 0.22),
      legL: limb(-0.1, 0.85 * popL - 0.42 * popR, -0.06, -1.0 * popL - 0.22 * popR),
      legR: limb(0.1, 0.85 * popR - 0.42 * popL, 0.06, -1.0 * popR - 0.22 * popL),
    };
  },

  // 9. Huge Double-Arm Windmill Orbit
  (r) => {
    const theta = r.beat * Math.PI;
    const half = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.42),
      hipX: half * 1.45 * r.amp,
      lean: Math.sin(theta) * 0.28 * r.amp,
      bodyRoll: Math.sin(theta) * 0.14,
      shoulderYaw: Math.cos(theta) * 0.72 * r.amp,
      hipYaw: -Math.cos(theta) * 0.48 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.62,
      headTilt: -Math.sin(theta) * 0.24,
      headNod: r.downbeat * 0.26,
      armL: limb(-1.55 + Math.sin(theta) * 1.55, Math.cos(theta) * 0.62, -1.55 + Math.sin(theta - 0.4) * 1.72, Math.cos(theta - 0.4) * 0.65),
      armR: limb(1.55 + Math.sin(theta + Math.PI) * 1.55, Math.cos(theta + Math.PI) * 0.62, 1.55 + Math.sin(theta + Math.PI - 0.4) * 1.72, Math.cos(theta + Math.PI - 0.4) * 0.65),
    };
  },

  // 10. Deep Bass-Drop Squat -> Starburst Explosion
  (r) => {
    const explode = r.upbeat;
    const squat = r.downbeat;
    return {
      ...neutralPose(),
      hop: (explode * 2.6 - squat * 2.55) * r.amp + r.kick * 0.9,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 0.95 * r.amp,
      lean: Math.sin(Math.PI * r.beat * 0.5) * 0.16 * r.amp,
      torsoPitch: squat * 0.38 * r.amp,
      shoulderYaw: Math.sin(Math.PI * r.beat * 0.5) * 0.52 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.48,
      headNod: squat * 0.34 - explode * 0.2,
      armL: limb(-(0.32 + explode * 2.45), 0.82 * squat, -(0.08 + explode * 2.82), 1.02 * squat),
      armR: limb(0.32 + explode * 2.45, 0.82 * squat, 0.08 + explode * 2.82, 1.02 * squat),
      legL: limb(-0.38 - squat * 0.28 - explode * 0.22, 1.12 * squat + 0.15 * explode, -0.24, -1.25 * squat - 0.22 * explode),
      legR: limb(0.38 + squat * 0.28 + explode * 0.22, 1.12 * squat + 0.15 * explode, 0.24, -1.25 * squat - 0.22 * explode),
    };
  },

  // 11. High-Energy Charleston Spin-Kicks
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.0);
    const kickL = Math.max(0, s);
    const kickR = Math.max(0, -s);
    const half = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.85 * r.amp + r.kick * 0.7,
      hipX: -s * 1.35 * r.amp,
      lean: s * 0.26 * r.amp,
      shoulderYaw: -s * 0.78 * r.amp,
      hipYaw: s * 0.74 * r.amp,
      globalYaw: half * 0.78,
      headTilt: s * 0.26,
      headNod: r.downbeat * 0.26,
      armL: armLeft(0.38 + 0.65 * kickR, 0.42 * s, 0.28 * kickR, 0.5 * kickL),
      armR: armRight(0.38 + 0.65 * kickL, -0.42 * s, 0.28 * kickL, 0.5 * kickR),
      legL: limb(-0.26 - 0.42 * kickL, 1.38 * kickL * r.amp, -0.38 * kickL, 0.78 * kickL * r.amp - 0.2 * (1 - kickL)),
      legR: limb(0.26 + 0.42 * kickR, 1.38 * kickR * r.amp, 0.38 * kickR, 0.78 * kickR * r.amp - 0.2 * (1 - kickR)),
    };
  },

  // 12. DJ Scratch Master (fluid turntable groove)
  (r) => {
    const scratch = Math.sin(Math.PI * r.beat * 1.5);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.38),
      hipX: sway * 1.05 * r.amp,
      lean: -0.2 + sway * 0.14,
      torsoPitch: 0.22 + r.downbeat * 0.15,
      shoulderYaw: 0.38 + scratch * 0.18,
      hipYaw: -0.3,
      globalYaw: -0.4 + sway * 0.28,
      headTilt: -0.26,
      headNod: r.downbeat * 0.34,
      armL: limb(-1.58, 0.3, -2.74, 0.44),
      armR: limb(0.62 + scratch * 0.3, 0.7 + scratch * 0.32, 0.92 - scratch * 0.42, 1.24 + scratch * 0.32),
    };
  },

  // 13. Boxing Beat Shuffle (smooth rhythmic alternating jabs)
  (r) => {
    const jab = Math.sin(Math.PI * r.beat);
    const jabL = Math.max(0, jab);
    const jabR = Math.max(0, -jab);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.45 * r.amp + r.kick * 0.45,
      hipX: sway * 1.3 * r.amp,
      lean: sway * 0.22,
      torsoPitch: 0.2,
      shoulderYaw: (jabL - jabR) * 0.85 * r.amp,
      hipYaw: -(jabL - jabR) * 0.5 * r.amp,
      globalYaw: 0.35 * Math.sin(Math.PI * r.beat * 0.25),
      headTilt: -sway * 0.2,
      headNod: r.downbeat * 0.24,
      armL: limb(-(0.9 + jabL * 0.96), 0.58 + jabL * 0.85, -(1.7 + jabL * 0.32), 1.0 + jabL * 0.58),
      armR: limb(0.9 + jabR * 0.96, 0.58 + jabR * 0.85, 1.7 + jabR * 0.32, 1.0 + jabR * 0.58),
      legL: limb(-0.3, 0.34 + 0.38 * Math.max(0, sway), -0.2, -0.45 - 0.32 * Math.max(0, sway)),
      legR: limb(0.3, 0.34 + 0.38 * Math.max(0, -sway), 0.2, -0.45 - 0.32 * Math.max(0, -sway)),
    };
  },

  // 14. Cossack High Side-Kicks
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.2);
    const kL = Math.max(0, s);
    const kR = Math.max(0, -s);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.75 * r.amp - r.downbeat * 1.2 * r.amp + r.kick * 0.65,
      hipX: -s * 1.2 * r.amp,
      lean: -s * 0.28 * r.amp,
      bodyRoll: -s * 0.14,
      shoulderYaw: s * 0.55 * r.amp,
      hipYaw: -s * 0.42 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.38,
      headTilt: s * 0.24,
      headNod: r.downbeat * 0.28,
      armL: limb(-(1.65 + 0.42 * r.upbeat), 0.18, -(1.95 + 0.45 * r.upbeat), 0.28),
      armR: limb(1.65 + 0.42 * r.upbeat, 0.18, 1.95 + 0.45 * r.upbeat, 0.28),
      legL: limb(-0.26 - 1.15 * kL * r.amp, 0.52 * kL + 0.65 * r.downbeat, -0.2 - 1.25 * kL * r.amp, 0.25 * kL - 0.78 * r.downbeat),
      legR: limb(0.26 + 1.15 * kR * r.amp, 0.52 * kR + 0.65 * r.downbeat, 0.2 + 1.25 * kR * r.amp, 0.25 * kR - 0.78 * r.downbeat),
    };
  },

  // 15. Heavy Techno Headbang & Double Fist Pump
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const punch = r.downbeat;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.46),
      hipX: sway * 1.1 * r.amp,
      lean: sway * 0.22,
      torsoPitch: 0.18 + punch * 0.36 * r.amp,
      shoulderYaw: sway * 0.58,
      hipYaw: -sway * 0.4,
      globalYaw: sway * 0.46,
      headTilt: sway * 0.22,
      headNod: punch * 0.58 * r.amp,
      armL: limb(-(0.98 + (1 - punch) * 1.65), 0.4 + punch * 0.5, -(1.68 + (1 - punch) * 1.28), 0.72),
      armR: limb(0.98 + (1 - punch) * 1.65, 0.4 + punch * 0.5, 1.68 + (1 - punch) * 1.28, 0.72),
    };
  },

  // 16. Smooth Floss Dance (fluid hip swings with opposite straight-arm arcs)
  (r) => {
    const fl = Math.sin(Math.PI * r.beat);
    const front = Math.sin(Math.PI * r.beat * 0.5) * 0.36;
    return {
      ...neutralPose(),
      hop: r.upbeat * 0.65 * r.amp + r.kick * 0.25,
      hipX: fl * 2.15 * r.amp,
      lean: -fl * 0.22 * r.amp,
      shoulderYaw: -fl * 0.4,
      hipYaw: fl * 0.52,
      headTilt: fl * 0.16,
      headNod: r.downbeat * 0.18,
      armL: limb(-0.18 - fl * 1.28, front, -0.18 - fl * 1.4, front * 1.15),
      armR: limb(0.18 - fl * 1.28, -front, 0.18 - fl * 1.4, -front * 1.15),
      legL: limb(-0.32 - fl * 0.16, 0.22 * r.downbeat, -0.2, -0.28 * r.downbeat),
      legR: limb(0.32 - fl * 0.16, 0.22 * r.downbeat, 0.2, -0.28 * r.downbeat),
    };
  },

  // 17. Smooth Alternating Dab Drop (fluidly flows left -> center -> right)
  (r) => {
    const swing = Math.sin(Math.PI * r.beat * 0.5);
    const dabR = Math.max(0, swing);
    const dabL = Math.max(0, -swing);
    const dab = Math.abs(swing);
    const baseL = limb(-0.42, 0.14, -0.62, 0.32);
    const baseR = limb(0.42, 0.14, 0.62, 0.32);
    const armL = lerpLimb(
      lerpLimb(baseL, limb(-2.28, 0.1, -2.38, 0.15), dabR),
      limb(-1.15, 0.7, -2.52, 0.82),
      dabL
    );
    const armR = lerpLimb(
      lerpLimb(baseR, limb(1.15, 0.7, 2.52, 0.82), dabR),
      limb(2.28, 0.1, 2.38, 0.15),
      dabL
    );
    return {
      ...neutralPose(),
      hop: (1 - dab) * 1.15 * r.amp - dab * 1.45 * r.amp + r.kick * 0.3,
      hipX: -swing * 1.55 * r.amp,
      lean: swing * 0.32 * r.amp,
      bodyRoll: swing * 0.15,
      torsoPitch: dab * 0.24,
      shoulderYaw: swing * 0.52,
      hipYaw: -swing * 0.42,
      headTilt: swing * 0.38,
      headNod: dab * 0.4,
      armL,
      armR,
      legL: limb(-0.36 - dab * 0.2, 0.82 * dab, -0.24, -0.92 * dab),
      legR: limb(0.36 + dab * 0.2, 0.82 * dab, 0.24, -0.92 * dab),
    };
  },

  // 18. Breakdance Toprock Cross-Step & Throw-Out
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.2);
    const open = r.upbeat;
    const cross = r.downbeat;
    return {
      ...neutralPose(),
      hop: open * 1.65 * r.amp - cross * 0.9 * r.amp + r.kick * 0.55,
      hipX: s * 1.75 * r.amp,
      lean: -s * 0.24 * r.amp,
      torsoPitch: -open * 0.24 + cross * 0.18,
      shoulderYaw: s * 0.72,
      hipYaw: -s * 0.78,
      globalYaw: s * 0.58,
      headTilt: -s * 0.22,
      headNod: cross * 0.3,
      // Arms snap across chest on cross-step then fling wide open!
      armL: limb(-(0.45 + open * 1.55), 0.65 * cross, -(0.1 + open * 1.95), 0.85 * cross),
      armR: limb(0.45 + open * 1.55, 0.65 * cross, 0.1 + open * 1.95, 0.85 * cross),
      legL: limb(-0.18 + s * 0.55, 0.72 * Math.max(0, s) + 0.25 * cross, -0.12 + s * 0.48, -0.58 * cross),
      legR: limb(0.18 + s * 0.55, 0.72 * Math.max(0, -s) + 0.25 * cross, 0.12 + s * 0.48, -0.58 * cross),
    };
  },

  // 19. Airborne Star-Split Jump (huge leap with legs & arms spread in an X!)
  (r) => {
    const air = Math.pow(r.upbeat, 0.85);
    const crouch = r.downbeat;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: air * 3.2 * r.amp - crouch * 1.75 * r.amp + r.kick * 0.8,
      hipX: sway * 0.85 * r.amp,
      lean: sway * 0.16,
      torsoPitch: crouch * 0.28,
      shoulderYaw: sway * 0.36,
      globalYaw: sway * 0.36,
      headNod: crouch * 0.28 - air * 0.18,
      armL: limb(-(0.45 + air * 2.2), 0.5 * crouch, -(0.25 + air * 2.5), 0.65 * crouch),
      armR: limb(0.45 + air * 2.2, 0.5 * crouch, 0.25 + air * 2.5, 0.65 * crouch),
      legL: limb(-0.28 - air * 0.85, 0.92 * crouch, -0.2 - air * 0.92, -1.08 * crouch),
      legR: limb(0.28 + air * 0.85, 0.92 * crouch, 0.2 + air * 0.92, -1.08 * crouch),
    };
  },

  // 20. Deep Russian Squat-Kick (kazachok rhythm)
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.4);
    const kL = Math.max(0, s);
    const kR = Math.max(0, -s);
    return {
      ...neutralPose(),
      hop: -1.65 * r.amp + r.upbeat * 1.15 * r.amp,
      hipX: -s * 0.8 * r.amp,
      lean: -s * 0.14,
      torsoPitch: -0.14,
      shoulderYaw: -s * 0.45,
      hipYaw: s * 0.38,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.36,
      headNod: r.downbeat * 0.26,
      // Arms folded proudly across chest then popping open on every 2nd beat
      armL: limb(-(0.65 + r.backbeat * 1.35), 0.62 * (1 - r.backbeat), -(1.45 + r.backbeat * 0.85), 0.85 * (1 - r.backbeat)),
      armR: limb(0.65 + r.backbeat * 1.35, 0.62 * (1 - r.backbeat), 1.45 + r.backbeat * 0.85, 0.85 * (1 - r.backbeat)),
      legL: limb(-0.34 - 0.25 * kL, 1.35 * kL + 1.05 * (1 - kL), -0.26 - 0.22 * kL, 1.15 * kL - 1.22 * (1 - kL)),
      legR: limb(0.34 + 0.25 * kR, 1.35 * kR + 1.05 * (1 - kR), 0.26 + 0.22 * kR, 1.15 * kR - 1.22 * (1 - kR)),
    };
  },

  // 21. Matrix Slow-Mo Back Arch & Recovery Whip
  (r) => {
    const arch = Math.pow(0.5 - 0.5 * Math.cos(r.u * Math.PI * 2), 1.3);
    const wave = Math.sin(Math.PI * r.beat * 2);
    return {
      ...neutralPose(),
      hop: -arch * 1.55 * r.amp + (1 - arch) * r.upbeat * 1.15,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 0.85,
      torsoPitch: -arch * 0.68 * r.amp,
      shoulderYaw: wave * 0.36,
      globalYaw: 0.72 + Math.sin(Math.PI * r.beat * 0.5) * 0.35,
      headNod: -arch * 0.35,
      armL: limb(-(1.35 + arch * 0.85), -arch * 0.4 + wave * 0.3, -(1.65 + arch * 0.8), 0.25),
      armR: limb(1.35 + arch * 0.85, -arch * 0.4 - wave * 0.3, 1.65 + arch * 0.8, 0.25),
      legL: limb(-0.36, 0.95 * arch + 0.15, -0.26, -1.12 * arch - 0.15),
      legR: limb(0.36, 0.95 * arch + 0.15, 0.26, -1.12 * arch - 0.15),
    };
  },

  // 22. Double 720° Whirlwind Spin + B-Boy Freeze Tilt
  (r) => {
    const sp = spinWindow(r.u, 0.04, 0.62, 2);
    const spinning = sp.bump;
    const freeze = smooth((r.u - 0.62) / 0.12) * (1 - smooth((r.u - 0.92) / 0.08));
    return {
      ...neutralPose(),
      hop: spinning * 2.25 * r.amp + freeze * 0.9,
      bodyRoll: freeze * 0.44,
      lean: freeze * 0.22,
      globalYaw: sp.yaw,
      shoulderYaw: -spinning * 0.35 + freeze * 0.45,
      headTilt: -freeze * 0.3,
      // Arms tight during double-spin, then explode into diagonal b-boy freeze!
      armL: lerpLimb(limb(-0.95, 0.55, -1.95, 0.75), limb(-2.55, 0.1, -2.75, 0.15), freeze),
      armR: lerpLimb(limb(0.95, 0.55, 1.95, 0.75), limb(1.25, 0.35, 0.55, 0.65), freeze),
      legL: lerpLimb(limb(-0.1, 0.15, -0.06, -0.2), limb(-0.35, 0.2, -0.25, -0.25), freeze),
      legR: lerpLimb(limb(0.14, 0.25, 0.22, -0.95), limb(0.88, 0.65, 0.42, -1.15), freeze),
    };
  },

  // 23. Wide Shuffle Cross-Slide & Sky Punch
  (r) => {
    const slide = snapSin(Math.PI * r.beat * 0.5, 2.3);
    const punch = r.backbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.45 * r.amp + r.kick * 0.6,
      hipX: slide * 2.45 * r.amp,
      lean: -slide * 0.28 * r.amp,
      bodyRoll: -slide * 0.14,
      shoulderYaw: slide * 0.65,
      hipYaw: -slide * 0.58,
      globalYaw: slide * 0.55,
      headTilt: -slide * 0.24,
      headNod: r.downbeat * 0.28,
      armL: armLeft(0.35 + 0.65 * Math.max(0, -slide) + 0.25 * punch, 0.35 * slide, 0.2),
      armR: armRight(0.35 + 0.65 * Math.max(0, slide) + 0.25 * punch, -0.35 * slide, 0.2),
      legL: limb(-0.32 - Math.max(0, -slide) * 0.55, 0.55 * r.downbeat, -0.22 - Math.max(0, -slide) * 0.45, -0.58 * r.downbeat),
      legR: limb(0.32 + Math.max(0, slide) * 0.55, 0.55 * r.downbeat, 0.22 + Math.max(0, slide) * 0.45, -0.58 * r.downbeat),
    };
  },
];

// ─────────────── 24 Expressive Female Moves (Fluid / Vogue / Salsa / Ballet / Club / Viral) ───────────────

const FEMALE_MOVES: readonly MoveFn[] = [
  // 0. Deep Hip Figure-8 Sway + High Overhead Arc
  (r) => {
    const half = snapSin(Math.PI * r.beat * 0.5, 1.8);
    const k = 0.5 + 0.5 * half;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.26),
      hipX: half * 2.15 * r.amp,
      lean: -half * 0.28 * r.amp,
      bodyRoll: -half * 0.1,
      shoulderYaw: -half * 0.65 * r.amp,
      hipYaw: half * 0.82 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.55,
      headTilt: -half * 0.3,
      headNod: r.downbeat * 0.22,
      hairSwing: half * 1.45,
      skirtFlare: 0.55 + Math.abs(half) * 0.7,
      armL: armLeft(k, 0.62 * Math.sin(Math.PI * r.beat * 0.5 - 0.8), 0.18 * k),
      armR: armRight(1 - k, 0.62 * Math.sin(Math.PI * r.beat * 0.5 + 2.3), 0.18 * (1 - k)),
    };
  },

  // 1. High-Flying 360° Ballet Pirouette (flying ponytail & flared skirt!)
  (r) => {
    const sp = spinWindow(r.u, 0.05, 0.66);
    const lift = sp.bump;
    const legs = legsTogetherBounce(r);
    return {
      ...neutralPose(),
      ...legs,
      hop: legs.hop + lift * 2.0 * r.amp,
      globalYaw: sp.yaw,
      lean: 0,
      hairSwing: 0.65 + lift * 2.35,
      skirtFlare: 0.55 + lift * 1.65,
      armL: armLeft(0.98, 0.18, -0.18),
      armR: armRight(0.98, -0.18, -0.18),
      legR: limb(0.18 + 0.34 * lift, -0.16 * lift, 0.38 * lift, -1.28 * lift),
    };
  },

  // 2. Fluid Salsa Shimmy & Hip Whip
  (r) => {
    const shimmy = Math.sin(Math.PI * r.beat * 1.5);
    const hip = Math.sin(Math.PI * r.beat);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.05 * r.amp + r.kick * 0.35,
      hipX: hip * 1.9 * r.amp,
      lean: -hip * 0.2 * r.amp,
      shoulderYaw: shimmy * 0.48 * r.amp,
      hipYaw: hip * 0.82 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.5,
      headTilt: -hip * 0.22,
      headNod: r.downbeat * 0.18,
      hairSwing: hip * 1.4 + shimmy * 0.32,
      skirtFlare: 0.7 + Math.abs(hip) * 0.8,
      armL: limb(-1.22 - 0.26 * shimmy, 0.34, -2.05 - 0.3 * shimmy, 0.56),
      armR: limb(1.22 - 0.26 * shimmy, 0.34, 2.05 - 0.3 * shimmy, 0.56),
      legL: limb(-0.2, 0.68 * Math.max(0, hip), -0.12, -0.74 * Math.max(0, hip)),
      legR: limb(0.2, 0.68 * Math.max(0, -hip), 0.12, -0.74 * Math.max(0, -hip)),
    };
  },

  // 3. Smooth Vogue Runway Frames (graceful blending between iconic head frames)
  (r) => {
    const st = stepHold(r.beat, 2.6);
    const q = Math.sin(st * Math.PI * 0.5);
    const q2 = Math.cos(st * Math.PI * 0.5);
    const mix = smooth(0.5 + q * 0.85);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.24),
      hipX: q * 1.8 * r.amp,
      lean: -q * 0.22,
      bodyRoll: -q * 0.09,
      shoulderYaw: q2 * 0.62,
      hipYaw: -q * 0.72,
      globalYaw: q * 0.44,
      headTilt: -q2 * 0.3,
      hairSwing: q * 1.15,
      skirtFlare: 0.65 + Math.abs(q) * 0.6,
      armL: lerpLimb(limb(-1.18, 0.32, -2.62, 0.44), limb(-2.42, 0.28, -1.1, 0.38), mix),
      armR: lerpLimb(limb(2.42, 0.28, 1.1, 0.38), limb(1.18, 0.32, 2.62, 0.44), mix),
    };
  },

  // 4. Club Sky-High Hands-Up Bounce
  (r) => {
    const sway = snapSin(Math.PI * r.beat * 0.5, 1.9);
    const pump = 0.7 + 0.3 * r.upbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 2.6 * r.amp + r.kick * 1.05 - r.downbeat * 0.7,
      hipX: sway * 1.75 * r.amp,
      lean: -sway * 0.24 * r.amp,
      shoulderYaw: -sway * 0.52,
      hipYaw: sway * 0.68,
      globalYaw: sway * 0.45,
      headTilt: sway * 0.26,
      headNod: r.downbeat * 0.28,
      hairSwing: sway * 1.55 + r.upbeat * 0.7,
      skirtFlare: 0.65 + r.upbeat * 0.85,
      armL: armLeft(0.84 + 0.18 * pump, 0.35 * Math.sin(Math.PI * r.beat), 0.18),
      armR: armRight(0.84 + 0.18 * pump, -0.35 * Math.sin(Math.PI * r.beat), 0.18),
      legL: limb(-0.24, 0.42 * r.downbeat, -0.14, -0.75 * r.upbeat),
      legR: limb(0.24, 0.42 * r.downbeat, 0.14, -0.75 * r.upbeat),
    };
  },

  // 5. Sweeping Ribbon Wave & Quarter Turns
  (r) => {
    const w = Math.PI * r.beat;
    const m = Math.sin(w * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.3),
      hipX: -m * 1.95 * r.amp,
      lean: m * 0.24 * r.amp,
      shoulderYaw: m * 0.65 * r.amp,
      hipYaw: -m * 0.78 * r.amp,
      globalYaw: Math.PI * 0.56 * (0.5 - 0.5 * Math.cos(w * 0.5)),
      headTilt: -m * 0.28,
      hairSwing: m * 1.65,
      skirtFlare: 0.65 + Math.abs(m) * 0.85,
      armL: limb(-(1.54 + 0.78 * Math.sin(w)), 0.28 * Math.cos(w), -(1.54 + 1.1 * Math.sin(w - 0.8)), 0.36),
      armR: limb(1.54 + 0.78 * Math.sin(w - 2.1), 0.28 * Math.cos(w - 2.1), 1.54 + 1.1 * Math.sin(w - 2.9), 0.36),
    };
  },

  // 6. Disco Diva Diagonal Point
  (r) => {
    const m = snapSin(Math.PI * r.beat * 0.5, 2.3);
    const rightUp = smooth(0.5 + m * 1.25);
    const leftUp = 1 - rightUp;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.34),
      hipX: m * 2.05 * r.amp,
      lean: -m * 0.24 * r.amp,
      bodyRoll: -m * 0.1,
      shoulderYaw: m * 0.6 * r.amp,
      hipYaw: -m * 0.76 * r.amp,
      globalYaw: m * 0.54,
      headTilt: m * 0.28,
      headNod: r.downbeat * 0.24,
      hairSwing: m * 1.35,
      skirtFlare: 0.65 + Math.abs(m) * 0.7,
      armL: lerpLimb(limb(-1.12, 0.2, -0.22, 0.38), armLeft(0.98, 0.28 * r.downbeat, 0.26), leftUp),
      armR: lerpLimb(limb(1.12, 0.2, 0.22, 0.38), armRight(0.98, 0.28 * r.downbeat, 0.26), rightUp),
    };
  },

  // 7. Shuffle Queen (bouncy profile footwork)
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.0);
    const c = snapCos(Math.PI * r.beat, 2.0);
    const stride = r.amp * 1.02;
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.8 * r.amp + r.kick * 0.65,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 1.25 * r.amp,
      lean: s * 0.16,
      shoulderYaw: -s * 0.68,
      hipYaw: s * 0.64,
      globalYaw: -0.78 * Math.sin(Math.PI * r.beat * 0.25) - 0.45,
      headTilt: s * 0.22,
      headNod: r.downbeat * 0.24,
      hairSwing: -s * 1.65,
      skirtFlare: 0.8 + r.upbeat * 0.8,
      armL: armLeft(0.48 + 0.42 * Math.max(0, -s), 0.42 * c, 0.24),
      armR: armRight(0.48 + 0.42 * Math.max(0, s), -0.42 * c, 0.24),
      legL: limb(-0.18, s * 0.98 * stride, -0.1, s * 0.85 * stride - Math.max(0, c) * 1.08),
      legR: limb(0.18, -s * 0.98 * stride, 0.1, -s * 0.85 * stride - Math.max(0, -c) * 1.08),
    };
  },

  // 8. Sassy Overhead Double Clap (beats 2 & 4)
  (r) => {
    const clap = r.backbeat;
    const step = snapSin(Math.PI * r.beat * 0.5, 2.2);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.4 * r.amp + r.kick * 0.6,
      hipX: step * 2.15 * r.amp,
      lean: -step * 0.22 * r.amp,
      shoulderYaw: step * 0.48,
      hipYaw: -step * 0.68,
      globalYaw: step * 0.42,
      headTilt: -step * 0.26,
      hairSwing: step * 1.4,
      skirtFlare: 0.7 + Math.abs(step) * 0.65,
      armL: limb(-(1.68 + 1.18 * clap), 0.15, -(1.88 + 1.28 * clap), 0.22),
      armR: limb(1.68 + 1.18 * clap, 0.15, 1.88 + 1.28 * clap, 0.22),
      legL: limb(-0.32 - Math.max(0, -step) * 0.3, 0.44 * r.downbeat, -0.2, -0.56 * r.downbeat),
      legR: limb(0.32 + Math.max(0, step) * 0.3, 0.44 * r.downbeat, 0.2, -0.56 * r.downbeat),
    };
  },

  // 9. Deep Sensual Body Roll
  (r) => {
    const wave = Math.sin(Math.PI * r.beat);
    const wave2 = Math.cos(Math.PI * r.beat);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.32),
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 1.55 * r.amp,
      lean: Math.sin(Math.PI * r.beat * 0.5) * 0.18,
      torsoPitch: wave * 0.42 * r.amp,
      shoulderYaw: wave2 * 0.54,
      hipYaw: -wave2 * 0.68,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.65,
      headTilt: wave2 * 0.24,
      headNod: -wave * 0.36,
      hairSwing: wave2 * 1.4,
      skirtFlare: 0.65 + Math.abs(wave) * 0.6,
      armL: armLeft(0.54 + 0.42 * wave2, 0.48 * wave, 0.15),
      armR: armRight(0.54 + 0.42 * wave2, -0.48 * wave, 0.15),
    };
  },

  // 10. High Can-Can / Showgirl Front Kicks
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.2);
    const kL = Math.max(0, s);
    const kR = Math.max(0, -s);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.85 * r.amp + r.kick * 0.65,
      hipX: -s * 1.25 * r.amp,
      lean: -s * 0.22,
      torsoPitch: -0.18 * (kL + kR),
      shoulderYaw: -s * 0.6,
      hipYaw: s * 0.65,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.55,
      headTilt: s * 0.26,
      hairSwing: -s * 1.75,
      skirtFlare: 0.95 + (kL + kR) * 1.05,
      armL: limb(-(1.56 + 0.55 * kR), 0.18, -(1.95 + 0.52 * kR), 0.24),
      armR: limb(1.56 + 0.55 * kL, 0.18, 1.95 + 0.52 * kL, 0.24),
      legL: limb(-0.2 - 0.26 * kL, 1.48 * kL * r.amp, -0.16 - 0.22 * kL, 1.24 * kL * r.amp - 0.16 * (1 - kL)),
      legR: limb(0.2 + 0.26 * kR, 1.48 * kR * r.amp, 0.16 + 0.22 * kR, 1.24 * kR * r.amp - 0.16 * (1 - kR)),
    };
  },

  // 11. Dramatic Half-Turn Hair Flip & Drop
  (r) => {
    const half = snapSin(Math.PI * r.beat * 0.5, 2.0);
    const flip = Math.cos(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.65 * r.amp - r.downbeat * 1.15 * r.amp,
      hipX: half * 1.85 * r.amp,
      lean: -half * 0.26,
      shoulderYaw: -half * 0.62,
      hipYaw: half * 0.8,
      globalYaw: half * 1.5,
      headTilt: flip * 0.36,
      headNod: r.downbeat * 0.3,
      hairSwing: flip * 2.25,
      skirtFlare: 0.85 + Math.abs(flip) * 1.1,
      armL: armLeft(0.68 + 0.32 * half, 0.55 * flip, 0.26),
      armR: armRight(0.68 - 0.32 * half, -0.55 * flip, 0.26),
      legL: limb(-0.3, 0.52 * r.downbeat, -0.18, -0.72 * r.downbeat),
      legR: limb(0.3, 0.52 * r.downbeat, 0.18, -0.72 * r.downbeat),
    };
  },

  // 12. Headphone Club Queen Groove
  (r) => {
    const sway = snapSin(Math.PI * r.beat * 0.5, 1.9);
    const wave = Math.sin(Math.PI * r.beat);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.28),
      hipX: sway * 1.9 * r.amp,
      lean: -sway * 0.24,
      shoulderYaw: -sway * 0.56,
      hipYaw: sway * 0.78,
      globalYaw: sway * 0.44,
      headTilt: 0.3,
      headNod: r.downbeat * 0.34,
      hairSwing: sway * 1.5,
      skirtFlare: 0.65 + Math.abs(sway) * 0.65,
      armR: limb(1.56, 0.28, 2.75, 0.42),
      armL: armLeft(0.86 + 0.16 * wave, 0.52 * Math.cos(Math.PI * r.beat), 0.24),
    };
  },

  // 13. Heart Pulse Burst (pull in tight on kick, explode open on upbeat!)
  (r) => {
    const open = r.upbeat;
    const hold = r.downbeat;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: open * 2.15 * r.amp - hold * 1.0 * r.amp + r.kick * 0.75,
      hipX: sway * 1.35 * r.amp,
      lean: sway * 0.18,
      shoulderYaw: sway * 0.46,
      hipYaw: -sway * 0.62,
      globalYaw: sway * 0.4,
      headTilt: -sway * 0.24,
      headNod: hold * 0.26,
      hairSwing: sway * 1.2 + open * 0.85,
      skirtFlare: 0.65 + open * 1.05,
      armL: limb(-(0.5 + open * 1.9), 0.76 * hold, -(1.65 + open * 1.1), 1.02 * hold),
      armR: limb(0.5 + open * 1.9, 0.76 * hold, 1.65 + open * 1.1, 1.02 * hold),
      legL: limb(-0.24 - open * 0.26, 0.52 * hold, -0.14, -0.68 * hold),
      legR: limb(0.24 + open * 0.26, 0.52 * hold, 0.14, -0.68 * hold),
    };
  },

  // 14. Smooth Retro Twist
  (r) => {
    const tw = Math.sin(Math.PI * r.beat);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.05 * r.amp - r.downbeat * 0.8 * r.amp,
      hipX: tw * 1.35 * r.amp,
      lean: -tw * 0.18,
      shoulderYaw: -tw * 0.78 * r.amp,
      hipYaw: tw * 0.95 * r.amp,
      globalYaw: sway * 0.45,
      headTilt: -tw * 0.2,
      headNod: r.downbeat * 0.2,
      hairSwing: -tw * 1.65,
      skirtFlare: 0.85 + Math.abs(tw) * 0.8,
      armL: limb(-1.22 - tw * 0.3, 0.36, -1.85 - tw * 0.4, 0.68),
      armR: limb(1.22 - tw * 0.3, 0.36, 1.85 - tw * 0.4, 0.68),
      legL: limb(-0.22 + tw * 0.22, 0.48 * r.downbeat + 0.2, -0.14 - tw * 0.16, -0.62 * r.downbeat - 0.16),
      legR: limb(0.22 + tw * 0.22, 0.48 * r.downbeat + 0.2, 0.14 - tw * 0.16, -0.62 * r.downbeat - 0.16),
    };
  },

  // 15. Star-Jump Finale
  (r) => {
    const jump = Math.pow(r.upbeat, 0.85);
    const land = r.downbeat;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: jump * 3.05 * r.amp - land * 1.45 * r.amp + r.kick * 0.9,
      hipX: sway * 1.0 * r.amp,
      lean: sway * 0.18,
      shoulderYaw: sway * 0.4,
      hipYaw: -sway * 0.4,
      globalYaw: sway * 0.42,
      headTilt: -sway * 0.22,
      hairSwing: sway * 1.1 + jump * 1.6,
      skirtFlare: 0.75 + jump * 1.35,
      armL: limb(-(0.5 + jump * 2.25), 0.28 * land, -(0.4 + jump * 2.55), 0.38 * land),
      armR: limb(0.5 + jump * 2.25, 0.28 * land, 0.4 + jump * 2.55, 0.38 * land),
      legL: limb(-0.24 - jump * 0.78, 0.68 * land, -0.16 - jump * 0.85, -0.88 * land),
      legR: limb(0.24 + jump * 0.78, 0.68 * land, 0.16 + jump * 0.85, -0.88 * land),
    };
  },

  // 16. Flying Ballet Arabesque (smoothly flows into graceful balance and back)
  (r) => {
    const hold = Math.sin(r.u * Math.PI);
    const side = Math.sin(Math.PI * r.beat * 0.25);
    const lift = smooth(hold * 1.25);
    return {
      ...neutralPose(),
      hop: lift * 1.3 * r.amp + r.upbeat * 0.45,
      hipX: side * lift * 1.05,
      lean: side * lift * 0.28,
      bodyRoll: side * lift * 0.16,
      torsoPitch: lift * 0.36,
      globalYaw: side * 0.82 * lift,
      headTilt: -side * 0.22 * lift,
      hairSwing: -side * 1.4 * lift,
      skirtFlare: 0.7 + lift * 1.1,
      armL: limb(-(1.35 + 1.2 * lift), 0.62 * lift, -(1.55 + 1.3 * lift), 0.72 * lift),
      armR: limb(1.45 + 0.52 * lift, -0.62 * lift, 1.75 + 0.52 * lift, -0.72 * lift),
      legL: limb(-0.14, 0.08, -0.08, -0.12),
      legR: limb(0.25 + 0.72 * lift, -1.14 * lift, 0.32 + 0.82 * lift, -1.2 * lift),
    };
  },

  // 17. Club Bass-Drop Bounce Squat (smooth 3/4 groove squat with rhythmic hip bounce)
  (r) => {
    const pulse = r.downbeat;
    const side = Math.sin(Math.PI * r.beat * 0.25);
    return {
      ...neutralPose(),
      hop: -1.7 * r.amp + r.upbeat * 1.0 * r.amp + r.kick * 0.35,
      hipX: side * 0.9 * r.amp,
      lean: -side * 0.12,
      torsoPitch: 0.38 + pulse * 0.16,
      shoulderYaw: -side * 0.42,
      hipYaw: side * 0.62 + Math.sin(Math.PI * r.beat) * 0.32,
      globalYaw: side * 0.82,
      headTilt: side * 0.2,
      headNod: pulse * 0.24,
      hairSwing: Math.sin(Math.PI * r.beat) * 1.35,
      skirtFlare: 0.8 + pulse * 0.75,
      armL: limb(-(0.55 + r.backbeat * 1.4), 0.55, -(0.85 + r.backbeat * 1.3), 0.45),
      armR: limb(0.55 + r.backbeat * 1.4, 0.55, 0.85 + r.backbeat * 1.3, 0.45),
      legL: limb(-0.4, 1.0 + pulse * 0.18, -0.26, -1.12 - pulse * 0.16),
      legR: limb(0.4, 1.0 + pulse * 0.18, 0.26, -1.12 - pulse * 0.16),
    };
  },

  // 18. Floss Queen (fluid hip swings with flowing skirt & ponytail)
  (r) => {
    const fl = Math.sin(Math.PI * r.beat);
    const front = Math.sin(Math.PI * r.beat * 0.5) * 0.36;
    return {
      ...neutralPose(),
      hop: r.upbeat * 0.75 * r.amp + r.kick * 0.25,
      hipX: fl * 2.2 * r.amp,
      lean: -fl * 0.24 * r.amp,
      shoulderYaw: -fl * 0.42,
      hipYaw: fl * 0.68,
      headTilt: fl * 0.2,
      hairSwing: -fl * 1.85,
      skirtFlare: 0.8 + Math.abs(fl) * 0.9,
      armL: limb(-0.2 - fl * 1.3, front, -0.2 - fl * 1.42, front * 1.15),
      armR: limb(0.2 - fl * 1.3, -front, 0.2 - fl * 1.42, -front * 1.15),
      legL: limb(-0.3 - fl * 0.16, 0.22 * r.downbeat, -0.18, -0.3 * r.downbeat),
      legR: limb(0.3 - fl * 0.16, 0.22 * r.downbeat, 0.18, -0.3 * r.downbeat),
    };
  },

  // 19. Cheerleader High-V Jump Split
  (r) => {
    const air = Math.pow(r.upbeat, 0.8);
    const prep = r.downbeat;
    return {
      ...neutralPose(),
      hop: air * 3.15 * r.amp - prep * 1.45 * r.amp + r.kick * 0.75,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 0.9,
      lean: Math.sin(Math.PI * r.beat * 0.5) * 0.16,
      hairSwing: air * 1.85,
      skirtFlare: 0.85 + air * 1.45,
      // Sharp High-V cheer arms!
      armL: limb(-(0.4 + air * 2.32), 0.15, -(0.4 + air * 2.45), 0.15),
      armR: limb(0.4 + air * 2.32, 0.15, 0.4 + air * 2.45, 0.15),
      legL: limb(-0.22 - air * 0.95, 0.55 * prep + 0.45 * air, -0.16 - air * 0.88, -0.75 * prep - 0.35 * air),
      legR: limb(0.22 + air * 0.95, 0.55 * prep + 0.45 * air, 0.16 + air * 0.88, -0.75 * prep - 0.35 * air),
    };
  },

  // 20. Latin Spin + Dramatic Back Dip
  (r) => {
    const sp = spinWindow(r.u, 0.04, 0.55);
    const dip = smooth((r.u - 0.55) / 0.18) * (1 - smooth((r.u - 0.9) / 0.1));
    return {
      ...neutralPose(),
      hop: sp.bump * 1.45 * r.amp - dip * 1.35 * r.amp,
      globalYaw: sp.yaw + dip * 0.75,
      torsoPitch: -dip * 0.58 * r.amp,
      bodyRoll: dip * 0.28,
      headTilt: dip * 0.35,
      hairSwing: sp.bump * 2.2 + dip * 1.6,
      skirtFlare: 0.75 + sp.bump * 1.4 + dip * 0.95,
      armL: lerpLimb(armLeft(0.88, 0.2), limb(-2.45, -0.25, -2.75, -0.25), dip),
      armR: lerpLimb(armRight(0.75, -0.2), limb(1.45, 0.25, 2.25, 0.35), dip),
      legL: limb(-0.25 - dip * 0.25, 0.72 * dip, -0.18, -0.82 * dip),
      legR: limb(0.25 + dip * 0.35, 0.2 * dip, 0.2 + dip * 0.28, -0.22 * dip),
    };
  },

  // 21. Catwalk Hip-Snap & Sass Wave
  (r) => {
    const s = snapSin(Math.PI * r.beat, 2.4);
    const snap = r.backbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.1 * r.amp,
      hipX: s * 2.25 * r.amp,
      lean: -s * 0.26 * r.amp,
      bodyRoll: -s * 0.12,
      shoulderYaw: -s * 0.55,
      hipYaw: s * 0.88,
      globalYaw: s * 0.42,
      headTilt: -s * 0.3,
      hairSwing: -s * 1.75,
      skirtFlare: 0.7 + Math.abs(s) * 0.85,
      // Left hand planted fiercely on hip, right arm snaps overhead on 2 & 4
      armL: limb(-1.14, 0.18, -0.2, 0.38),
      armR: armRight(0.45 + 0.55 * snap, 0.45 * s, 0.28 * snap),
      legL: limb(-0.14 + Math.max(0, s) * 0.28, 0.65 * Math.max(0, s), -0.08, -0.7 * Math.max(0, s)),
      legR: limb(0.14 - Math.max(0, -s) * 0.28, 0.65 * Math.max(0, -s), 0.08, -0.7 * Math.max(0, -s)),
    };
  },

  // 22. Fluid Hair-Whip & Double-Arm Windmill
  (r) => {
    const theta = r.beat * Math.PI * 0.75;
    const whip = Math.sin(theta);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.34),
      hipX: Math.sin(theta) * 1.65 * r.amp,
      lean: Math.sin(theta) * 0.26 * r.amp,
      shoulderYaw: Math.cos(theta) * 0.65,
      hipYaw: -Math.cos(theta) * 0.64,
      globalYaw: Math.sin(theta * 0.5) * 0.56,
      headTilt: whip * 0.36,
      headNod: Math.cos(theta) * 0.26,
      hairSwing: whip * 2.15,
      skirtFlare: 0.75 + Math.abs(Math.sin(theta)) * 0.85,
      armL: limb(-1.55 + Math.sin(theta) * 1.45, Math.cos(theta) * 0.52, -1.55 + Math.sin(theta - 0.4) * 1.6, Math.cos(theta - 0.4) * 0.55),
      armR: limb(1.55 + Math.sin(theta + Math.PI) * 1.45, Math.cos(theta + Math.PI) * 0.52, 1.55 + Math.sin(theta + Math.PI - 0.4) * 1.6, Math.cos(theta + Math.PI - 0.4) * 0.55),
    };
  },

  // 23. Disco Roller + Smooth One-Leg Sky Pop
  (r) => {
    const roll = Math.sin(Math.PI * r.beat * 1.5);
    const pop = r.backbeat;
    const side = Math.sin(Math.PI * r.beat * 0.5);
    const liftL = Math.max(0, -side) * pop;
    const liftR = Math.max(0, side) * pop;
    return {
      ...neutralPose(),
      hop: pop * 1.7 * r.amp + r.upbeat * 0.65,
      hipX: side * (0.85 + pop * 1.0) * r.amp,
      lean: -side * pop * 0.22,
      shoulderYaw: side * 0.42,
      hipYaw: -side * 0.54,
      globalYaw: side * 0.4,
      headTilt: -side * pop * 0.24,
      hairSwing: side * (0.85 + pop * 1.1),
      skirtFlare: 0.65 + pop * 0.9,
      armL: lerpLimb(limb(-0.95 + roll * 0.28, 0.7, -1.75 - roll * 0.32, 1.0), armLeft(0.95, 0.24, 0.22), pop),
      armR: lerpLimb(limb(0.95 - roll * 0.28, 0.7, 1.75 + roll * 0.32, 1.0), armRight(0.95, -0.24, 0.22), pop),
      legL: limb(-0.22, lerp(0.24 * r.downbeat, 0.92, liftL), -0.14, lerp(-0.28 * r.downbeat, -1.0, liftL)),
      legR: limb(0.22, lerp(0.24 * r.downbeat, 0.92, liftR), 0.14, lerp(-0.28 * r.downbeat, -1.0, liftR)),
    };
  },
];

// ─────────────── 16 Smooth Follow-Along Funk Moves (Saturn Dancer) ───────────────

const FUNK_MOVES: readonly MoveFn[] = [
  // 0. Classic Step-Touch & Chest Clap (super easy & fun to copy!)
  (r) => {
    const step = Math.sin(Math.PI * r.beat * 0.5);
    const clap = r.backbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.1 * r.amp + r.kick * 0.35,
      hipX: step * 2.1 * r.amp,
      lean: step * 0.18 * r.amp,
      shoulderYaw: -step * 0.38,
      hipYaw: step * 0.44,
      globalYaw: step * 0.28,
      headTilt: -step * 0.16,
      headNod: clap * 0.24,
      armL: limb(-(1.45 - 0.92 * clap), 0.18 + 0.88 * clap, -(1.68 - 1.52 * clap), 0.24 + 1.12 * clap),
      armR: limb(1.45 - 0.92 * clap, 0.18 + 0.88 * clap, 1.68 - 1.52 * clap, 0.24 + 1.12 * clap),
      legL: limb(-0.34 - Math.max(0, -step) * 0.3, 0.38 * r.downbeat, -0.22, -0.45 * r.downbeat),
      legR: limb(0.34 + Math.max(0, step) * 0.3, 0.38 * r.downbeat, 0.22, -0.45 * r.downbeat),
    };
  },

  // 1. Funk Shoulder Roll Groove (alternating shoulder dips with knee bounce)
  (r) => {
    const roll = Math.sin(Math.PI * r.beat);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.36),
      hipX: sway * 1.45 * r.amp,
      lean: roll * 0.22 * r.amp,
      shoulderYaw: roll * 0.72 * r.amp,
      hipYaw: -sway * 0.42,
      globalYaw: sway * 0.38,
      headTilt: -roll * 0.2,
      headNod: r.downbeat * 0.24,
      armL: limb(-0.78 - 0.35 * Math.max(0, roll), 0.32 + 0.28 * roll, -1.55 - 0.25 * roll, 0.72),
      armR: limb(0.78 + 0.35 * Math.max(0, -roll), 0.32 - 0.28 * roll, 1.55 - 0.25 * roll, 0.72),
    };
  },

  // 2. Smooth Double-Point Groove (both hands point right -> left in clean 2-beat arcs)
  (r) => {
    const dir = Math.sin(Math.PI * r.beat * 0.5);
    const up = 0.55 + 0.45 * r.upbeat;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.34),
      hipX: dir * 1.85 * r.amp,
      lean: -dir * 0.22 * r.amp,
      shoulderYaw: dir * 0.62,
      hipYaw: -dir * 0.52,
      globalYaw: dir * 0.46,
      headTilt: dir * 0.2,
      headNod: r.downbeat * 0.22,
      armL: limb(-1.45 - dir * 0.85, 0.22, -1.6 - dir * 0.95 * up, 0.3),
      armR: limb(1.45 - dir * 0.85, 0.22, 1.6 - dir * 0.95 * up, 0.3),
    };
  },

  // 3. Festival Sky-Wave (both arms waving smoothly left-right overhead!)
  (r) => {
    const wave = Math.sin(Math.PI * r.beat * 0.5);
    const trail = Math.sin(Math.PI * r.beat * 0.5 - 0.55);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.32),
      hipX: -wave * 1.35 * r.amp,
      lean: wave * 0.24 * r.amp,
      shoulderYaw: wave * 0.38,
      hipYaw: -wave * 0.36,
      globalYaw: wave * 0.3,
      headTilt: wave * 0.22,
      headNod: r.downbeat * 0.22,
      armL: limb(-2.65 + wave * 0.58, 0.14, -2.72 + trail * 0.78, 0.18),
      armR: limb(2.65 + wave * 0.58, 0.14, 2.72 + trail * 0.78, 0.18),
    };
  },

  // 4. Funk Swim Groove (smooth alternating breaststroke / crawl arms with bouncy knees)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const c = Math.cos(Math.PI * r.beat);
    const half = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.38),
      hipX: half * 1.5 * r.amp,
      lean: s * 0.18 * r.amp,
      torsoPitch: 0.18 + r.downbeat * 0.12,
      shoulderYaw: s * 0.72 * r.amp,
      hipYaw: -s * 0.45,
      globalYaw: half * 0.45,
      headNod: r.downbeat * 0.24,
      armL: limb(-1.35 - 0.55 * s, 0.55 + 0.55 * c, -1.65 - 0.45 * s, 0.85 + 0.5 * c),
      armR: limb(1.35 - 0.55 * s, 0.55 - 0.55 * c, 1.65 - 0.45 * s, 0.85 - 0.5 * c),
    };
  },

  // 5. Cross Knee-to-Elbow Bounce (super rhythmic, fun follow-along groove!)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const liftL = Math.max(0, s);
    const liftR = Math.max(0, -s);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.15 * r.amp + r.kick * 0.35,
      hipX: -s * 1.1 * r.amp,
      lean: s * 0.22 * r.amp,
      shoulderYaw: -s * 0.68 * r.amp,
      hipYaw: s * 0.56 * r.amp,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.38,
      headTilt: s * 0.18,
      headNod: r.downbeat * 0.22,
      armL: lerpLimb(armLeft(0.82, 0.2), limb(-0.62, 0.65, -1.45, 0.95), liftR),
      armR: lerpLimb(armRight(0.82, -0.2), limb(0.62, 0.65, 1.45, 0.95), liftL),
      legL: limb(-0.22, 1.22 * liftL * r.amp, -0.14, -1.05 * liftL * r.amp),
      legR: limb(0.22, 1.22 * liftR * r.amp, 0.14, -1.05 * liftR * r.amp),
    };
  },

  // 6. Smooth Roller-Skate Glide (gliding side to side like skating on Saturn's rings!)
  (r) => {
    const glide = Math.sin(Math.PI * r.beat * 0.5);
    const push = Math.cos(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 0.95 * r.amp,
      hipX: glide * 2.35 * r.amp,
      lean: -glide * 0.26 * r.amp,
      bodyRoll: -glide * 0.14,
      shoulderYaw: glide * 0.58,
      hipYaw: -glide * 0.5,
      globalYaw: glide * 0.52,
      headTilt: -glide * 0.2,
      armL: limb(-1.15 - glide * 0.62, 0.35 * push, -1.45 - glide * 0.72, 0.45 * push),
      armR: limb(1.15 - glide * 0.62, -0.35 * push, 1.45 - glide * 0.72, -0.45 * push),
      legL: limb(-0.24 - Math.max(0, -glide) * 0.52, 0.35 * r.downbeat, -0.18 - Math.max(0, -glide) * 0.4, -0.45 * r.downbeat),
      legR: limb(0.24 + Math.max(0, glide) * 0.52, 0.35 * r.downbeat, 0.18 + Math.max(0, glide) * 0.4, -0.45 * r.downbeat),
    };
  },

  // 7. Chest Pop & Wide Open Arms (gather in on 1&3, open big on 2&4)
  (r) => {
    const open = r.backbeat;
    const hold = 1 - open;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.34 + open * 0.12),
      hipX: sway * 1.2 * r.amp,
      lean: sway * 0.16,
      torsoPitch: hold * 0.18 - open * 0.12,
      shoulderYaw: sway * 0.42,
      hipYaw: -sway * 0.36,
      globalYaw: sway * 0.36,
      headNod: hold * 0.24,
      armL: limb(-(0.48 + open * 1.62), 0.62 * hold, -(1.48 + open * 0.85), 0.92 * hold),
      armR: limb(0.48 + open * 1.62, 0.62 * hold, 1.48 + open * 0.85, 0.92 * hold),
    };
  },

  // 8. Funk Elbow Figure-8 (groovy looping elbows & rolling hips)
  (r) => {
    const t = Math.PI * r.beat * 0.75;
    const s = Math.sin(t);
    const c = Math.cos(t);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.34),
      hipX: s * 1.65 * r.amp,
      lean: -s * 0.2 * r.amp,
      shoulderYaw: c * 0.62,
      hipYaw: -c * 0.55,
      globalYaw: Math.sin(t * 0.5) * 0.5,
      headTilt: s * 0.2,
      headNod: r.downbeat * 0.22,
      armL: limb(-1.25 - 0.55 * s, 0.35 + 0.35 * c, -2.1 - 0.45 * c, 0.65),
      armR: limb(1.25 - 0.55 * s, 0.35 - 0.35 * c, 2.1 - 0.45 * c, 0.65),
    };
  },

  // 9. Smooth Side-Lunge & Sky Reach (deep rhythmic lunges left & right)
  (r) => {
    const lunge = Math.sin(Math.PI * r.beat * 0.5);
    const d = Math.abs(lunge);
    const rSide = Math.max(0, lunge);
    const lSide = Math.max(0, -lunge);
    return {
      ...neutralPose(),
      hop: (1 - d) * 1.0 * r.amp - d * 1.2 * r.amp,
      hipX: lunge * 2.15 * r.amp,
      lean: -lunge * 0.26 * r.amp,
      shoulderYaw: lunge * 0.5,
      hipYaw: -lunge * 0.45,
      globalYaw: lunge * 0.42,
      headTilt: lunge * 0.22,
      armL: armLeft(0.25 + 0.72 * lSide, 0.25 * lunge, 0.16 * lSide),
      armR: armRight(0.25 + 0.72 * rSide, -0.25 * lunge, 0.16 * rSide),
      legL: limb(-0.34 - lSide * 0.45, 0.85 * lSide + 0.18, -0.22 - lSide * 0.2, -0.95 * lSide - 0.16),
      legR: limb(0.34 + rSide * 0.45, 0.85 * rSide + 0.18, 0.22 + rSide * 0.2, -0.95 * rSide - 0.16),
    };
  },

  // 10. Smooth Saturn 360° Funk Spin
  (r) => {
    const sp = spinWindow(r.u, 0.1, 0.68);
    const lift = sp.bump;
    const legs = legsTogetherBounce(r);
    return {
      ...neutralPose(),
      ...legs,
      hop: legs.hop + lift * 1.75 * r.amp,
      globalYaw: sp.yaw,
      shoulderYaw: -lift * 0.28,
      headNod: r.downbeat * 0.2,
      armL: limb(-(1.52 + 0.55 * lift), 0.18 * lift, -(1.85 + 0.62 * lift), 0.22),
      armR: limb(1.52 + 0.55 * lift, 0.18 * lift, 1.85 + 0.62 * lift, 0.22),
      legR: limb(0.18 + 0.26 * lift, -0.1 * lift, 0.34 * lift, -1.05 * lift),
    };
  },

  // 11. Funky Two-Step & Finger-Snap (clean rhythmic diagonal arm swings)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const half = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatMarch(r),
      hipX: half * 1.65 * r.amp,
      lean: -half * 0.18 * r.amp,
      shoulderYaw: s * 0.55,
      hipYaw: -s * 0.45,
      globalYaw: half * 0.4,
      headTilt: s * 0.18,
      headNod: r.downbeat * 0.24,
      armL: armLeft(0.5 + 0.45 * s, 0.3 * Math.cos(Math.PI * r.beat), 0.14),
      armR: armRight(0.5 - 0.45 * s, -0.3 * Math.cos(Math.PI * r.beat), 0.14),
    };
  },

  // 12. Groovy Squat-Wave (smooth torso roll rising from knee dip to overhead stretch)
  (r) => {
    const rise = 0.5 - 0.5 * Math.cos(Math.PI * r.beat * 0.5);
    const dip = 1 - rise;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: rise * 1.45 * r.amp - dip * 1.45 * r.amp,
      hipX: sway * 1.15 * r.amp,
      lean: sway * 0.16,
      torsoPitch: dip * 0.32 - rise * 0.12,
      shoulderYaw: sway * 0.42,
      globalYaw: sway * 0.36,
      headNod: dip * 0.24 - rise * 0.14,
      armL: armLeft(0.12 + 0.85 * rise, 0.35 * sway, 0.14 * rise),
      armR: armRight(0.12 + 0.85 * rise, -0.35 * sway, 0.14 * rise),
      legL: limb(-0.34 - dip * 0.18, 0.92 * dip + 0.12, -0.22, -1.04 * dip - 0.12),
      legR: limb(0.34 + dip * 0.18, 0.92 * dip + 0.12, 0.22, -1.04 * dip - 0.12),
    };
  },

  // 13. Smooth Front-Roll Mill (both forearms rolling smoothly forward like a groove train)
  (r) => {
    const roll = Math.sin(Math.PI * r.beat * 1.5);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.36),
      hipX: sway * 1.55 * r.amp,
      lean: sway * 0.18,
      torsoPitch: 0.14 + r.downbeat * 0.12,
      shoulderYaw: sway * 0.5,
      hipYaw: -sway * 0.45,
      globalYaw: sway * 0.45,
      headNod: r.downbeat * 0.24,
      armL: limb(-0.92 + roll * 0.26, 0.68, -1.72 - roll * 0.32, 0.98),
      armR: limb(0.92 - roll * 0.26, 0.68, 1.72 + roll * 0.32, 0.98),
    };
  },

  // 14. Funk Visor-Touch & Smooth Lean (one hand touches glowing visor, other sweeps wide!)
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const wave = Math.sin(Math.PI * r.beat);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.34),
      hipX: sway * 1.5 * r.amp,
      lean: -sway * 0.2,
      shoulderYaw: sway * 0.48,
      hipYaw: -sway * 0.45,
      globalYaw: -0.28 + sway * 0.38,
      headTilt: -0.18 + sway * 0.12,
      headNod: r.downbeat * 0.26,
      armL: limb(-1.45, 0.48, -2.62, 0.68),
      armR: armRight(0.58 + 0.38 * wave, 0.38 * Math.cos(Math.PI * r.beat), 0.2),
    };
  },

  // 15. Squad Hands-Up Funk Celebration (big joyful bounce with both hands high!)
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const pump = 0.68 + 0.32 * r.upbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 2.25 * r.amp + r.kick * 0.75 - r.downbeat * 0.65,
      hipX: sway * 1.3 * r.amp,
      lean: sway * 0.2,
      shoulderYaw: sway * 0.4,
      hipYaw: -sway * 0.36,
      globalYaw: sway * 0.38,
      headTilt: -sway * 0.18,
      headNod: r.downbeat * 0.28,
      armL: armLeft(0.8 + 0.2 * pump, 0.28 * sway, 0.16),
      armR: armRight(0.8 + 0.2 * pump, -0.28 * sway, 0.16),
      legL: limb(-0.26 - 0.16 * r.upbeat, 0.38 * r.downbeat + 0.24 * r.upbeat, -0.18, -0.68 * r.upbeat),
      legR: limb(0.26 + 0.16 * r.upbeat, 0.38 * r.downbeat + 0.24 * r.upbeat, 0.18, -0.68 * r.upbeat),
    };
  },
];

// ─────────────── 16 Smooth Follow-Along Rave/Disco Moves (Disco-Ball Dancer) ───────────────

const RAVE_MOVES: readonly MoveFn[] = [
  // 0. Festival Hands-Up Double Bounce (classic crowd groove!)
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const pump = 0.7 + 0.3 * r.upbeat;
    return {
      ...neutralPose(),
      hop: r.upbeat * 2.15 * r.amp + r.kick * 0.7 - r.downbeat * 0.6,
      hipX: sway * 1.55 * r.amp,
      lean: -sway * 0.22 * r.amp,
      shoulderYaw: -sway * 0.44,
      hipYaw: sway * 0.58,
      globalYaw: sway * 0.4,
      headTilt: sway * 0.2,
      headNod: r.downbeat * 0.24,
      hairSwing: sway * 1.45 + r.upbeat * 0.55,
      skirtFlare: 0.65 + r.upbeat * 0.75,
      armL: armLeft(0.82 + 0.18 * pump, 0.3 * Math.sin(Math.PI * r.beat), 0.16),
      armR: armRight(0.82 + 0.18 * pump, -0.3 * Math.sin(Math.PI * r.beat), 0.16),
      legL: limb(-0.24, 0.38 * r.downbeat, -0.14, -0.62 * r.upbeat),
      legR: limb(0.24, 0.38 * r.downbeat, 0.14, -0.62 * r.upbeat),
    };
  },

  // 1. Smooth Cross-Scissor Arms (arms smoothly criss-cross low -> wide -> overhead!)
  (r) => {
    const cross = 0.5 + 0.5 * Math.sin(Math.PI * r.beat);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.3),
      hipX: sway * 1.65 * r.amp,
      lean: -sway * 0.2,
      shoulderYaw: -sway * 0.42,
      hipYaw: sway * 0.62,
      globalYaw: sway * 0.38,
      headTilt: -sway * 0.22,
      hairSwing: sway * 1.35,
      skirtFlare: 0.6 + cross * 0.65,
      armL: lerpLimb(limb(-0.35, 0.65, 0.25, 0.85), limb(-2.25, 0.14, -2.5, 0.18), cross),
      armR: lerpLimb(limb(0.35, 0.65, -0.25, 0.85), limb(2.25, 0.14, 2.5, 0.18), cross),
    };
  },

  // 2. Smooth House Shoulder-Jack (rhythmic upper-body jack with relaxed hands)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const half = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.28),
      hipX: half * 1.6 * r.amp,
      lean: s * 0.18 * r.amp,
      torsoPitch: r.downbeat * 0.22 - r.upbeat * 0.12,
      shoulderYaw: s * 0.58 * r.amp,
      hipYaw: -half * 0.62,
      globalYaw: half * 0.45,
      headTilt: -s * 0.18,
      headNod: r.downbeat * 0.26,
      hairSwing: s * 1.25,
      skirtFlare: 0.6 + Math.abs(half) * 0.6,
      armL: limb(-0.95 - 0.45 * Math.max(0, s), 0.32, -1.75 - 0.35 * s, 0.62),
      armR: limb(0.95 + 0.45 * Math.max(0, -s), 0.32, 1.75 - 0.35 * s, 0.62),
    };
  },

  // 3. Synchronized Sky-Wave Sway (mirroring the crowd wave overhead!)
  (r) => {
    const wave = Math.sin(Math.PI * r.beat * 0.5);
    const trail = Math.sin(Math.PI * r.beat * 0.5 - 0.5);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.26),
      hipX: -wave * 1.65 * r.amp,
      lean: wave * 0.24 * r.amp,
      shoulderYaw: wave * 0.42,
      hipYaw: -wave * 0.58,
      globalYaw: wave * 0.36,
      headTilt: wave * 0.24,
      hairSwing: wave * 1.55,
      skirtFlare: 0.65 + Math.abs(wave) * 0.7,
      armL: limb(-2.68 + wave * 0.6, 0.14, -2.75 + trail * 0.8, 0.18),
      armR: limb(2.68 + wave * 0.6, 0.14, 2.75 + trail * 0.8, 0.18),
    };
  },

  // 4. Disco-Ball Shuffle Glide (fluid bouncy footwork right on the mirror ball!)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const c = Math.cos(Math.PI * r.beat);
    const stride = r.amp * 0.96;
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.55 * r.amp + r.kick * 0.45,
      hipX: Math.sin(Math.PI * r.beat * 0.5) * 1.3 * r.amp,
      lean: s * 0.14,
      shoulderYaw: -s * 0.62,
      hipYaw: s * 0.58,
      globalYaw: 0.65 * Math.sin(Math.PI * r.beat * 0.25) + 0.35,
      headTilt: s * 0.18,
      hairSwing: -s * 1.45,
      skirtFlare: 0.75 + r.upbeat * 0.7,
      armL: armLeft(0.45 + 0.42 * Math.max(0, -s), 0.35 * c, 0.2),
      armR: armRight(0.45 + 0.42 * Math.max(0, s), -0.35 * c, 0.2),
      legL: limb(-0.18, s * 0.92 * stride, -0.1, s * 0.8 * stride - Math.max(0, c) * 0.95),
      legR: limb(0.18, -s * 0.92 * stride, 0.1, -s * 0.8 * stride - Math.max(0, -c) * 0.95),
    };
  },

  // 5. Playful Side-Step Shoulder Tap (step wide, tap opposite shoulder, open out)
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const tap = r.backbeat;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.32),
      hipX: sway * 1.9 * r.amp,
      lean: -sway * 0.2,
      shoulderYaw: sway * 0.48,
      hipYaw: -sway * 0.62,
      globalYaw: sway * 0.38,
      headTilt: -sway * 0.24,
      hairSwing: sway * 1.35,
      skirtFlare: 0.65 + Math.abs(sway) * 0.65,
      armL: lerpLimb(limb(-1.55, 0.15, -1.85, 0.2), limb(-0.85, 0.65, -2.15, 0.82), tap),
      armR: lerpLimb(limb(1.55, 0.15, 1.85, 0.2), limb(0.85, 0.65, 2.15, 0.82), tap),
    };
  },

  // 6. Disco Fever Diagonal Sweep (classic mirrored disco point!)
  (r) => {
    const m = Math.sin(Math.PI * r.beat * 0.5);
    const rightUp = smooth(0.5 + m * 1.1);
    const leftUp = 1 - rightUp;
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.32),
      hipX: m * 1.95 * r.amp,
      lean: -m * 0.22 * r.amp,
      shoulderYaw: m * 0.55,
      hipYaw: -m * 0.7,
      globalYaw: m * 0.5,
      headTilt: m * 0.24,
      hairSwing: m * 1.3,
      skirtFlare: 0.65 + Math.abs(m) * 0.65,
      armL: lerpLimb(limb(-1.12, 0.18, -0.25, 0.36), armLeft(0.96, 0.24 * r.downbeat, 0.22), leftUp),
      armR: lerpLimb(limb(1.12, 0.18, 0.25, 0.36), armRight(0.96, 0.24 * r.downbeat, 0.22), rightUp),
    };
  },

  // 7. Smooth Figure-8 Ribbon Arms (flowing infinity loops with both hands)
  (r) => {
    const t = Math.PI * r.beat * 0.75;
    const s = Math.sin(t);
    const c = Math.cos(t);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.28),
      hipX: -s * 1.65 * r.amp,
      lean: s * 0.22 * r.amp,
      shoulderYaw: c * 0.55,
      hipYaw: -s * 0.68,
      globalYaw: s * 0.46,
      headTilt: -s * 0.24,
      hairSwing: -s * 1.5,
      skirtFlare: 0.65 + Math.abs(s) * 0.75,
      armL: limb(-1.55 + 0.85 * s, 0.32 * c, -1.75 + 1.05 * c, 0.42 * s),
      armR: limb(1.55 + 0.85 * s, -0.32 * c, 1.75 + 1.05 * c, -0.42 * s),
    };
  },

  // 8. Graceful 360° Disco-Ball Twirl (arms wide, twin buns & skirt flying!)
  (r) => {
    const sp = spinWindow(r.u, 0.08, 0.68);
    const lift = sp.bump;
    const legs = legsTogetherBounce(r);
    return {
      ...neutralPose(),
      ...legs,
      hop: legs.hop + lift * 1.85 * r.amp,
      globalYaw: sp.yaw,
      hairSwing: 0.55 + lift * 2.0,
      skirtFlare: 0.6 + lift * 1.55,
      armL: limb(-(1.65 + 0.82 * lift), 0.14, -(1.95 + 0.88 * lift), 0.18),
      armR: limb(1.65 + 0.82 * lift, 0.14, 1.95 + 0.88 * lift, 0.18),
      legL: limb(-0.16 - 0.24 * lift, -0.14 * lift, -0.3 * lift, -1.15 * lift),
    };
  },

  // 9. Springy Squat-Pop with Hip Sway
  (r) => {
    const rise = 0.5 - 0.5 * Math.cos(Math.PI * r.beat);
    const dip = 1 - rise;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: rise * 1.5 * r.amp - dip * 1.35 * r.amp,
      hipX: sway * 1.55 * r.amp,
      lean: -sway * 0.18,
      shoulderYaw: -sway * 0.4,
      hipYaw: sway * 0.65,
      globalYaw: sway * 0.36,
      headTilt: -sway * 0.2,
      hairSwing: sway * 1.3 + rise * 0.55,
      skirtFlare: 0.65 + rise * 0.75,
      armL: armLeft(0.28 + 0.68 * rise, 0.3 * sway, 0.18 * rise),
      armR: armRight(0.28 + 0.68 * rise, -0.3 * sway, 0.18 * rise),
      legL: limb(-0.3 - dip * 0.16, 0.86 * dip + 0.12, -0.2, -0.96 * dip - 0.12),
      legR: limb(0.3 + dip * 0.16, 0.86 * dip + 0.12, 0.2, -0.96 * dip - 0.12),
    };
  },

  // 10. Step-Touch & Overhead Clap (synchronizes with squad clap!)
  (r) => {
    const clap = r.backbeat;
    const step = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.2 * r.amp + r.kick * 0.4,
      hipX: step * 2.0 * r.amp,
      lean: -step * 0.2,
      shoulderYaw: step * 0.42,
      hipYaw: -step * 0.62,
      globalYaw: step * 0.36,
      headTilt: -step * 0.22,
      hairSwing: step * 1.35,
      skirtFlare: 0.65 + Math.abs(step) * 0.65,
      armL: limb(-(1.65 + 1.12 * clap), 0.14, -(1.85 + 1.22 * clap), 0.2),
      armR: limb(1.65 + 1.12 * clap, 0.14, 1.85 + 1.22 * clap, 0.2),
      legL: limb(-0.3 - Math.max(0, -step) * 0.28, 0.38 * r.downbeat, -0.18, -0.48 * r.downbeat),
      legR: limb(0.3 + Math.max(0, step) * 0.28, 0.38 * r.downbeat, 0.18, -0.48 * r.downbeat),
    };
  },

  // 11. High Sky-Lanterns (hands twisting gently overhead with hip sway)
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const twist = Math.sin(Math.PI * r.beat);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.26),
      hipX: sway * 1.75 * r.amp,
      lean: -sway * 0.22,
      shoulderYaw: twist * 0.48,
      hipYaw: sway * 0.72,
      globalYaw: sway * 0.38,
      headTilt: -sway * 0.22,
      hairSwing: sway * 1.45,
      skirtFlare: 0.65 + Math.abs(sway) * 0.7,
      armL: limb(-2.45 - 0.28 * twist, 0.16, -2.15 + 0.45 * twist, 0.25),
      armR: limb(2.45 - 0.28 * twist, 0.16, 2.15 + 0.45 * twist, 0.25),
    };
  },

  // 12. Smooth Kick-Ball-Change (playful light front kicks with alternating arms)
  (r) => {
    const s = Math.sin(Math.PI * r.beat);
    const kL = Math.max(0, s);
    const kR = Math.max(0, -s);
    return {
      ...neutralPose(),
      hop: r.upbeat * 1.45 * r.amp + r.kick * 0.45,
      hipX: -s * 1.15 * r.amp,
      lean: -s * 0.18,
      shoulderYaw: -s * 0.52,
      hipYaw: s * 0.58,
      globalYaw: Math.sin(Math.PI * r.beat * 0.25) * 0.45,
      headTilt: s * 0.22,
      hairSwing: -s * 1.55,
      skirtFlare: 0.8 + (kL + kR) * 0.85,
      armL: armLeft(0.4 + 0.55 * kR, 0.35 * s, 0.18),
      armR: armRight(0.4 + 0.55 * kL, -0.35 * s, 0.18),
      legL: limb(-0.2 - 0.22 * kL, 1.25 * kL * r.amp, -0.14 - 0.18 * kL, 0.92 * kL * r.amp - 0.16 * (1 - kL)),
      legR: limb(0.2 + 0.22 * kR, 1.25 * kR * r.amp, 0.14 + 0.18 * kR, 0.92 * kR * r.amp - 0.16 * (1 - kR)),
    };
  },

  // 13. Smooth Rave Twist & Elbow Groove
  (r) => {
    const tw = Math.sin(Math.PI * r.beat);
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: r.upbeat * 0.95 * r.amp - r.downbeat * 0.7 * r.amp,
      hipX: tw * 1.4 * r.amp,
      lean: -tw * 0.18,
      shoulderYaw: -tw * 0.72 * r.amp,
      hipYaw: tw * 0.88 * r.amp,
      globalYaw: sway * 0.42,
      headTilt: -tw * 0.2,
      hairSwing: -tw * 1.6,
      skirtFlare: 0.8 + Math.abs(tw) * 0.75,
      armL: limb(-1.2 - tw * 0.32, 0.34, -1.88 - tw * 0.38, 0.65),
      armR: limb(1.2 - tw * 0.32, 0.34, 1.88 - tw * 0.38, 0.65),
      legL: limb(-0.22 + tw * 0.2, 0.45 * r.downbeat + 0.18, -0.14 - tw * 0.14, -0.58 * r.downbeat - 0.15),
      legR: limb(0.22 + tw * 0.2, 0.45 * r.downbeat + 0.18, 0.14 - tw * 0.14, -0.58 * r.downbeat - 0.15),
    };
  },

  // 14. Club 3/4 Groove Wave (hand on headphone, smooth body sway in 3/4 angle)
  (r) => {
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    const wave = Math.sin(Math.PI * r.beat);
    return {
      ...neutralPose(),
      ...legsBeatBounce(r, 0.28),
      hipX: sway * 1.75 * r.amp,
      lean: -sway * 0.2,
      shoulderYaw: -sway * 0.52,
      hipYaw: sway * 0.72,
      globalYaw: -0.32 + sway * 0.42,
      headTilt: -0.22,
      headNod: r.downbeat * 0.28,
      hairSwing: sway * 1.45,
      skirtFlare: 0.65 + Math.abs(sway) * 0.65,
      armL: limb(-1.54, 0.28, -2.72, 0.42),
      armR: armRight(0.84 + 0.16 * wave, 0.45 * Math.cos(Math.PI * r.beat), 0.22),
    };
  },

  // 15. Star-Jump Squad Finale (joyful airborne V-jump!)
  (r) => {
    const jump = Math.pow(r.upbeat, 0.9);
    const land = r.downbeat;
    const sway = Math.sin(Math.PI * r.beat * 0.5);
    return {
      ...neutralPose(),
      hop: jump * 2.65 * r.amp - land * 1.2 * r.amp + r.kick * 0.65,
      hipX: sway * 1.0 * r.amp,
      lean: sway * 0.16,
      shoulderYaw: sway * 0.36,
      hipYaw: -sway * 0.36,
      globalYaw: sway * 0.38,
      headTilt: -sway * 0.2,
      hairSwing: sway * 1.0 + jump * 1.45,
      skirtFlare: 0.75 + jump * 1.25,
      armL: limb(-(0.52 + jump * 2.18), 0.24 * land, -(0.42 + jump * 2.45), 0.32 * land),
      armR: limb(0.52 + jump * 2.18, 0.24 * land, 0.42 + jump * 2.45, 0.32 * land),
      legL: limb(-0.24 - jump * 0.72, 0.62 * land, -0.16 - jump * 0.78, -0.8 * land),
      legR: limb(0.24 + jump * 0.72, 0.62 * land, 0.16 + jump * 0.78, -0.8 * land),
    };
  },
];

// Translate the stage steps to the globe's shorter, wider silhouettes.
// A planted sneaker stays under the support side while the hips travel.
const sampleSteps = createDanceScore();
const spins = new Set([MALE_MOVES[2], MALE_MOVES[22], FEMALE_MOVES[1], FEMALE_MOVES[20],
  FUNK_MOVES[10], RAVE_MOVES[8]]);
function globeFootwork(move: DancePose, style: BodyStyle): Pose {
  const hipX = 12 * move.x;
  function leg(side: number) {
    const foot = move.feet[side > 0 ? 0 : 1];
    const x = 12 * foot.x - 0.9 * hipX - side * (style.hipW - 1.12);
    const y = 10.1 - 11 * (move.sink + foot.y);
    const z = 12 * (foot.z + 0.052 - move.z);
    const angle = Math.atan2(x, y);
    const pitch = Math.atan2(z, Math.hypot(x, y));
    const bend = Math.acos(Math.min(0.998, Math.hypot(x, y, z) / 10.5));
    return limb(angle, pitch + bend, angle, pitch - bend);
  }
  function arm(side: number) {
    const { lift, sweep, bend, twist } = move.arms[side > 0 ? 0 : 1];
    const reach = side * lift * (1 - 0.38 * Math.max(0, Math.sin(sweep)));
    return limb(reach, 0.57 * sweep, reach + side * bend * Math.sin(twist),
      0.34 * sweep + 0.66 * bend * Math.cos(twist));
  }
  return {
    hipX, hop: 16 * move.jump, lean: -move.lean, bodyRoll: -move.tilt,
    torsoPitch: move.pitch, shoulderYaw: move.turn, hipYaw: move.yaw, globalYaw: 0,
    headTilt: move.shrug - move.lean, headNod: move.nod, hairSwing: 9 * move.x + move.wrist * 0.32,
    skirtFlare: 0.45 + Math.abs(move.yaw) + 4 * move.jump,
    legL: leg(-1), legR: leg(1), armL: arm(-1), armR: arm(1),
  };
}

// Lively idle groove when music is paused
const idleGroovePose = (r: RhythmCtx, isFeminine: boolean): Pose => {
  const sway = Math.sin(Math.PI * r.beat * 0.5);
  const nod = Math.sin(Math.PI * r.beat);
  const tap = Math.max(0, nod);
  return {
    ...neutralPose(),
    hop: Math.abs(nod) * 0.35 * r.amp,
    hipX: sway * (isFeminine ? 1.15 : 0.85) * r.amp,
    lean: (isFeminine ? -sway : sway) * 0.12 * r.amp,
    shoulderYaw: sway * 0.32 * r.amp,
    hipYaw: -sway * (isFeminine ? 0.52 : 0.32) * r.amp,
    globalYaw: Math.sin(Math.PI * r.beat * 0.16) * 0.34,
    headTilt: -sway * 0.18,
    headNod: nod * 0.24,
    hairSwing: sway * 0.85,
    skirtFlare: 0.35 + Math.abs(sway) * 0.35,
    armL: isFeminine
      ? limb(-0.68 - 0.18 * sway, 0.2, -1.2 - 0.24 * nod, 0.48)
      : limb(-0.6 - 0.16 * sway, 0.18, -1.02 - 0.24 * nod, 0.5),
    armR: limb(0.84 + 0.22 * sway, 0.22, 2.26 + 0.14 * nod, 0.52),
    legL: limb(-0.22, 0.14 * tap, -0.12, -0.16 * tap),
    legR: limb(0.22, 0.08, 0.12, -0.08),
  };
};

// High-contrast solo playlists for all 4 party archetypes
const MALE_ORDER: readonly number[] = [
  0, 17, 3, 16, 2, 19, 12, 18, 6, 4, 22, 13, 1, 20, 7, 11, 10, 21, 8, 9, 23, 14, 5, 15,
];
const FEMALE_ORDER: readonly number[] = [
  0, 16, 1, 18, 3, 19, 2, 20, 6, 21, 7, 17, 4, 22, 12, 23, 5, 8, 10, 14, 9, 11, 13, 15,
];
const FUNK_ORDER: readonly number[] = [
  0, 3, 6, 1, 5, 10, 2, 7, 4, 14, 9, 8, 12, 11, 13, 15,
];
const RAVE_ORDER: readonly number[] = [
  0, 6, 4, 1, 8, 3, 10, 5, 7, 14, 2, 9, 11, 12, 13, 15,
];

const MALE_HYPE: readonly number[] = [6, 19, 22, 17, 16, 10, 3, 13, 14, 18, 20];
const FEMALE_HYPE: readonly number[] = [1, 19, 16, 18, 20, 22, 4, 10, 13, 15, 23];
const FUNK_HYPE: readonly number[] = [0, 3, 10, 15, 6, 5, 2, 7];
const RAVE_HYPE: readonly number[] = [0, 8, 15, 3, 10, 4, 6, 12];

// Synchronized 4-person "chorus" showcase quads (every 4th bar the whole party syncs up together!)
// Tuple order: [maleIdx, femaleIdx, funkIdx, raveIdx]
const SQUAD_SHOWCASE_QUADS: readonly [number, number, number, number][] = [
  [6, 4, 15, 0], // Whole squad: hands-up festival rave bounce!
  [7, 8, 0, 10], // Whole squad: step-touch & backbeat clap on 2 and 4!
  [1, 6, 2, 6], // Whole squad: synchronized disco diagonal point!
  [2, 1, 10, 8], // Whole squad: synchronized 360° spin & pirouette!
  [5, 5, 3, 3], // Whole squad: synchronized sky-wave arms!
  [19, 19, 15, 15], // Whole squad: airborne star-jump celebration!
  [3, 7, 6, 4], // Whole squad: collective shuffle & skate glide!
];

// 8-beat (2-bar) phrases with silky 1.5-beat crossfades so every move flows gracefully
const MOVE_BEATS = 8;
const BLEND_BEATS = 1.5;

// ─────────────── Independent Per-Dancer Runtime State (4 Squad Members) ───────────────

interface DancerRuntime {
  id: DancerId;
  playBlend: number;
  currentBar: number;
  currentMoveIdx: number;
  nextMoveIdx: number;
  seqCursor: number;
  bassAvg: number;
  kickPulse: number;
  smoothMid: number;
  smoothHigh: number;
  smoothStereo: number;
  smoothInertia: number;
  flourishBoost: number;
  musicBeat: number;
  smoothedPose: Pose | null;
  hi: HTMLCanvasElement | null;
  hiCtx: CanvasRenderingContext2D | null;
  lo: HTMLCanvasElement | null;
  loCtx: CanvasRenderingContext2D | null;
}

function getOrderForArchetype(archetype: DancerArchetype): readonly number[] {
  if (archetype === 'female') return FEMALE_ORDER;
  if (archetype === 'funk') return FUNK_ORDER;
  if (archetype === 'rave') return RAVE_ORDER;
  return MALE_ORDER;
}

function getHypeForArchetype(archetype: DancerArchetype): readonly number[] {
  if (archetype === 'female') return FEMALE_HYPE;
  if (archetype === 'funk') return FUNK_HYPE;
  if (archetype === 'rave') return RAVE_HYPE;
  return MALE_HYPE;
}

function getMovesForArchetype(archetype: DancerArchetype): readonly MoveFn[] {
  if (archetype === 'female') return FEMALE_MOVES;
  if (archetype === 'funk') return FUNK_MOVES;
  if (archetype === 'rave') return RAVE_MOVES;
  return MALE_MOVES;
}

function getStyleForArchetype(archetype: DancerArchetype): BodyStyle {
  if (archetype === 'female') return FEMALE_STYLE;
  if (archetype === 'funk') return FUNK_STYLE;
  if (archetype === 'rave') return RAVE_STYLE;
  return MALE_STYLE;
}

function createRuntime(id: DancerId): DancerRuntime {
  const archetype: DancerArchetype =
    id === 0 ? 'male' : id === 1 ? 'female' : id === 2 ? 'funk' : 'rave';
  const order = getOrderForArchetype(archetype);
  const startIdx = id % order.length;
  return {
    id,
    playBlend: 0,
    currentBar: -1,
    currentMoveIdx: order[startIdx],
    nextMoveIdx: order[(startIdx + 1) % order.length],
    seqCursor: (startIdx + 1) % order.length,
    bassAvg: 0.25,
    kickPulse: 0,
    smoothMid: 0,
    smoothHigh: 0,
    smoothStereo: 0,
    smoothInertia: 0,
    flourishBoost: 0,
    musicBeat: 0,
    smoothedPose: null,
    hi: null,
    hiCtx: null,
    lo: null,
    loCtx: null,
  };
}

const runtimes: [DancerRuntime, DancerRuntime, DancerRuntime, DancerRuntime] = [
  createRuntime(0),
  createRuntime(1),
  createRuntime(2),
  createRuntime(3),
];

function ensureBuffers(rt: DancerRuntime): boolean {
  if (rt.hiCtx && rt.loCtx) return true;
  if (typeof document === 'undefined') return false;
  const hi = document.createElement('canvas');
  hi.width = COLS * SS;
  hi.height = ROWS * SS;
  const hiCtx = hi.getContext('2d');
  const lo = document.createElement('canvas');
  lo.width = COLS;
  lo.height = ROWS;
  const loCtx = lo.getContext('2d', { willReadFrequently: true });
  if (!hiCtx || !loCtx) return false;
  rt.hi = hi;
  rt.hiCtx = hiCtx;
  rt.lo = lo;
  rt.loCtx = loCtx;
  return true;
}

function pickNextMove(
  rt: DancerRuntime,
  archetype: DancerArchetype,
  upcomingBar: number,
  highEnergy: boolean
): number {
  // Every 4th bar, all 4 dancers hit a synchronized squad chorus together!
  if (upcomingBar > 0 && upcomingBar % 4 === 0) {
    const quadIdx = Math.floor(upcomingBar / 4) % SQUAD_SHOWCASE_QUADS.length;
    const slot = archetype === 'male' ? 0 : archetype === 'female' ? 1 : archetype === 'funk' ? 2 : 3;
    return SQUAD_SHOWCASE_QUADS[quadIdx][slot];
  }

  const order = getOrderForArchetype(archetype);
  const hype = getHypeForArchetype(archetype);
  rt.seqCursor = (rt.seqCursor + 1) % order.length;
  let candidate = order[rt.seqCursor];
  if (highEnergy && Math.random() < 0.42) {
    const pick = hype[Math.floor(Math.random() * hype.length)];
    if (pick !== rt.currentMoveIdx) {
      candidate = pick;
    }
  }
  if (candidate === rt.currentMoveIdx) {
    candidate = order[(rt.seqCursor + 1) % order.length];
  }
  return candidate;
}

/**
 * Triggers an immediate celebratory spin / flourish when the user taps any of the 4 globes.
 */
export function triggerGlobeDancerFlourish(dancerId: DancerId): void {
  const rt = runtimes[dancerId];
  rt.flourishBoost = 1;
  rt.kickPulse = Math.max(rt.kickPulse, 0.98);
  // Queue signature spin move for each archetype
  rt.nextMoveIdx = dancerId === 0 ? 22 : dancerId === 1 ? 1 : dancerId === 2 ? 10 : 8;
}

// ─────────────── 3D Volumetric Figure Builder (Male & Female) ───────────────

function buildFigure(
  pose: Pose,
  pal: GlobeDancerPalette,
  st: BodyStyle,
  inertiaTilt: number
): { items: DrawItem[]; shadowX: number; hop: number } {
  const hipR = (sx: number): V3 => rotY({ x: sx * st.hipW, y: 0, z: 0 }, pose.hipYaw);
  const totalLean = pose.lean + inertiaTilt;
  const leanX = Math.sin(totalLean);
  const leanY = Math.cos(totalLean);
  const pitchZ = Math.sin(pose.torsoPitch) * 4.0;
  const torsoLen = 6.9;
  const neckBase: V3 = {
    x: leanX * torsoLen,
    y: -leanY * Math.cos(pose.torsoPitch) * torsoLen,
    z: pitchZ,
  };

  const shoulderOff = (sx: number): V3 => rotY({ x: sx * st.shoulderW, y: 0, z: 0 }, pose.shoulderYaw);
  const sOffL = shoulderOff(-1);
  const sOffR = shoulderOff(1);
  const sL: V3 = { x: neckBase.x + sOffL.x, y: neckBase.y, z: neckBase.z + sOffL.z };
  const sR: V3 = { x: neckBase.x + sOffR.x, y: neckBase.y, z: neckBase.z + sOffR.z };
  const hL = hipR(-1);
  const hR = hipR(1);

  const upperArmLen = 4.4;
  const foreArmLen = 4.15;
  const thighLen = 5.25;
  const shinLen = 5.25;

  const elbowL = along(sL, dirOf(pose.armL.a1, pose.armL.f1), upperArmLen);
  const wristL = along(elbowL, dirOf(pose.armL.a2, pose.armL.f2), foreArmLen);
  const elbowR = along(sR, dirOf(pose.armR.a1, pose.armR.f1), upperArmLen);
  const wristR = along(elbowR, dirOf(pose.armR.a2, pose.armR.f2), foreArmLen);

  // Negative hop is compression. Absorb it at the knees before projection.
  const compression = Math.min(0.34, Math.max(0, -pose.hop) * 0.18);
  const kneeL = along(hL, dirOf(pose.legL.a1, pose.legL.f1 + compression), thighLen);
  const ankleL = along(kneeL, dirOf(pose.legL.a2, pose.legL.f2 - compression), shinLen);
  const kneeR = along(hR, dirOf(pose.legR.a1, pose.legR.f1 + compression), thighLen);
  const ankleR = along(kneeR, dirOf(pose.legR.a2, pose.legR.f2 - compression), shinLen);

  const toeL: V3 = { x: ankleL.x - 0.88, y: ankleL.y + 0.56, z: ankleL.z + 1.7 };
  const toeR: V3 = { x: ankleR.x + 0.88, y: ankleR.y + 0.56, z: ankleR.z + 1.7 };

  const neckTop: V3 = {
    x: neckBase.x + Math.sin(pose.headTilt) * 1.25,
    y: neckBase.y - 1.38,
    z: neckBase.z + Math.sin(pose.headNod) * 0.95,
  };
  const head: V3 = {
    x: neckTop.x + Math.sin(pose.headTilt) * 1.95,
    y: neckTop.y - 2.2 * Math.cos(pose.headTilt),
    z: neckTop.z + 0.25 + Math.sin(pose.headNod) * 1.2,
  };

  // Female ponytail & flared skirt geometry
  const headYawLocal = pose.shoulderYaw * 0.55;
  const hairBackOff = rotY({ x: 0, y: -0.35, z: -0.88 }, headYawLocal);
  const hairBack: V3 = { x: head.x + hairBackOff.x, y: head.y + hairBackOff.y, z: head.z + hairBackOff.z };
  const ponyRootOff = rotY({ x: 1.6, y: -0.1, z: -1.48 }, headYawLocal);
  const ponyRoot: V3 = { x: head.x + ponyRootOff.x, y: head.y + ponyRootOff.y, z: head.z + ponyRootOff.z };
  const sw = pose.hairSwing;
  const ponyMid: V3 = {
    x: ponyRoot.x + 2.05 + sw * 1.65,
    y: ponyRoot.y + 2.0 - Math.abs(sw) * 0.45,
    z: ponyRoot.z - 0.9,
  };
  const ponyEnd: V3 = {
    x: ponyMid.x + 1.55 + sw * 2.25,
    y: ponyMid.y + 2.6 - Math.abs(sw) * 0.85,
    z: ponyMid.z - 0.55,
  };

  const flare = 1.75 + pose.skirtFlare * 1.6;
  const skirtLOff = rotY({ x: -(st.hipW + flare), y: 4.2, z: 0.45 }, pose.hipYaw);
  const skirtROff = rotY({ x: st.hipW + flare, y: 4.2, z: 0.45 }, pose.hipYaw);

  // Apply 3D Y-spin then dramatic whole-body Z-roll (for freezes, dips, and acrobatic leans)
  const world = (p: V3): V3 => {
    const spun = rotY(p, pose.globalYaw);
    return Math.abs(pose.bodyRoll) > 0.001 ? rotZ(spun, pose.bodyRoll) : spun;
  };

  const W = {
    hip: world({ x: 0, y: 0, z: 0 }),
    nb: world(neckBase),
    head: world(head),
    sL: world(sL),
    sR: world(sR),
    hL: world(hL),
    hR: world(hR),
    eL: world(elbowL),
    eR: world(elbowR),
    wL: world(wristL),
    wR: world(wristR),
    kL: world(kneeL),
    kR: world(kneeR),
    aL: world(ankleL),
    aR: world(ankleR),
    tL: world(toeL),
    tR: world(toeR),
    hairBack: world(hairBack),
    ponyRoot: world(ponyRoot),
    ponyMid: world(ponyMid),
    ponyEnd: world(ponyEnd),
    skirtL: world(skirtLOff),
    skirtR: world(skirtROff),
  };

  // Test the projected toe and heel radii, including the perspective
  // change when a kick brings the shoe towards the viewer.
  const perspective = (p: V3) => 50 / (50 - p.z * 0.85);
  const sole = (ankle: V3, toe: V3) => Math.max(
    (ankle.y + THICK) * perspective(ankle),
    (toe.y + 0.86 * THICK) * perspective(toe)
  );
  const left = sole(W.aL, W.tL), right = sole(W.aR, W.tR);
  const hop = Math.max(0, pose.hop);
  const hipBaseY = GROUND_Y - Math.max(left, right) - hop * 0.92;
  const cx = COLS * 0.5 + pose.hipX * 0.9;

  const proj = (p: V3): Projected => {
    const k = perspective(p);
    return {
      x: cx + p.x * k,
      y: hipBaseY + p.y * k,
      z: p.z,
      k,
    };
  };

  const depthShade = (z: number): number => 0.82 + 0.22 * clamp01((z + 8) / 16);
  const items: DrawItem[] = [];

  const sphere = (p: Projected, r: number, col: Rgb) => {
    const rad = r * THICK * p.k;
    items.push({
      z: p.z,
      draw: (ctx) => {
        const df = depthShade(p.z);
        const gx = p.x + LIGHT.x * rad * 0.42;
        const gy = p.y + LIGHT.y * rad * 0.42;
        const g = ctx.createRadialGradient(gx, gy, rad * 0.08, p.x, p.y, rad);
        g.addColorStop(0, tone(col, 1.35 * df));
        g.addColorStop(0.58, tone(col, 0.98 * df));
        g.addColorStop(1, tone(col, 0.42 * df));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  };

  const capsule = (a: Projected, b: Projected, r1: number, r2: number, col: Rgb) => {
    const zMid = (a.z + b.z) * 0.5;
    items.push({
      z: zMid,
      draw: (ctx) => {
        const ra = r1 * THICK * a.k;
        const rb = r2 * THICK * b.k;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.01) {
          sphere(a, r1, col);
          return;
        }
        const nx = -dy / len;
        const ny = dx / len;
        const side = nx * LIGHT.x + ny * LIGHT.y >= 0 ? 1 : -1;
        const midX = (a.x + b.x) * 0.5;
        const midY = (a.y + b.y) * 0.5;
        const rMid = (ra + rb) * 0.5;
        const df = depthShade(zMid);
        const g = ctx.createLinearGradient(
          midX + nx * side * rMid,
          midY + ny * side * rMid,
          midX - nx * side * rMid,
          midY - ny * side * rMid
        );
        g.addColorStop(0, tone(col, 1.32 * df));
        g.addColorStop(0.52, tone(col, 0.98 * df));
        g.addColorStop(1, tone(col, 0.4 * df));

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.x + nx * ra, a.y + ny * ra);
        ctx.lineTo(b.x + nx * rb, b.y + ny * rb);
        ctx.arc(b.x, b.y, rb, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
        ctx.lineTo(a.x - nx * ra, a.y - ny * ra);
        ctx.arc(a.x, a.y, ra, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
        ctx.closePath();
        ctx.fill();
      },
    });
  };

  const P = {
    hip: proj(W.hip),
    nb: proj(W.nb),
    head: proj(W.head),
    sL: proj(W.sL),
    sR: proj(W.sR),
    hL: proj(W.hL),
    hR: proj(W.hR),
    eL: proj(W.eL),
    eR: proj(W.eR),
    wL: proj(W.wL),
    wR: proj(W.wR),
    kL: proj(W.kL),
    kR: proj(W.kR),
    aL: proj(W.aL),
    aR: proj(W.aR),
    tL: proj(W.tL),
    tR: proj(W.tR),
    hairBack: proj(W.hairBack),
    ponyRoot: proj(W.ponyRoot),
    ponyMid: proj(W.ponyMid),
    ponyEnd: proj(W.ponyEnd),
    skirtL: proj(W.skirtL),
    skirtR: proj(W.skirtR),
  };

  // Legs, seamless hip/knee joints & bright sneakers (plus glowing rave leg-warmers when styled)
  sphere(P.hip, st.torsoLow * 1.06, pal.body);
  sphere(P.hL, st.thigh * 0.96, pal.legs);
  sphere(P.hR, st.thigh * 0.96, pal.legs);
  capsule(P.hL, P.kL, st.thigh, st.thigh * 0.82, pal.legs);
  sphere(P.kL, st.thigh * 0.82, pal.legs);
  capsule(P.kL, P.aL, st.thigh * 0.82, st.legWarmers ? 1.22 : 0.94, st.legWarmers ? pal.accent : pal.legs);
  capsule(P.aL, P.tL, 1.0, 0.86, pal.accent);
  capsule(P.hR, P.kR, st.thigh, st.thigh * 0.82, pal.legs);
  sphere(P.kR, st.thigh * 0.82, pal.legs);
  capsule(P.kR, P.aR, st.thigh * 0.82, st.legWarmers ? 1.22 : 0.94, st.legWarmers ? pal.accent : pal.legs);
  capsule(P.aR, P.tR, 1.0, 0.86, pal.accent);

  // Torso
  capsule(P.hip, P.nb, st.torsoLow * 1.05, st.torsoHigh, pal.body);

  // Female flared skirt & sculpted hips
  if (st.skirt) {
    items.push({
      z: P.hip.z + 0.85,
      draw: (ctx) => {
        const df = depthShade(P.hip.z);
        const g = ctx.createLinearGradient(P.hL.x, P.hL.y - 1.5, P.skirtR.x, P.skirtR.y + 1.5);
        g.addColorStop(0, tone(pal.accent, 1.08 * df));
        g.addColorStop(0.45, tone(pal.skirt, 1.06 * df));
        g.addColorStop(1, tone(pal.body, 0.72 * df));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(P.hL.x - 0.4, P.hL.y - 1.0);
        ctx.lineTo(P.hR.x + 0.4, P.hR.y - 1.0);
        ctx.quadraticCurveTo(P.skirtR.x + 0.8, P.skirtR.y - 1.9, P.skirtR.x, P.skirtR.y);
        ctx.quadraticCurveTo((P.skirtL.x + P.skirtR.x) * 0.5, P.skirtR.y + 1.5, P.skirtL.x, P.skirtL.y);
        ctx.quadraticCurveTo(P.skirtL.x - 0.8, P.skirtL.y - 1.9, P.hL.x - 0.4, P.hL.y - 1.0);
        ctx.closePath();
        ctx.fill();
      },
    });
    sphere(P.hL, 1.68, pal.body);
    sphere(P.hR, 1.68, pal.body);
  }

  // Arms, seamless elbow joints & bright hands
  sphere(P.sL, st.armThick * 1.2, pal.arms);
  sphere(P.sR, st.armThick * 1.2, pal.arms);
  capsule(P.sL, P.eL, st.armThick * 1.04, st.armThick * 0.9, pal.arms);
  sphere(P.eL, st.armThick * 0.9, pal.arms);
  capsule(P.eL, P.wL, st.armThick * 0.9, st.armThick * 0.8, pal.arms);
  sphere(P.wL, 1.02, pal.head);
  capsule(P.sR, P.eR, st.armThick * 1.04, st.armThick * 0.9, pal.arms);
  sphere(P.eR, st.armThick * 0.9, pal.arms);
  capsule(P.eR, P.wR, st.armThick * 0.9, st.armThick * 0.8, pal.arms);
  sphere(P.wR, 1.02, pal.head);

  // Head + Hair (Ponytail / Afro / Twin Space Buns) + Visor or DJ Headphones
  sphere(P.head, st.headR, pal.head);
  if (st.ponytail) {
    sphere(P.hairBack, st.headR + 0.42, pal.hair);
    capsule(P.ponyRoot, P.ponyMid, 1.38, 1.12, pal.hair);
    capsule(P.ponyMid, P.ponyEnd, 1.12, 0.65, pal.hair);
  }

  const headYaw = pose.globalYaw + pose.shoulderYaw * 0.55;

  if (st.afro) {
    // Big funky volumetric afro crown with subtle bounce on the beat
    const afroCenter = proj(world({ x: head.x, y: head.y - 1.35, z: head.z - 0.55 }));
    const afroL = proj(world({ x: head.x - 1.65, y: head.y - 0.85, z: head.z - 0.4 }));
    const afroR = proj(world({ x: head.x + 1.65, y: head.y - 0.85, z: head.z - 0.4 }));
    sphere(afroCenter, st.headR * 1.48, pal.hair);
    sphere(afroL, st.headR * 0.95, pal.hair);
    sphere(afroR, st.headR * 0.95, pal.hair);
  }

  if (st.twinBuns) {
    // Playful rave twin space buns + bouncy pigtails on both sides of the head
    const bunLOff = rotY({ x: -2.25, y: -1.75, z: -0.25 }, headYawLocal);
    const bunROff = rotY({ x: 2.25, y: -1.75, z: -0.25 }, headYawLocal);
    const bunL = { x: head.x + bunLOff.x, y: head.y + bunLOff.y, z: head.z + bunLOff.z };
    const bunR = { x: head.x + bunROff.x, y: head.y + bunROff.y, z: head.z + bunROff.z };
    const tailL = {
      x: bunL.x - 0.95 + sw * 1.15,
      y: bunL.y + 2.35 - Math.abs(sw) * 0.45,
      z: bunL.z - 0.4,
    };
    const tailR = {
      x: bunR.x + 0.95 + sw * 1.15,
      y: bunR.y + 2.35 - Math.abs(sw) * 0.45,
      z: bunR.z - 0.4,
    };
    const pBunL = proj(world(bunL));
    const pBunR = proj(world(bunR));
    sphere(P.hairBack, st.headR + 0.3, pal.hair);
    sphere(pBunL, 1.42, pal.hair);
    sphere(pBunR, 1.42, pal.hair);
    capsule(pBunL, proj(world(tailL)), 1.0, 0.55, pal.hair);
    capsule(pBunR, proj(world(tailR)), 1.0, 0.55, pal.hair);
  }

  if (st.visor) {
    // Glowing retro-futuristic funk visor shades wrapping the front of the head
    const vL = proj(
      world({
        x: head.x + Math.cos(headYaw) * -1.85 + Math.sin(headYaw) * 1.95,
        y: head.y - 0.15,
        z: head.z - Math.sin(headYaw) * -1.85 + Math.cos(headYaw) * 1.95,
      })
    );
    const vR = proj(
      world({
        x: head.x + Math.cos(headYaw) * 1.85 + Math.sin(headYaw) * 1.95,
        y: head.y - 0.15,
        z: head.z - Math.sin(headYaw) * 1.85 + Math.cos(headYaw) * 1.95,
      })
    );
    capsule(vL, vR, 0.72, 0.72, pal.accent);
  } else {
    const cupL = proj(
      world({
        x: head.x + Math.cos(headYaw) * -(st.headR + 0.1),
        y: head.y + 0.15,
        z: head.z + Math.sin(headYaw) * (st.headR + 0.1),
      })
    );
    const cupR = proj(
      world({
        x: head.x + Math.cos(headYaw) * (st.headR + 0.1),
        y: head.y + 0.15,
        z: head.z - Math.sin(headYaw) * (st.headR + 0.1),
      })
    );
    sphere(cupL, 1.06, pal.accent);
    sphere(cupR, 1.06, pal.accent);
    items.push({
      z: P.head.z + 0.65,
      draw: (ctx) => {
        ctx.strokeStyle = tone(pal.accent, 1.22);
        ctx.lineWidth = 0.96;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cupL.x, cupL.y - 0.3);
        ctx.bezierCurveTo(cupL.x, P.head.y - 4.0, cupR.x, P.head.y - 4.0, cupR.x, cupR.y - 0.3);
        ctx.stroke();
      },
    });
  }

  items.sort((a, b) => a.z - b.z);
  const support = smooth(0.5 + (right - left) * 0.3);
  const shadowX = lerp(P.aL.x, P.aR.x, support) - COLS * 0.5;
  return { items, shadowX, hop };
}

// ─────────────── Reusable Glyph Cell Batch Buffer (zero per-frame GC) ───────────────

interface ActiveCell {
  px: number;
  py: number;
  glyph: string;
  color: string;
  alpha: number;
}

const activeCells: ActiveCell[] = [];

// ─────────────── Main Canvas Layer Entrypoint ───────────────

/**
 * Render one of the four dancers on its moving globe.
 */
export function renderAsciiGlobeDancer(
  ctx: CanvasRenderingContext2D,
  opts: GlobeDancerRenderOptions
): void {
  const rt = runtimes[opts.dancerId];
  if (!ensureBuffers(rt) || !rt.hi || !rt.hiCtx || !rt.loCtx) {
    return;
  }

  const {
    gender,
    globeCx,
    globeCy,
    globeRadius,
    canvasWidth,
    canvasHeight,
    dt,
    timeSec,
    grooveBpm,
    animate,
    globeVelU,
    globeVelV,
    collisionGlow,
    isDragging,
    glitchStrength,
    audioLevel,
    palette,
  } = opts;

  const isFeminine = gender === 'female' || gender === 'rave';
  const moves = getMovesForArchetype(gender);
  const style = getStyleForArchetype(gender);

  const audio = getReactiveAudioState(timeSec);
  const liveLevel = audio.isPlaying ? Math.max(audio.level, audioLevel) : audioLevel;
  const bass = audio.isPlaying ? audio.bass : 0;
  const mid = audio.isPlaying ? audio.mid : 0;
  const high = audio.isPlaying ? audio.high : 0;
  const stereoBias = audio.isPlaying ? (audio.right - audio.left) * 0.9 : 0;

  const beatHz = grooveBpm / 60;
  // Integrate tempo changes without rescaling all the elapsed music.
  if (animate) rt.musicBeat += dt * beatHz;
  const musicBeat = rt.musicBeat;

  if (animate) {
    const targetPlayBlend = audio.isPlaying ? 1 : 0;
    rt.playBlend += (targetPlayBlend - rt.playBlend) * (1 - Math.exp(-dt * 4.8));

    // Real-time bass transient detector for punchy kick hits
    rt.bassAvg += (bass - rt.bassAvg) * (1 - Math.exp(-dt * 4.8));
    const bassDelta = Math.max(0, bass - rt.bassAvg);
    const kickHit = clamp01(bassDelta * 5.4 + Math.max(0, bass - 0.54) * 1.25);
    rt.kickPulse = Math.max(kickHit, rt.kickPulse * Math.exp(-dt * 10.5));

    rt.smoothMid += (mid - rt.smoothMid) * (1 - Math.exp(-dt * 8.5));
    rt.smoothHigh += (high - rt.smoothHigh) * (1 - Math.exp(-dt * 11.0));
    rt.smoothStereo += (stereoBias - rt.smoothStereo) * (1 - Math.exp(-dt * 5.0));
    rt.flourishBoost *= Math.exp(-dt * 1.3);

    const targetInertia = Math.max(-0.26, Math.min(0.26, -globeVelU * 0.44));
    rt.smoothInertia += (targetInertia - rt.smoothInertia) * (1 - Math.exp(-dt * 7.5));

    const bar = Math.floor(musicBeat / MOVE_BEATS);
    if (bar !== rt.currentBar) {
      rt.currentBar = bar;
      rt.currentMoveIdx = rt.nextMoveIdx;
      const highEnergy = liveLevel > 0.5 || bass > 0.52 || rt.flourishBoost > 0.2;
      rt.nextMoveIdx = pickNextMove(rt, gender, bar + 1, highEnergy);
    }
  }

  // Fluid musical beat envelopes (smooth sinusoidal waves without jittery spikes):
  // - downbeat swells gently on beats 1, 2, 3, 4
  // - upbeat glides upward between beats
  // - backbeat arcs cleanly on beats 2 and 4
  const beatFrac = musicBeat - Math.floor(musicBeat);
  const downbeat = Math.pow(0.5 + 0.5 * Math.cos(beatFrac * Math.PI * 2), 1.35);
  const upbeat = Math.pow(0.5 - 0.5 * Math.cos(beatFrac * Math.PI * 2), 1.2);
  const backbeat = Math.pow(0.5 - 0.5 * Math.cos(musicBeat * Math.PI), 1.5);

  const danceAmp =
    0.96 +
    liveLevel * 0.3 +
    rt.smoothMid * 0.18 +
    rt.flourishBoost * 0.16;
  const kick = clamp01(rt.kickPulse * 0.72 + collisionGlow * 0.55);

  const localBeat = musicBeat - Math.floor(musicBeat / MOVE_BEATS) * MOVE_BEATS;
  const barProgress = localBeat / MOVE_BEATS;

  const rhythmCtx: RhythmCtx = {
    beat: musicBeat,
    u: barProgress,
    downbeat,
    upbeat,
    backbeat,
    amp: danceAmp,
    kick,
    high: rt.smoothHigh,
  };

  const curMove = moves[rt.currentMoveIdx] || moves[0];
  const nxtMove = moves[rt.nextMoveIdx] || moves[1];
  let musicPose = curMove(rhythmCtx);

  // Alternate a full solo with a four-count response. Leave spins and
  // the synchronized eight-count chorus their full duration.
  if (rt.currentBar % 2 === 1 && localBeat > 3 && !spins.has(curMove)) {
    const count = 4 * Math.floor(rt.currentBar / 2) + localBeat - 4;
    const steps = sampleSteps(count, { index: rt.id }, liveLevel, kick, beatHz);
    musicPose = blendPose(musicPose, globeFootwork(steps, style), smooth(localBeat - 3));
  }

  const blendStart = MOVE_BEATS - BLEND_BEATS;
  if (localBeat > blendStart) {
    const t = smooth((localBeat - blendStart) / BLEND_BEATS);
    const nextPose = nxtMove({ ...rhythmCtx, u: 0 });
    musicPose = blendPose(musicPose, nextPose, t);
  }

  const idleCtx: RhythmCtx = {
    ...rhythmCtx,
    beat: musicBeat * 0.55,
    amp: 0.76,
    kick: 0,
    high: 0,
  };
  const idlePose = idleGroovePose(idleCtx, isFeminine);
  // Keep 55% expressive dance alive even before pressing Play, and unleash 100% full energy with music!
  const effectivePlayMix = animate ? 0.55 + rt.playBlend * 0.45 : 1;
  const targetPose = blendPose(idlePose, musicPose, effectivePlayMix);

  targetPose.hipX += rt.smoothStereo * 0.65;
  if (collisionGlow > 0.08) {
    targetPose.hop += collisionGlow * 1.45;
    targetPose.hairSwing += collisionGlow * 0.9;
    targetPose.skirtFlare += collisionGlow * 0.6;
  }
  if (isDragging) {
    targetPose.hop += Math.max(0, -globeVelV * 1.4);
  }

  // Continuous low-pass pose damper: eliminates every jerky frame jump and adds silky body inertia
  let finalPose: Pose;
  if (!animate || !rt.smoothedPose) {
    finalPose = targetPose;
    rt.smoothedPose = targetPose;
  } else {
    const poseAlpha = 1 - Math.exp(-dt * 9.5);
    finalPose = blendPose(rt.smoothedPose, targetPose, poseAlpha);
    rt.smoothedPose = finalPose;
  }

  const { items, shadowX, hop } = buildFigure(finalPose, palette, style, rt.smoothInertia);

  // 1. Rasterize volumetric 3D figure at 3x supersampling
  const hiCtx = rt.hiCtx;
  hiCtx.setTransform(1, 0, 0, 1, 0, 0);
  hiCtx.clearRect(0, 0, COLS * SS, ROWS * SS);
  hiCtx.setTransform(SS, 0, 0, SS, 0, 0);
  for (let i = 0; i < items.length; i++) {
    items[i].draw(hiCtx);
  }

  // 2. Downsample cleanly to crisp ASCII grid
  const loCtx = rt.loCtx;
  loCtx.setTransform(1, 0, 0, 1, 0, 0);
  loCtx.clearRect(0, 0, COLS, ROWS);
  loCtx.imageSmoothingEnabled = true;
  loCtx.imageSmoothingQuality = 'high';
  loCtx.drawImage(rt.hi, 0, 0, COLS, ROWS);
  const data = loCtx.getImageData(0, 0, COLS, ROWS).data;

  // 3. Anchor feet directly onto the north pole of the globe
  const cell = dancerCell(globeRadius);
  const dancerW = COLS * cell;
  const footAnchorY = globeCy - globeRadius + globeRadius * 0.07;
  const originX = globeCx - dancerW * 0.5;
  const originY = footAnchorY - GROUND_Y * cell;

  ctx.save();

  // Soft rhythmic atmospheric glow behind the dancer
  const auraCx = globeCx + shadowX * cell * 0.6;
  const auraCy = footAnchorY - dancerW * 0.44;
  const auraR = dancerW * (0.54 + kick * 0.16);
  const [ar, ag, ab] = palette.accent;
  const aura = ctx.createRadialGradient(auraCx, auraCy, auraR * 0.08, auraCx, auraCy, auraR);
  aura.addColorStop(
    0,
    `rgba(${clamp255(ar)},${clamp255(ag)},${clamp255(ab)},${(0.22 + kick * 0.16 + liveLevel * 0.08).toFixed(3)})`
  );
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(auraCx, auraCy, auraR, 0, Math.PI * 2);
  ctx.fill();

  // Contact shadow hugging the top curvature of the globe
  ctx.globalCompositeOperation = 'source-over';
  const shadowScale = Math.max(0.38, 1 - hop * 0.11);
  ctx.fillStyle = 'rgba(8, 5, 12, 0.66)';
  ctx.beginPath();
  ctx.ellipse(
    globeCx + shadowX * cell * 0.55,
    footAnchorY + cell * 0.35,
    globeRadius * 0.32 * shadowScale,
    Math.max(2.5, globeRadius * 0.082 * shadowScale),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Collect visible ASCII cells for crisp 2-pass outline + glyph draw
  activeCells.length = 0;
  const tickGlitch = glitchStrength > 0.2 ? Math.floor(timeSec * 14) : 0;
  const boost = 1.18 + kick * 0.16 + downbeat * 0.08;

  for (let j = 0; j < ROWS; j++) {
    const py = originY + (j + 0.54) * cell;
    if (py < -cell || py > canvasHeight + cell) continue;

    let rowJitter = 0;
    if (glitchStrength > 0.2) {
      const s = Math.sin((j + tickGlitch * 17 + opts.dancerId * 29) * 23.13) * 43758.5453;
      const frac = s - Math.floor(s);
      if (frac > 0.88) {
        rowJitter = Math.round((frac - 0.94) * 46);
      }
    }

    for (let i = 0; i < COLS; i++) {
      const o = (j * COLS + i) * 4;
      const alphaByte = data[o + 3];
      if (alphaByte < 70) continue;

      const px = originX + (i + 0.5) * cell + rowJitter;
      if (px < -cell || px > canvasWidth + cell) continue;

      const a = alphaByte / 255;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      const rampIdx = Math.max(
        0,
        Math.min(RAMP.length - 1, Math.floor(Math.pow(lum, 0.8) * RAMP.length * 1.12))
      );

      activeCells.push({
        px,
        py,
        glyph: RAMP[rampIdx],
        color: `rgb(${clamp255(r * boost)},${clamp255(g * boost)},${clamp255(b * boost)})`,
        alpha: Math.min(1, a * 1.38),
      });
    }
  }

  const fontPx = Math.max(8, Math.round(cell * 1.72));
  ctx.font = `900 ${fontPx}px "JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const layerAlpha = ctx.globalAlpha;
  // Pass 1: Crisp dark silhouette halo under all glyphs
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.8, cell * 0.38);
  ctx.strokeStyle = 'rgba(10, 7, 14, 0.84)';
  for (let k = 0; k < activeCells.length; k++) {
    const c = activeCells[k];
    ctx.globalAlpha = layerAlpha * c.alpha * 0.92;
    ctx.strokeText(c.glyph, c.px, c.py);
  }

  // Pass 2: Sharp luminous ASCII glyphs on top
  for (let k = 0; k < activeCells.length; k++) {
    const c = activeCells[k];
    ctx.globalAlpha = layerAlpha * c.alpha;
    ctx.fillStyle = c.color;
    ctx.fillText(c.glyph, c.px, c.py);
  }

  ctx.restore();
}
