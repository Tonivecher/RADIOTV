import { floorHeight } from './booth.js';

// Metres, seconds and radians. Each lap advances a whole number of spans,
// keeping the low crossing midway between the piers even after a resize.
export const GAP = 7;
// Keep the train at line speed and let the camera travel alongside for
// another 24 bridge spans. Only the relative motion is retimed. The empty
// crossing under the bridge still lasts seven seconds.
const routeDuration = 38;
const extraDistance = 24 * 32;
const tau = 2 * Math.PI,
  angularSpeed = tau / routeDuration;
const stride = 32 * 32,
  cruise = 4,
  speed = 46.5;
const extraTime = extraDistance / speed;
export const LAP = routeDuration + extraTime;
export const STRIDE = stride + extraDistance;
const startRamp = 4,
  endRamp = 30 + extraTime,
  ramp = 4;
const anchor = startRamp + ramp / 2;
const pace = 1 - extraTime / (endRamp - startRamp - ramp);

// Convert shot cues on the constant-speed part of the track to seconds.
// The two ramps are outside every wheel-spark and helicopter cue.
export const trackingTime = (cue) => anchor + (cue - anchor) / pace;
const A = 1.4,
  B = 9.6,
  C = 25.9,
  D = 32.1;
const gain = (stride - cruise * routeDuration) / ((C + D - A - B) * 0.5);
const lead = 253,
  under = 3,
  longitudinal = 28;
const startX = -80 + under * cruise - longitudinal;
const clamp = (t) => Math.max(0, Math.min(t, 1));
const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
// Integral of a cubic velocity ramp. Position, velocity and acceleration are
// continuous even when one rendered frame straddles the end of a pass.
function integral(t, a, b) {
  if (t <= a) return 0;
  if (t >= b) return t - (a + b) * 0.5;
  const q = (t - a) / (b - a);
  return (b - a) * q * q * q * (1 - 0.5 * q);
}
// A shoulder-mounted camera has a much slower body sway than a wrist tremor.
// Superpose smooth, incommensurate motions; never inject random offsets per frame.
export function operator(t) {
  const s = Math.sin,
    c = Math.cos;
  return {
    x: 0.046 * s(0.86 * t) + 0.014 * c(2.42 * t + 0.43),
    y: 0.049 * s(1.09 * t + 0.3) + 0.014 * s(2.61 * t + 1.3) + 0.0032 * c(5.41 * t),
    z: 0.095 * c(0.79 * t + 0.7) + 0.031 * s(1.85 * t),
    yaw: 0.00124 * s(1.36 * t + 0.7) + 0.00046 * c(2.93 * t) + 0.00013 * s(5.34 * t),
    tilt: 0.00116 * s(0.95 * t + 0.4) + 0.00038 * c(2.26 * t) + 0.00014 * s(4.93 * t + 0.9),
    roll: 0.00161 * s(0.73 * t - 0.48) + 0.00062 * s(1.76 * t) + 0.00018 * c(3.64 * t),
  };
}

// The travelling centre follows the cab, then lets the train gain ground
// so the return leg runs along the far side of the passing coaches.
function offset(t) {
  return cruise * t + gain * (integral(t, A, B) - integral(t, C, D));
}

// Three travelling portraits in a continuous orbit. The keys specify the
// along-track distance and relative velocity, so the lens can coast at a
// dancer's pace, then clear the wire before crossing the roof.
function spline(keys, t) {
  let i = 1;
  while (i < keys.length - 1 && t > keys[i][0]) i++;
  const [a, x, v] = keys[i - 1],
    [b, y, w] = keys[i];
  const h = b - a,
    u = clamp((t - a) / h);
  const p = h * (v + w) - 2 * (y - x),
    q = 3 * (y - x) - h * (2 * v + w);
  return [x + u * (h * v + u * (q + u * p)), v + (u * (2 * q + 3 * p * u)) / h];
}
function boundary(t) {
  const a = (t + under) * angularSpeed;
  const o = Math.PI / 2 - a + 0.24 * (1 - Math.cos(2 * a));
  const v = cruise + gain * (smooth((t - A) / (B - A)) - smooth((t - C) / (D - C)));
  return [
    t,
    lead + offset(t) - speed * t + longitudinal * Math.sin(o),
    v - speed - longitudinal * Math.cos(o) * angularSpeed * (1 - 0.48 * Math.sin(2 * a)),
  ];
}
const track = [
  boundary(8.35),
  [11.1, -13.6, -1.3],
  [12.35, -15.08, -1.43],
  [16, -42, -13.1],
  [19.42, -75.15, -3.1],
  [20.52, -76.92, -0.74],
  [21.72, -78.15, -2.02],
  [23.84, -96.55, -15.15],
  [25.68, -112.08, -0.89],
  [27.17, -112.89, -0.86],
  boundary(33),
];
const nearKeys = [
  [7, 23.6, 1.8],
  [8.25, 23.9, -4.75],
  [10.45, 7.27, -5.27],
  [11.52, 4.54, -0.54],
  [12.25, 4.23, -0.15],
  [13, 4.68, 2.4],
  [14.16, 7.96, 2.24],
  [16.1, 0, -6.7],
];
const farKeys = [
  [17.6, 8.15, 3.78],
  [18.4, 9.18, -0.95],
  [19.55, 5.79, -2.24],
  [20.37, 4.65, -0.39],
  [21.64, 5.29, 1.96],
  [23.76, 11.84, 0.04],
  [25.67, 5.5, -2.73],
  [26.65, 4.68, -0.06],
  [27.42, 5.31, 2.67],
  [29.1, 21.63, 9.1],
  [30.52, 26.4, -0.4],
];
// Independent pan and tilt prevent a whip when the camera crosses a corner.
const panKeys = [
  [6, 1.22, -0.25],
  [7, 0.914, -0.352],
  [8.35, 0.377, -0.384],
  [9.4, 0.052, -0.235],
  [10, -0.091, -0.283],
  [11, -0.418, -0.345],
  [12.2, -0.767, -0.21],
  [13.2, -0.922, -0.162],
  [14.55, -1.233, -0.26],
  [16, -1.571, -0.172],
  [17.55, -1.84, -0.206],
  [19, -2.155, -0.16],
  [20.42, -2.309, -0.037],
  [21.67, -2.328, -0.044],
  [23.68, -2.608, -0.2],
  [25.54, -2.968, -0.154],
  [26.8, -3.117, -0.099],
  [28, -3.225, -0.119],
  [29, -3.38, -0.228],
  [30.74, -3.8, -0.224],
];
const tiltKeys = [
  [7, -0.043, -0.021],
  [8.65, -0.084, -0.014],
  [10.65, -0.044, 0.003],
  [12.4, -0.072, -0.037],
  [15.9, -0.205, -0.002],
  [19.29, -0.088, 0.041],
  [20.95, -0.026, 0.023],
  [22.8, -0.052, -0.043],
  [24, -0.084, 0.008],
  [25.9, -0.029, 0.028],
  [27, -0.018, -0.01],
  [28, -0.022, 0.001],
  [30.74, -0.004, 0.012],
];
const blend = (a, b, t) => a + (b - a) * t;
export function sequence() {
  const opening = trackingTime(7.24);
  return (t, aspect, drag = 0, ambient = t) => {
    const clock = t + opening;
    const number = Math.floor(clock / LAP);
    const elapsed = clock - number * LAP;
    const wait = elapsed >= LAP - GAP ? LAP - elapsed : 0;
    const lag =
      (1 - pace) *
      (integral(elapsed, startRamp, startRamp + ramp) - integral(elapsed, endRamp - ramp, endRamp));
    const rate =
      1 -
      (1 - pace) *
        (smooth((elapsed - startRamp) / ramp) - smooth((elapsed - endRamp + ramp) / ramp));
    const age = elapsed - lag;
    const mobile = 1 - smooth((aspect - 0.5) / 0.56);
    const hand = operator(ambient);
    const start = startX + number * STRIDE + speed * lag;
    const trainX = start - lead + speed * age;
    const phase = (age + under) * angularSpeed;
    // Slow down along the flanks, with a continuous tangent on both crossings.
    const orbit = Math.PI / 2 - phase + 0.24 * (1 - Math.cos(2 * phase));
    const turn = angularSpeed * (1 - 0.48 * Math.sin(2 * phase));
    const top = ((1 - Math.cos(phase)) * 0.5) ** 4;
    const dive = Math.exp(-11.8 * (1 - Math.cos(phase)));
    const radius = 27.5 + 6.5 * top + 5.5 * dive + 3.2 * Math.sin(phase + 2.4) + mobile * 3;
    const dx = longitudinal * Math.sin(orbit);
    let cameraX = start + offset(age) + dx + hand.x;
    let cameraZ = radius * Math.cos(orbit) + hand.z;
    let cameraSpeed =
      cruise +
      gain * (smooth((age - A) / (B - A)) - smooth((age - C) / (D - C))) -
      longitudinal * Math.cos(orbit) * turn;
    let eye = 3.55 + 10.1 * top - 9.32 * dive + 0.32 * Math.sin(phase * 2) + hand.y;

    const front = smooth((age - 8.38) / 2.15) * (1 - smooth((age - 13.32) / 2.51));
    const rear = smooth((age - 17.73) / 2.14) * (1 - smooth((age - 21.71) / 2.15));
    const tail = smooth((age - 23.86) / 1.95) * (1 - smooth((age - 27.53) / 1.94));
    const close = front + rear + tail;
    // Hold each dancer in a full-length shot. Let go of the previous
    // carriage before aiming at the next, even at the last, shorter crossing.
    const first = smooth((age - 9.28) / 1.42) * (1 - smooth((age - 12.83) / 1.4));
    const middle = smooth((age - 18.51) / 1.25) * (1 - smooth((age - 21.56) / 1.41));
    const last = smooth((age - 24.47) / 1.12) * (1 - smooth((age - 27.36) / 1.28));
    const focus = first + middle + last;
    const soloist = age < 16 ? 0 : age < 23.8 ? 3 : 5;
    const centre = 11.2 + soloist * 20.25;
    if (age > 8.35 && age < 33) {
      const [x, v] = spline(track, age);
      cameraX = trainX + x + hand.x;
      cameraSpeed = speed + v;
    }
    const a = age < 16;
    const pass = a
      ? smooth((age - 7) / 1.52) * (1 - smooth((age - 13.97) / 1.9))
      : smooth((age - 17.61) / 1.03) * (1 - smooth((age - 28.83) / 1.62));
    if (pass) {
      cameraZ = blend(
        cameraZ,
        (a ? 1 : -1) * (spline(a ? nearKeys : farKeys, age)[0] + mobile * 1.22) + hand.z,
        pass
      );
    }
    // Look past the travelling centre to find the approaching cab. Continue
    // the same sight line across the clock wrap, including the empty span.
    const approach = wait ? age - routeDuration : age;
    const acquire = smooth((approach + 5.6) / 4.9) * (1 - smooth((approach - 9) / 4));
    const behind = lead + offset(approach) - speed * approach;
    const follow = 5 * Math.log1p(Math.exp(behind / 5));
    const sightX = dx + follow;
    const aim = Math.atan2(sightX, cameraZ);
    const delta = Math.atan2(Math.sin(aim - orbit), Math.cos(aim - orbit));
    const field = 38 + mobile * 2.6 + 7 * dive + 4 * top;
    let angle =
      orbit +
      delta * acquire +
      0.235 * dive -
      tau * number +
      hand.yaw +
      drag * aspect * 0.44 * Math.tan((field * Math.PI) / 360);
    const distance = Math.hypot(dx + follow * acquire, cameraZ);
    const key = smooth((age - 7) / 1.32) * (1 - smooth((age - 28.12) / 2.44));
    const yaw = orbit + delta * acquire;
    const panAt = (t) => {
      const side = 0.113 * smooth((t - 9.61) / 2.16) * (1 - smooth((t - 12.31) / 2.81));
      const far = -0.073 * smooth((t - 18) / 2.75) * (1 - smooth((t - 21.65) / 3.68));
      return spline(panKeys, t)[0] + mobile * (side + far);
    };
    const lens =
      (panAt(age - 0.46) +
        4 * panAt(age - 0.23) +
        6 * panAt(age) +
        4 * panAt(age + 0.23) +
        panAt(age + 0.46)) /
      16;
    angle += key * (lens - yaw);
    const pitch =
      blend(
        Math.atan2(2.15 - eye, distance) * (0.73 - 0.47 * dive),
        spline(tiltKeys, age)[0],
        key
      ) + hand.tilt;
    const aimDistance = Math.hypot(cameraX - trainX + centre, cameraZ);
    // Vertical coverage at the booth in metres. Leave clear space for
    // raised arms, heels, and the two rows of controls on narrow screens.
    const framing = 2.95 + mobile * 0.58 + Math.max(0, 0.47 - aspect) * 4;
    const portraitFov = (360 / Math.PI) * Math.atan(framing / (2 * aimDistance));
    eye = blend(eye, 5.147 + 0.09 * focus - Math.tan(pitch) * aimDistance + hand.y, close);
    return {
      index: number % 3,
      number,
      visible: !wait,
      wait,
      age: elapsed,
      trainX,
      speed,
      cameraX,
      cameraSpeed: speed + (cameraSpeed - speed) * rate,
      cameraZ,
      eye,
      angle,
      pitch,
      horizon: 0.514 + 0.045 * mobile,
      roll: hand.roll + 0.005 * Math.sin(2 * phase),
      arrival: smooth(age / 1.26) * smooth((routeDuration - GAP - age) / 0.35),
      fov: blend(field - 4.4 * close, portraitFov, focus),
      focus,
      soloist,
      close,
      overpass: top,
    };
  };
}

// A coach can still be several metres off axis at the beginning of a shot.
// Limit that correction so picking up its dancer never reverses the pan.
export function followBooth(s, track, aspect, portrait, pan) {
  const dx = s.cameraX - s.trainX - track.x;
  const dz = s.cameraZ - track.z;
  const distance = Math.hypot(dx, dz);
  const span = 2 * Math.tan((s.fov * Math.PI) / 360);
  const panTo = Math.atan2(dx, dz) + span * aspect * (pan * 0.15 - portrait * 0.035);
  const error = Math.atan2(Math.sin(panTo - s.angle), Math.cos(panTo - s.angle));
  const limit = 0.13;
  const correction =
    Math.abs(error) < limit
      ? error
      : Math.sign(error) * (limit + 0.07 * Math.tanh((Math.abs(error) - limit) / 0.07));
  const centre = floorHeight + 0.9 + 0.12 * (track.y - floorHeight - 1.61);
  const screenY = 0.448 + portrait * 0.064;
  const rise = Math.atan2(centre - s.eye, distance) - Math.atan((s.horizon - screenY) * span);
  return { yaw: s.angle + s.focus * correction, pitch: blend(s.pitch, rise, s.focus) };
}
