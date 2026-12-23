const { sin, cos, PI } = Math;
const tau = 2 * PI;
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;

export function musicalCue(music) {
  if (!music || !music.playing || !(music.confidence > 0)) {
    return {
      active: false,
      phase: 'groove',
      confidence: 0,
      bounceScale: 1,
      swayScale: 1,
      armScale: 1,
      jumpScale: 1,
      buildProgress: 0,
      dropImpact: 0,
      chamber: 0,
      surge: 0,
    };
  }
  const conf = clamp(music.confidence, 0, 1);
  const phase = music.phase ?? 'groove';
  const buildProgress =
    phase === 'build'
      ? music.timeToDrop != null
        ? clamp(1 - (music.timeToDrop - 0.2) / 1.8, 0, 1)
        : clamp(0.35 + 0.55 * (music.energy || 0), 0, 1)
      : 0;
  const dropImpact = clamp(
    music.dropPulse || (phase === 'drop' ? Math.exp(-(music.dropAge || 0) / 1.6) : 0),
    0,
    1
  );
  let bounceScale = 1;
  let swayScale = 1;
  let armScale = 1;
  let jumpScale = 1;
  let chamber = 0;
  let surge = 0.22 * dropImpact * conf;
  if (phase === 'breakdown') {
    bounceScale = lerp(1, 0.42, conf);
    armScale = lerp(1, 0.68, conf);
    swayScale = lerp(1, 1.07, conf);
    jumpScale = 1 - conf;
    chamber = 0.88 * conf;
    surge = 0;
  } else if (phase === 'build') {
    bounceScale = lerp(1, 0.62 + 0.36 * buildProgress, conf);
    armScale = lerp(1, 0.82 + 0.24 * buildProgress, conf);
    swayScale = lerp(1, 0.86 + 0.14 * buildProgress, conf);
    jumpScale = 1 - conf;
    chamber = 0.18 * (1 - buildProgress) * conf;
    surge = 0.38 * buildProgress * conf;
  } else if (phase === 'drop') {
    bounceScale = 1 + 0.22 * dropImpact * conf;
    armScale = 1 + 0.16 * dropImpact * conf;
    swayScale = 1 + 0.08 * dropImpact * conf;
    jumpScale = 1;
    chamber = 0;
    surge = clamp((0.55 + 0.45 * dropImpact) * conf, 0, 1);
  }
  return {
    active: true,
    phase,
    confidence: conf,
    bounceScale,
    swayScale,
    armScale,
    jumpScale,
    buildProgress,
    dropImpact,
    chamber,
    surge,
  };
}

// Shoulder lift, sweep, elbow flexion and humeral twist (radians).
// Guide the elbow around the body on the way from the hip to the hair.
const loose = [0.26, 0.19, 0.38, -0.31];
const waist = [0.68, -0.37, 1.32, -1.04];
const belt = [0.72, 0.48, 1.34, -0.69];
const scoop = [0.49, 1.11, 0.79, 0.53];
const heart = [0.66, 0.92, 1.89, 0.24];
const curl = [0.42, 0.18, 1.73, 0.59];
const open = [1.06, 0.13, 0.64, 0.16];
const trace = [1.08, 1.14, 1.86, 1.09];
const hair = [1.72, 0.76, 2.08, 1.43];
const crown = [2.32, 0.43, 1.66, 1.42];
const arc = [1.61, 0.21, 1.31, 1.27];
const reach = [2.61, 0.53, 0.51, 0.94];
const fan = [1.96, 0.29, 0.48, 0.48];

// Each hand follows its own closed curve. The number of passes is integral
// even on the 11- and 13-bar takes, so the recorded and authored loops meet.
const solos = [
  {
    // Figure eight. Lead with the hip, let the hand trail past the cheek.
    lead: 1, interval: 2, lag: 0.09, width: 0.074, stagger: 0.015, sway: 0.101,
    turns: [0, 0, 0.16, 1.08, 2, 2.1, 3.03, 4, 4, 3.3, 3, 4, 4],
    cycles: 3, pulse: 0.055,
    arms: [
      [waist, belt, heart, hair, crown, hair, open, loose],
      [curl, loose, waist, waist, belt, loose, scoop, heart],
    ],
  },
  {
    // Close two-step, rolling shoulders and syncopated elbows.
    lead: -1, interval: 1, lag: -0.04, width: 0.077, stagger: -0.018, sway: 0.064,
    turns: [0, -0.91, -1.92, -2.16, -3, -4, -4, -4.91, -4.16, -4, -3.22, -4, -4],
    cycles: 4, pulse: 0.15,
    arms: [
      [curl, heart, trace, curl, scoop, loose, open, curl],
      [scoop, belt, loose, curl, trace, arc, curl, heart],
    ],
  },
  {
    // A long body roll under one raised arm.
    lead: -1, interval: 2, lag: 0.14, width: 0.069, stagger: -0.022, sway: 0.085,
    turns: [0, -0.8, 0, 0, 0.91, 1.85, 2.09, 2.98, 4, 4, 3.22, 3.8, 4, 4],
    cycles: 3, pulse: 0.052,
    arms: [
      [belt, waist, waist, loose, scoop, curl, heart, belt],
      [hair, crown, reach, arc, trace, heart, curl, hair],
    ],
  },
  {
    // One arm unfurls overhead while the other folds back in.
    lead: 1, interval: 1, lag: 0.06, width: 0.067, stagger: 0.012, sway: 0.057,
    turns: [0, 0.86, 1.98, 2.82, 3.92, 4, 4, 3.17, 2, 1.06, 0],
    cycles: 3, pulse: 0.087,
    arms: [
      [fan, reach, crown, trace, scoop, open, arc, hair],
      [heart, arc, fan, reach, crown, hair, curl, loose],
    ],
  },
  {
    // A deeper bass bounce, rocking diagonally between the feet.
    lead: 1, interval: 1, lag: 0.12, width: 0.080, stagger: -0.024, sway: 0.072,
    turns: [0, -1.1, -2, -2.94, -4, -4.64, -4, -4, -4.91, -5.95, -5, -4],
    cycles: 4, pulse: 0.17,
    arms: [
      [heart, scoop, belt, waist, open, arc, trace, curl],
      [waist, curl, trace, curl, heart, scoop, loose, belt],
    ],
  },
  {
    // Wide, slowly unwinding spiral with a loose trailing wrist.
    lead: -1, interval: 2, lag: -0.08, width: 0.072, stagger: 0.021, sway: 0.092,
    turns: [0, 0.18, 1, 1.85, 2.06, 3.1, 4, 4, 3.1, 3.93, 4, 4.87, 4],
    cycles: 2, pulse: 0.074,
    arms: [
      [open, fan, arc, hair, trace, belt, loose, scoop, open, arc],
      [trace, heart, scoop, open, fan, reach, crown, arc, open, curl],
    ],
  },
  {
    // The full rig overrides the second arm with a prop. The lightweight
    // rig keeps that hand low and loose.
    lead: 1, interval: 2, lag: 0.18, width: 0.069, stagger: 0.026, sway: 0.082,
    turns: [0, -0.92, -1.9, -3.02, -4, -4, -4, -3.24, -3, -3.94, -4, -4],
    cycles: 2, pulse: 0.048,
    arms: [
      [waist, loose, scoop, curl, trace, hair, hair, arc, open, belt],
      [loose, belt, waist, loose, loose, scoop, belt, loose],
    ],
  },
];

// A uniform cubic B-spline carries velocity and acceleration through each
// control point. Time comes from the audio clock, including after a seek.
function armAt(arm, keys, progress, pulse, phase) {
  const n = keys.length;
  const t = (progress - Math.floor(progress)) * n;
  const i = Math.floor(t), f = t - i;
  const a = keys[(i + n - 1) % n], b = keys[i % n];
  const c = keys[(i + 1) % n], d = keys[(i + 2) % n];
  const wa = (1 - f) ** 3 / 6, wd = f ** 3 / 6;
  const wb = (4 - 6 * f ** 2 + 3 * f ** 3) / 6, wc = 1 - wa - wb - wd;
  const angle = (j) => wa * a[j] + wb * b[j] + wc * c[j] + wd * d[j];
  arm.lift = angle(0) + pulse * sin(phase);
  arm.sweep = angle(1) + pulse * cos(phase - 0.42);
  arm.bend = angle(2) + pulse * sin(phase - 1.04);
  arm.twist = angle(3) + 0.13 * cos(phase - 1.31);
  arm.wrist = 0.56 * sin(phase - 1.63) + 0.41 * cos(tau * progress);
}

// Quarter-turn marks at bar lines. Keep the extra winding on either side
// of the loop so an ankle can plan its next landing across the seam.
function facing(solo, beat) {
  const keys = solo.turns;
  const bars = keys.length - 1;
  const bar = Math.floor(beat / 4);
  const lap = Math.floor(bar / bars);
  const i = bar - lap * bars;
  const u = beat / 4 - bar;
  const mix = u ** 3 * (10 + u * (6 * u - 15));
  return (keys[i] + mix * (keys[i + 1] - keys[i]) + lap * keys[bars]) * PI / 2;
}

// A turn is a series of short, alternating pivots. A foot moves only when
// the next bearing differs from the last. Between turns both soles stay down.
function step(foot, solo, time, side, heading, width) {
  const offset = side === solo.lead ? 0 : 1;
  const mark = 2 * Math.floor((time - offset) / 2) + offset;
  // Double support either side of the handover, even at a low frame rate.
  const u = Math.min(1, Math.max(0, (time - mark - 0.06) / 0.88));
  const a = facing(solo, mark - 0.5);
  const b = facing(solo, mark + 1.5);
  const turn = b - a;
  const twist = a + turn * u ** 3 * (10 + u * (6 * u - 15)) - heading;
  const lift = Math.min(1, Math.abs(turn)) * (u < 1 ? sin(PI * u) ** 2 : 0);
  const x = side * solo.width, z = side * solo.stagger;
  foot.yaw = 0.085 * side + twist;
  foot.x = (x * cos(twist) + z * sin(twist)) / width - 0.057 * sin(foot.yaw);
  foot.z = z * cos(twist) - x * sin(twist) - 0.057 * cos(foot.yaw);
  foot.y = 0.009 * lift;
  foot.pitch = 0.032 * lift;
}

export function roofDance(id, beats = 4 * (solos[id].turns.length - 1), width = 1) {
  const solo = solos[id];
  const pose = { feet: [{}, {}], arms: solo.arms.map(() => ({})), hipClearance: 0.3 };
  return (beat, energy, mood) => {
    const activeMood = mood && mood.active !== false ? mood : null;
    const bounceScale = activeMood ? activeMood.bounceScale ?? 1 : 1;
    const swayScale = activeMood ? activeMood.swayScale ?? 1 : 1;
    const armScale = activeMood ? activeMood.armScale ?? 1 : 1;
    const buildLift = activeMood ? activeMood.buildProgress ?? 0 : 0;
    const chamber = activeMood ? activeMood.chamber ?? 0 : 0;
    const t = beat - solo.lag;
    const count = t / solo.interval;
    const bar = PI * t / 2;
    const bass = 4 * bar;
    const cycle = beat / beats;
    const phrase = tau * solo.cycles * cycle + id * 0.71;
    const drift = sin(phrase + 0.43 * sin(tau * cycle));
    pose.heading = facing(solo, t);
    const lead = facing(solo, t + 0.39) - pose.heading;
    const rate = facing(solo, t + 0.65) - facing(solo, t - 0.65);
    const pivot = rate * rate / (0.25 + rate * rate);
    step(pose.feet[0], solo, t, 1, pose.heading, width);
    step(pose.feet[1], solo, t, -1, pose.heading, width);

    // Rock through a whole bar, changing to shorter transfers only during
    // a pivot. The raised side of the pelvis is over the supporting leg.
    const transfer = PI * count + (0.068 + 0.037 * drift) * sin(tau * count);
    const rock = -solo.lead * sin(transfer);
    const weight = rock + pivot * (-solo.lead * sin(PI * t) - rock);
    const roll = -solo.lead * cos(transfer);
    const follow = -solo.lead * sin(transfer - 0.61);
    const groove = 0.9 + 0.095 * drift + 0.055 * energy;
    const dip = cos(bass - 0.66);
    const arc = bar + id * 1.67 + 0.37 * drift;
    const sway = solo.sway * groove * (1 - 0.38 * pivot) * swayScale;
    pose.x = sway * weight + 0.013 * sin(arc) * (1 - pivot);
    pose.tilt = (0.095 + 0.022 * drift) * weight + 0.018 * roll;
    pose.sink = 0.036 + ((0.009 + 0.003 * energy) * (1 - weight ** 2)
      + (0.004 + 0.002 * energy) * dip) * bounceScale;
    for (let k = 0; k < solo.arms.length; k++) {
      const progress = cycle * solo.cycles + 0.053 * id + 0.033 * sin(tau * cycle + k * PI);
      const phase = 2 * bar - 0.71 + k * 2.68 + 0.44 * drift;
      armAt(pose.arms[k], solo.arms[k], progress, solo.pulse * groove * armScale, phase);
    }

    // The pelvis leads. Offset the ribcage, shoulders and head along the
    // same wave rather than rotating the whole figure around the feet.
    pose.nod = 0.035 * sin(2 * bar - 1.26) + 0.019 * sin(phrase);
    pose.shrug = 0.047 * follow;
    switch (id) {
      case 0:
        pose.z = 0.026 * sin(2 * bar - 0.43);
        pose.yaw = 0.29 * roll + 0.14 * drift;
        pose.turn = -0.19 * cos(bar + 0.46) + 0.18 * drift;
        pose.lean = 0.139 * follow;
        pose.pitch = 0.072 * sin(2 * bar - 1.44) + 0.03;
        break;
      case 1:
        pose.z = 0.026 * roll;
        pose.yaw = 0.14 * follow - 0.19 * drift;
        pose.turn = -0.15 * weight - 0.13 * drift;
        pose.lean = 0.087 * follow - 0.053 * sin(bar);
        pose.pitch = 0.073 + 0.053 * sin(2 * bar - 0.43);
        pose.shrug = 0.082 * sin(2 * bar + 0.31) + 0.024 * sin(bass - 0.84);
        break;
      case 2:
        pose.z = 0.042 * sin(bar + 0.69);
        pose.sink += 0.010 * (1 + cos(bar - 0.55)) * bounceScale;
        pose.yaw = 0.23 * roll - 0.25 * drift;
        pose.turn = -0.13 * follow - 0.21 * drift;
        pose.lean = 0.105 * follow;
        pose.pitch = 0.052 + 0.145 * sin(bar - 1.51);
        pose.nod = 0.076 * sin(bar - 2.43);
        break;
      case 3:
        pose.z = 0.029 * cos(bar);
        pose.yaw = 0.17 * roll + 0.23 * drift;
        pose.turn = 0.21 * sin(bar + 0.46) + 0.24 * drift;
        pose.lean = 0.113 * sin(bar - 1.15) + 0.04 * follow;
        pose.pitch = -0.025 + 0.047 * cos(bar - 0.89);
        break;
      case 4:
        pose.z = -0.027 * weight - 0.007 * dip;
        pose.sink += 0.009 + 0.004 * dip * bounceScale;
        pose.yaw = -0.22 * roll + 0.16 * drift;
        pose.turn = 0.19 * roll + 0.13 * drift;
        pose.lean = 0.104 * weight;
        pose.pitch = 0.09 + 0.066 * cos(2 * bar - 0.77) + 0.028 * sin(bass);
        pose.shrug = -0.086 * cos(2 * bar - 0.63);
        break;
      case 5:
        pose.z = -0.034 * roll;
        pose.yaw = 0.23 * weight + 0.27 * drift;
        pose.turn = 0.26 * cos(bar - 0.26) + 0.32 * drift;
        pose.lean = 0.151 * follow;
        pose.pitch = 0.094 * sin(bar - 1.54);
        pose.nod = 0.045 * cos(bar - 1.53) - 0.035;
        break;
      case 6:
        pose.z = 0.033 * roll;
        pose.yaw = -0.24 * follow + 0.17 * drift;
        pose.turn = 0.15 * roll + 0.19 * drift;
        pose.lean = 0.091 * follow + 0.045 * drift;
        pose.pitch = 0.019 + 0.065 * cos(bar - 0.77);
        break;
    }
    // A second, smaller orbit draws the crossing of a figure eight.
    pose.z += 0.015 * sin(2 * arc - 0.48) - 0.012;
    pose.yaw = groove * (pose.yaw + 0.078 * cos(arc)) * (1 - 0.36 * pivot) - 0.25 * lead;
    pose.turn += 0.69 * lead;
    pose.lean = 0.63 * pose.lean + 0.022 * sin(arc - 0.74);
    if (activeMood) {
      if (chamber) {
        const soften = 1 - 0.22 * chamber;
        pose.nod *= soften;
        pose.lean *= soften;
      }
      if (buildLift) pose.pitch += 0.028 * buildLift;
    }
    pose.capture = 0.42 + 0.14 * cos(phrase + 0.63);
    return pose;
  };
}
