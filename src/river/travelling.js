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

// Two travelling portraits in a continuous orbit. The keys specify the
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
  [16, -41.8, -12.1],
  [19.25, -85.35, -10.9],
  [21.3, -96.8, -0.82],
  [24, -98.4, -0.54],
  [26, -100, -1.02],
  boundary(27.5),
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
  [18, 9, 3],
  [19, 10.5, -1],
  [21.35, 4.91, -0.32],
  [22.75, 4.79, 0.25],
  [24.1, 6.42, 2.24],
  [26, 18.55, 7.8],
  [28, 30, 1.1],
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
  [18.55, -1.93, -0.15],
  [21.35, -2.355, -0.044],
  [23, -2.331, -0.022],
  [24, -2.399, -0.14],
  [25, -2.595, -0.205],
  [26.6, -2.85, -0.179],
  [28, -3.153, -0.226],
  [29, -3.38, -0.228],
];
const tiltKeys = [
  [7, -0.043, -0.021],
  [8.65, -0.084, -0.014],
  [10.65, -0.044, 0.003],
  [12.4, -0.072, -0.037],
  [15.9, -0.205, -0.002],
  [19.15, -0.098, 0.041],
  [21.6, 0.01, 0.025],
  [22.75, 0.023, -0.006],
  [25, -0.02, -0.015],
  [27, -0.029, 0.001],
  [28, -0.028, 0],
];
const blend = (a, b, t) => a + (b - a) * t;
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
    let cameraX = start + offset(age) + dx + hand.x;
    let cameraZ = radius * Math.cos(orbit) + hand.z;
    let cameraSpeed =
      cruise +
      gain * (smooth((age - A) / (B - A)) - smooth((age - C) / (D - C))) -
      longitudinal * Math.cos(orbit) * turn;
    let eye = 3.55 + 10.1 * top - 9.32 * dive + 0.32 * Math.sin(phase * 2) + hand.y;

    const front = smooth((age - 8.38) / 2.15) * (1 - smooth((age - 13.32) / 2.51));
    const rear = smooth((age - 18.01) / 3.04) * (1 - smooth((age - 24.7) / 2.92));
    const close = front + rear;
    if (age > 8.35 && age < 27.5) {
      const [x, v] = spline(track, age);
      cameraX = trainX + x + hand.x;
      cameraSpeed = speed + v;
    }
    const a = age < 16;
    const pass = a
      ? smooth((age - 7) / 1.52) * (1 - smooth((age - 13.97) / 1.9))
      : smooth((age - 18) / 1.3) * (1 - smooth((age - 25.75) / 2.04));
    if (pass) {
      cameraZ = blend(
        cameraZ,
        (a ? 1 : -1) * (spline(a ? nearKeys : farKeys, age)[0] + mobile * 1.22) + hand.z,
        pass
      );
    }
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
    let angle =
      orbit +
      delta * acquire +
      0.235 * dive -
      tau * number +
      hand.yaw +
      drag * aspect * 0.44 * Math.tan((field * Math.PI) / 360);
    const distance = Math.hypot(dx + follow * acquire, cameraZ);
    const key = smooth((age - 7) / 1.32) * (1 - smooth((age - 26.32) / 1.59));
    const yaw = orbit + delta * acquire;
    const panAt = (t) => {
      const side = 0.113 * smooth((t - 9.61) / 2.16) * (1 - smooth((t - 12.31) / 2.81));
      const far = -0.11 * smooth((t - 18) / 3.45) * (1 - smooth((t - 24.65) / 3.22));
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
    const aimDistance = Math.hypot(cameraX - trainX + (a ? 11.2 : 92.2), cameraZ);
    eye = blend(eye, 5.147 - Math.tan(pitch) * aimDistance + hand.y, close);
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
      // Ease into a longer lens for the two portraits without touching the rail path.
      fov: field - front * (3.4 - mobile * 1.8) - rear * (6.85 - mobile * 2.5),
      close,
      overpass: top,
    };
  };
}
