const { sin, cos, PI } = Math;
const tau = 2 * PI;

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
    lead: 1, interval: 2, lag: 0.09, width: 0.062, stagger: 0.048, travel: 0.014,
    turns: [0, 0, 0.16, 1.08, 2, 2.1, 3.03, 4, 4, 3.3, 3, 4, 4],
    cycles: 3, pulse: 0.055,
    arms: [
      [waist, belt, heart, hair, crown, hair, open, loose],
      [curl, loose, waist, waist, belt, loose, scoop, heart],
    ],
  },
  {
    // Close two-step, rolling shoulders and syncopated elbows.
    lead: -1, interval: 1, lag: -0.04, width: 0.066, stagger: -0.033, travel: 0.026,
    turns: [0, -0.91, -1.92, -2.16, -3, -4, -4, -4.91, -4.16, -4, -3.22, -4, -4],
    cycles: 4, pulse: 0.15,
    arms: [
      [curl, heart, trace, curl, scoop, loose, open, curl],
      [scoop, belt, loose, curl, trace, arc, curl, heart],
    ],
  },
  {
    // A long body roll under one raised arm.
    lead: -1, interval: 2, lag: 0.14, width: 0.058, stagger: -0.042, travel: 0.016,
    turns: [0, -0.8, 0, 0, 0.91, 1.85, 2.09, 2.98, 4, 4, 3.22, 3.8, 4, 4],
    cycles: 3, pulse: 0.052,
    arms: [
      [belt, waist, waist, loose, scoop, curl, heart, belt],
      [hair, crown, reach, arc, trace, heart, curl, hair],
    ],
  },
  {
    // One arm unfurls overhead while the other folds back in.
    lead: 1, interval: 1, lag: 0.06, width: 0.054, stagger: 0.041, travel: 0.019,
    turns: [0, 0.86, 1.98, 2.82, 3.92, 4, 4, 3.17, 2, 1.06, 0],
    cycles: 3, pulse: 0.087,
    arms: [
      [fan, reach, crown, trace, scoop, open, arc, hair],
      [heart, arc, fan, reach, crown, hair, curl, loose],
    ],
  },
  {
    // A deeper bass bounce, rocking diagonally between the feet.
    lead: 1, interval: 1, lag: 0.12, width: 0.069, stagger: -0.051, travel: 0.025,
    turns: [0, -1.1, -2, -2.94, -4, -4.64, -4, -4, -4.91, -5.95, -5, -4],
    cycles: 4, pulse: 0.17,
    arms: [
      [heart, scoop, belt, waist, open, arc, trace, curl],
      [waist, curl, trace, curl, heart, scoop, loose, belt],
    ],
  },
  {
    // Wide, slowly unwinding spiral with a loose trailing wrist.
    lead: -1, interval: 2, lag: -0.08, width: 0.061, stagger: 0.054, travel: 0.012,
    turns: [0, 0.18, 1, 1.85, 2.06, 3.1, 4, 4, 3.1, 3.93, 4, 4.87, 4],
    cycles: 2, pulse: 0.074,
    arms: [
      [open, fan, arc, hair, trace, belt, loose, scoop, open, arc],
      [trace, heart, scoop, open, fan, reach, crown, arc, open, curl],
    ],
  },
  {
    // Small circles, one free arm. The prop owns the other arm throughout.
    lead: 1, interval: 2, lag: 0.18, width: 0.057, stagger: 0.052, travel: 0.011,
    turns: [0, -0.92, -1.9, -3.02, -4, -4, -4, -3.24, -3, -3.94, -4, -4],
    cycles: 2, pulse: 0.048,
    arms: [[waist, loose, scoop, curl, trace, hair, hair, arc, open, belt]],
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

function step(foot, solo, count, side, heading, width) {
  const local = count - (side === solo.lead ? 0 : 1);
  const pair = Math.floor(local / 2);
  const t = Math.min(1, Math.max(0, (local - pair * 2 - 0.08) / 0.81));
  const lift = sin(PI * t) ** 4;
  // Only the unloaded shoe moves. Quick steps alternate open and closed
  // positions. Half-time dancers point a toe and return to the same mark.
  const quick = solo.interval === 1;
  const blend = t ** 3 * (10 + t * (6 * t - 15));
  const shift = quick ? solo.lead * (1 - 2 * (pair & 1)) * (2 * blend - 1) : side * lift;
  // Step around the supporting foot. Resolve its fixed floor position
  // back into the turning, slightly non-uniformly scaled model frame.
  const mark = (2 * pair + (side === solo.lead ? 0 : 1)) * solo.interval;
  const target = facing(solo, mark + (2 * blend - 0.5) * solo.interval);
  const twist = target - heading;
  const x = side * solo.width + solo.travel * shift;
  const z = side * solo.stagger + 0.019 * shift + 0.026 * lift;
  foot.yaw = 0.083 * side + 0.039 * shift + 0.05 * side * lift + twist;
  foot.x = (x * cos(twist) + z * sin(twist)) / width - 0.057 * sin(foot.yaw);
  foot.z = z * cos(twist) - x * sin(twist) - 0.057 * cos(foot.yaw);
  foot.y = (quick ? 0.023 : 0.009) * lift;
  foot.pitch = (quick ? 0.085 : 0.15) * lift;
}

export function roofDance(id, beats, width = 1) {
  const solo = solos[id];
  const pose = { feet: [{}, {}], arms: solo.arms.map(() => ({})), hipClearance: 0.3 };
  return (beat, energy) => {
    const count = (beat - solo.lag) / solo.interval;
    const bar = PI * (beat - solo.lag) / 2;
    const bass = 4 * bar;
    const cycle = beat / beats;
    const phrase = tau * solo.cycles * cycle + id * 0.71;
    const drift = sin(phrase + 0.43 * sin(tau * cycle));
    // Linger on the supporting hip, then release into the next step.
    // Every transfer still crosses centre at the original beat.
    const transfer = PI * count + (0.105 + 0.077 * drift) * sin(tau * count);
    const weight = -solo.lead * sin(transfer);
    const roll = -solo.lead * cos(transfer);
    const follow = -solo.lead * sin(transfer - 0.61);
    const groove = 0.9 + 0.11 * drift + 0.055 * energy;
    const dip = (1 + cos(bass - 0.32)) * 0.5;

    const t = beat - solo.lag;
    pose.heading = facing(solo, t);
    const lead = facing(solo, t + 0.39) - pose.heading;
    step(pose.feet[0], solo, count, 1, pose.heading, width);
    step(pose.feet[1], solo, count, -1, pose.heading, width);
    for (let k = 0; k < solo.arms.length; k++) {
      const progress = cycle * solo.cycles + 0.053 * id + 0.033 * sin(tau * cycle + k * PI);
      const phase = 2 * bar - 0.71 + k * 2.68 + 0.44 * drift;
      armAt(pose.arms[k], solo.arms[k], progress, solo.pulse * groove, phase);
    }

    // The pelvis leads. Offset the ribcage, shoulders and head along the
    // same wave rather than rotating the whole figure around the feet.
    pose.nod = 0.035 * sin(2 * bar - 1.26) + 0.019 * sin(phrase);
    pose.shrug = 0.047 * follow;
    switch (id) {
      case 0:
        pose.x = 0.127 * weight + 0.023 * drift;
        pose.z = 0.044 * sin(2 * bar - 0.43);
        pose.yaw = 0.29 * roll + 0.14 * drift;
        pose.tilt = -0.15 * weight;
        pose.sink = 0.054 + 0.019 * dip + 0.023 * roll ** 2;
        pose.turn = -0.19 * cos(bar + 0.46) + 0.18 * drift;
        pose.lean = 0.139 * follow;
        pose.pitch = 0.072 * sin(2 * bar - 1.44) + 0.03;
        break;
      case 1:
        pose.x = 0.071 * weight - 0.046 * sin(bar - 0.7);
        pose.z = 0.033 * roll;
        pose.yaw = 0.14 * follow - 0.19 * drift;
        pose.tilt = -0.08 * weight;
        pose.sink = 0.047 + 0.038 * dip + 0.011 * cos(2 * bar);
        pose.turn = -0.15 * weight - 0.13 * drift;
        pose.lean = 0.087 * follow - 0.053 * sin(bar);
        pose.pitch = 0.073 + 0.053 * sin(2 * bar - 0.43);
        pose.shrug = 0.082 * sin(2 * bar + 0.31) + 0.024 * sin(bass - 0.84);
        break;
      case 2:
        pose.x = 0.092 * weight - 0.027 * drift;
        pose.z = 0.061 * sin(bar + 0.69);
        pose.yaw = 0.23 * roll - 0.25 * drift;
        pose.tilt = -0.127 * follow;
        pose.sink = 0.075 + 0.032 * cos(bar) + 0.022 * dip;
        pose.turn = -0.13 * follow - 0.21 * drift;
        pose.lean = 0.105 * follow;
        pose.pitch = 0.052 + 0.145 * sin(bar - 1.51);
        pose.nod = 0.076 * sin(bar - 2.43);
        break;
      case 3:
        pose.x = 0.064 * weight + 0.064 * sin(bar - 0.7);
        pose.z = 0.029 * cos(bar);
        pose.yaw = 0.17 * roll + 0.23 * drift;
        pose.tilt = -0.094 * weight;
        pose.sink = 0.041 + 0.027 * dip + 0.013 * sin(bar);
        pose.turn = 0.21 * sin(bar + 0.46) + 0.24 * drift;
        pose.lean = 0.113 * sin(bar - 1.15) + 0.04 * follow;
        pose.pitch = -0.025 + 0.047 * cos(bar - 0.89);
        break;
      case 4:
        pose.x = 0.091 * weight + 0.039 * sin(bar - 0.7);
        pose.z = -0.046 * weight - 0.014 * dip;
        pose.yaw = -0.22 * roll + 0.16 * drift;
        pose.tilt = -0.103 * follow;
        pose.sink = 0.069 + 0.044 * dip + 0.021 * sin(bar);
        pose.turn = 0.19 * roll + 0.13 * drift;
        pose.lean = 0.104 * weight;
        pose.pitch = 0.09 + 0.066 * cos(2 * bar - 0.77) + 0.028 * sin(bass);
        pose.shrug = -0.086 * cos(2 * bar - 0.63);
        break;
      case 5:
        pose.x = 0.11 * weight + 0.027 * cos(phrase);
        pose.z = -0.045 * roll;
        pose.yaw = 0.23 * weight + 0.27 * drift;
        pose.tilt = -0.123 * weight;
        pose.sink = 0.055 + 0.021 * dip + 0.018 * sin(2 * bar);
        pose.turn = 0.26 * cos(bar - 0.26) + 0.32 * drift;
        pose.lean = 0.151 * follow;
        pose.pitch = 0.094 * sin(bar - 1.54);
        pose.nod = 0.045 * cos(bar - 1.53) - 0.035;
        break;
      case 6:
        pose.x = 0.094 * weight + 0.033 * drift;
        pose.z = 0.046 * roll;
        pose.yaw = -0.24 * follow + 0.17 * drift;
        pose.tilt = -0.107 * weight;
        pose.sink = 0.049 + 0.019 * dip + 0.017 * follow;
        pose.turn = 0.15 * roll + 0.19 * drift;
        pose.lean = 0.091 * follow + 0.045 * drift;
        pose.pitch = 0.019 + 0.065 * cos(bar - 0.77);
        break;
    }
    // A soft figure eight travels through the hips between bass accents.
    // The upper body anticipates a change of direction before the feet settle.
    const circle = bar + id * 1.67 + 0.37 * drift;
    const sweep = solo.interval === 2 ? 0.021 * weight + 0.024 * roll : 0.036 * sin(circle);
    pose.x = groove * (0.95 * pose.x + sweep);
    pose.z += 0.024 * sin(2 * circle - 0.48);
    pose.sink = 0.008 + 0.5 * pose.sink + 0.009 * cos(2 * circle);
    pose.yaw = groove * (pose.yaw + 0.124 * cos(circle)) - 0.36 * lead;
    pose.tilt += 0.035 * sin(circle + 0.73) - 0.028 * weight;
    pose.turn += 0.69 * lead;
    pose.lean += 0.038 * sin(circle - 0.74);
    pose.capture = 0.37 + 0.15 * cos(phrase + 0.63);
    return pose;
  };
}
