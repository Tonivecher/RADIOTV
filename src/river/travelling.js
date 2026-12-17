// Distances in metres, angles in radians. A train crosses a moving field of
// view. The camera travels forward along the viaduct, including between trains.
export const GAP = 7;
const speed = 46.5,
  cruise = 3.45,
  tracking = 24.6;
const clamp = (t) => Math.max(0, Math.min(t, 1));
const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, f) => a + (b - a) * f;
const A = 1.55,
  B = 6.9,
  C = 8.55,
  D = 11.6;
const enter = (A + B) * 0.5,
  exit = (C + D) * 0.5;
const travel = (tracking - cruise) * (exit - enter);
const passTime = 7.04;
const headStart = (speed - cruise) * passTime - (tracking - cruise) * (passTime - enter);

// Integral of a cubic velocity ramp. Position, velocity and acceleration are
// continuous even when one rendered frame straddles the end of a pass.
function integral(t, a, b) {
  if (t <= a) return 0;
  if (t >= b) return t - (a + b) * 0.5;
  const q = (t - a) / (b - a);
  return (b - a) * q * q * q * (1 - 0.5 * q);
}
export function shot(aspect, length) {
  const mobile = 1 - smooth((aspect - 0.5) / 0.56);
  const field = 38 + mobile * 1.6;
  const k = 2 * Math.tan((field * Math.PI) / 360) * aspect;
  const z = lerp(25.9, 21.5, mobile);
  const far = Math.atan2(255, z + 2) - Math.atan(k * 0.285);
  const near = Math.min(far - 0.052, lerp(0.847, 1.14, mobile));
  const c = Math.cos(near),
    s = Math.sin(near);
  // Solve the horizontal perspective projection for the centre of the cab.
  function at(u, z) {
    const b = (u - 0.5) * k;
    return (z * (b * c - s)) / (c + b * s);
  }
  const cab = at(0.728 - 0.052 * mobile, z);
  const last = Math.max(at(1, z - 1.6), at(1, z + 1.6));
  const clear = (headStart + travel + length + last - cab) / (speed - cruise);
  return { field, far, near, z, cab, mobile, clear, k };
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

export function sequence(length) {
  const initial = passTime - 0.17;
  let age = initial,
    wait = 0,
    number = 0,
    prev = null,
    elapsed = 0;
  return (t, aspect, drag = 0, ambient = t) => {
    const view = shot(aspect, length);
    let delta = prev === null ? 0 : Math.max(0, t - prev);
    prev = t;
    elapsed += delta;
    // Preserve the phase on resize and carry frame overshoot across both events.
    if (wait > 0) {
      if (delta >= wait) {
        delta -= wait;
        wait = 0;
        number++;
        age = 0;
      } else {
        wait -= delta;
        delta = 0;
      }
    }
    if (wait === 0) {
      age += delta;
      while (age >= view.clear + GAP) {
        age -= view.clear + GAP;
        number++;
      }
      if (age >= view.clear) {
        wait = GAP - (age - view.clear);
        age = view.clear;
      }
    }
    const rest = wait > 0;
    const p = clamp(age / 7.42);
    const near = rest ? smooth(wait / GAP) : smooth(p * (0.73 + 0.27 * p));
    const advance = (tracking - cruise) * (integral(age, A, B) - integral(age, C, D));
    const cameraSpeed =
      cruise + (tracking - cruise) * (smooth((age - A) / (B - A)) - smooth((age - C) / (D - C)));
    const base = -118 + cruise * elapsed + number * travel;
    const hand = operator(ambient);
    const cameraX = base + advance + hand.x;
    const trainX = base + view.cab - headStart + (speed - cruise) * age;
    const angle = lerp(view.far, view.near, near) + hand.yaw + drag * view.k * 0.22;
    const cameraZ = view.z + 2.05 * (1 - near) + hand.z;
    const eye = lerp(4.12, 3.21, near) + 0.115 * Math.sin(ambient * 0.347) + hand.y;
    const horizon = lerp(0.487, 0.506, near) + view.mobile * 0.043 + hand.tilt;
    return {
      index: number % 3,
      number,
      visible: !rest,
      wait,
      age,
      trainX,
      speed,
      cameraX,
      cameraSpeed,
      cameraZ,
      eye,
      angle,
      horizon,
      roll: hand.roll,
      arrival: rest ? 0 : smooth(age / 1.26),
      fov: view.field,
      near,
      clear: view.clear,
    };
  };
}
