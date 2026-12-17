// Metres, seconds and radians. Each lap advances a whole number of spans,
// keeping the low crossing midway between the piers even after a resize.
export const GAP = 7;
export const LAP = 38;
const tau = 2 * Math.PI,
  angularSpeed = tau / LAP;
const stride = 32 * 32,
  cruise = 4,
  speed = 46.5;
const A = 1.4,
  B = 9.6,
  C = 25.9,
  D = 32.1;
const gain = (stride - cruise * LAP) / ((C + D - A - B) * 0.5);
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

export function sequence() {
  const opening = 7.24;
  return (t, aspect, drag = 0, ambient = t) => {
    const clock = t + opening;
    const number = Math.floor(clock / LAP);
    const age = clock - number * LAP;
    const wait = age >= LAP - GAP ? LAP - age : 0;
    const mobile = 1 - smooth((aspect - 0.5) / 0.56);
    const hand = operator(ambient);
    const start = startX + number * stride;
    const trainX = start - lead + speed * age;
    const phase = (age + under) * angularSpeed;
    // Slow down along the flanks, with a continuous tangent on both crossings.
    const orbit = Math.PI / 2 - phase + 0.24 * (1 - Math.cos(2 * phase));
    const turn = angularSpeed * (1 - 0.48 * Math.sin(2 * phase));
    const top = ((1 - Math.cos(phase)) * 0.5) ** 4;
    const dive = Math.exp(-11.8 * (1 - Math.cos(phase)));
    const radius = 27.5 + 6.5 * top + 5.5 * dive + 3.2 * Math.sin(phase + 2.4) + mobile * 3;
    const dx = longitudinal * Math.sin(orbit);
    const cameraX = start + offset(age) + dx + hand.x;
    const cameraZ = radius * Math.cos(orbit) + hand.z;
    const cameraSpeed =
      cruise +
      gain * (smooth((age - A) / (B - A)) - smooth((age - C) / (D - C))) -
      longitudinal * Math.cos(orbit) * turn;
    const eye = 3.55 + 10.1 * top - 9.32 * dive + 0.32 * Math.sin(phase * 2) + hand.y;

    // Look past the travelling centre to find the approaching cab. Continue
    // the same sight line across the clock wrap, including the empty span.
    const approach = wait ? age - LAP : age;
    const acquire = smooth((approach + 5.6) / 4.9) * (1 - smooth((approach - 9) / 4));
    const behind = lead + offset(approach) - speed * approach;
    const follow = 5 * Math.log1p(Math.exp(behind / 5));
    const sightX = dx + follow;
    const aim = Math.atan2(sightX, cameraZ);
    const delta = Math.atan2(Math.sin(aim - orbit), Math.cos(aim - orbit));
    const field = 38 + mobile * 2.6 + 7 * dive + 4 * top;
    const angle =
      orbit +
      delta * acquire +
      0.235 * dive -
      tau * number +
      hand.yaw +
      drag * aspect * 0.44 * Math.tan((field * Math.PI) / 360);
    const distance = Math.hypot(dx + follow * acquire, cameraZ);
    const pitch = Math.atan2(2.15 - eye, distance) * (0.73 - 0.47 * dive) + hand.tilt;
    return {
      index: number % 3,
      number,
      visible: !wait,
      wait,
      age,
      trainX,
      speed,
      cameraX,
      cameraSpeed,
      cameraZ,
      eye,
      angle,
      pitch,
      horizon: 0.514 + 0.045 * mobile,
      roll: hand.roll + 0.005 * Math.sin(2 * phase),
      arrival: smooth(age / 1.26) * smooth((LAP - GAP - age) / 0.35),
      fov: field,
      overpass: top,
    };
  };
}
