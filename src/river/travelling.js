import { floorHeight, boothX } from './booth.js';

// Metres, seconds and radians. Each lap advances a whole number of spans,
// keeping the low crossing midway between the piers even after a resize.
export const GAP = 7;
// Keep the train at line speed and let the camera travel alongside for
// another 110 bridge spans. Only the relative motion is retimed. The empty
// crossing under the bridge still lasts seven seconds.
const routeDuration = 38;
const extraDistance = 110 * 32;
const tau = 2 * Math.PI,
  angularSpeed = tau / routeDuration;
const stride = 32 * 32,
  cruise = 4,
  speed = 46.5;
const extraTime = extraDistance / speed;
export const LAP = routeDuration + extraTime;
export const STRIDE = stride + extraDistance;
const startRamp = 4,
  endRamp = 32 + extraTime,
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

// Outside the cabins the camera follows the viaduct. The keys specify the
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
const blend = (a, b, t) => a + (b - a) * t;
const boothAt = (i) => (i === 6 ? 7 * 20.25 - boothX : boothX + i * 20.25);
// Follow every carriage in order. Alternate banks, then round the inboard
// end of the mirrored rear cab to keep its collector behind the dancer.
const arc = 1.86;
const shots = [9.76];
for (let i = 1; i < 7; i++) shots.push(shots[i - 1] + arc + (i === 3 ? 1.44 : 0.756));
const finish = shots[6] + arc;
const turns = 3 * tau;
const entry = [boundary(8.35), [shots[0], -boothAt(0), 0]];
// Exit is on the braking ramp. Interpolate in wall time to keep the
// longitudinal acceleration continuous as the camera drops under the bridge.
const exit = [
  [trackingTime(finish), -boothAt(6), 0],
  [32 + extraTime, ...boundary(32).slice(1)],
];
export const shotStart = (i) => trackingTime(shots[i]);
const distanceToBooth = (i, mobile) => 5.02 + 0.31 * Math.cos(i * 1.72) + 0.78 * mobile;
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

    const approach = wait ? age - routeDuration : age;
    const acquire = smooth((approach + 5.6) / 4.9) * (1 - smooth((approach - 9) / 4));
    const behind = lead + offset(approach) - speed * approach;
    const follow = 5 * Math.log1p(Math.exp(behind / 5));
    const aim = Math.atan2(dx + follow, cameraZ);
    const delta = Math.atan2(Math.sin(aim - orbit), Math.cos(aim - orbit));
    const field = 38 + mobile * 2.6 + 7 * dive + 4 * top;
    let angle = orbit + delta * acquire + 0.235 * dive;
    let pitch =
      Math.atan2(2.15 - eye, Math.hypot(dx + follow * acquire, cameraZ)) * (0.73 - 0.47 * dive);
    let focus = 0,
      soloist = 0,
      fov = field,
      arcProgress = -1,
      lateral = 0,
      lensDistance,
      lensFocus;
    const framing = 3.21 + mobile * 0.45 + Math.max(0, 0.47 - aspect) * 3.25;
    const cameraHeight = floorHeight + 1.13;
    if (age >= shots[0] && age < finish) {
      while (soloist < 6 && age >= shots[soloist + 1]) soloist++;
      const i = soloist,
        side = i % 2 ? -1 : 1;
      const u = (age - shots[i]) / arc;
      const radius = distanceToBooth(i, mobile);
      if (u <= 1) {
        // Horizontal half-circle with a shallow rise at the end window.
        // Match tangent speed at both ends to the lateral tracking shot.
        arcProgress = u;
        const alpha = (Math.PI * (integral(u, 0, 0.18) - integral(u, 0.82, 1))) / 0.82;
        const angular = (Math.PI * (smooth(u / 0.18) - smooth((u - 0.82) / 0.18))) / (0.82 * arc);
        const wave = Math.sin(alpha),
          c = Math.cos(alpha);
        const turnSign = i === 6 ? -1 : 1;
        const radial = radius + 0.27 * wave * wave;
        lensDistance = radial;
        cameraX = trainX - boothAt(i) - side * turnSign * radial * wave + hand.x;
        cameraSpeed = speed - side * turnSign * angular * c * (radial + 0.54 * wave * wave);
        cameraZ = side * radial * c + hand.z;
        angle = -i * Math.PI - turnSign * alpha;
        eye = cameraHeight + hand.y + (0.16 + 0.075 * Math.cos(i)) * wave * wave;
        focus = 1;
      } else {
        const duration = shots[i + 1] - shots[i] - arc;
        const f = clamp((age - shots[i] - arc) / duration);
        const glide = smooth(f),
          pull = Math.sin(Math.PI * f) ** 2;
        const wide = i === 2;
        cameraX = trainX - blend(boothAt(i), boothAt(i + 1), glide) + hand.x;
        cameraSpeed = speed - ((boothAt(i + 1) - boothAt(i)) * 6 * f * (1 - f)) / duration;
        // A dolly out already widens the shot. Ease the lens continuously
        // between the two radii, even when the tracking target changes.
        lensDistance = blend(radius, distanceToBooth(i + 1, mobile), glide);
        lensFocus = 1 - (wide ? 0.9 : 0.34) * pull;
        cameraZ = -side * (lensDistance + (wide ? 15.7 : 6.25) * pull) + hand.z;
        eye = cameraHeight + hand.y + (wide ? 6.24 : 0.83) * pull;
        angle = -(i + 1) * Math.PI - side * 0.105 * Math.sin(tau * f) * pull;
        if (f > 0.5) soloist++;
        lateral = boothAt(soloist) - blend(boothAt(i), boothAt(i + 1), glide);
        focus = 1 - smooth(2 * Math.min(f, 1 - f));
      }
      pitch = -0.043 - 0.12 * (1 - focus);
    } else if (age < shots[0]) {
      const glide = smooth((age - 8.35) / (shots[0] - 8.35));
      if (age > 8.35) {
        const [x, v] = spline(entry, age);
        cameraX = trainX + x + hand.x;
        cameraSpeed = speed + v;
        cameraZ = blend(cameraZ, distanceToBooth(0, mobile) + hand.z, glide);
        eye = blend(eye, cameraHeight + hand.y, glide);
        angle = blend(angle, 0, glide);
        pitch = blend(pitch, -0.043, glide);
        focus = smooth((age - 9.16) / 0.6);
      }
    } else {
      soloist = 6;
      if (age < 32) {
        const [x, v] = spline(exit, elapsed);
        cameraX = trainX + x + hand.x;
        cameraSpeed = speed + v / rate;
      }
      const leave = smooth((age - finish) / 1.87);
      cameraZ = blend(-distanceToBooth(6, mobile) + hand.z, cameraZ, leave);
      eye = blend(cameraHeight + hand.y, eye, leave);
      pitch = blend(-0.043, pitch, leave);
      angle = blend(-Math.PI, angle, leave) - 2 * tau;
      focus = 1 - smooth((age - finish) / 0.73);
    }
    const distance = lensDistance ?? distanceToBooth(soloist, mobile);
    const fullLength = (360 / Math.PI) * Math.atan(framing / (2 * distance));
    fov = blend(field, fullLength, lensFocus ?? focus);
    angle += hand.yaw - turns * number + drag * aspect * 0.44 * Math.tan((field * Math.PI) / 360);
    pitch += hand.tilt;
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
      fov,
      arcProgress,
      focus,
      soloist,
      lateral,
      close: smooth((age - 9.2) / 0.54) * (1 - smooth((age - finish) / 0.86)),
      overpass: top,
    };
  };
}

// A coach can still be several metres off axis at the beginning of a shot.
// Limit that correction so picking up its dancer never reverses the pan.
export function followBooth(s, track, aspect, portrait, pan) {
  const dx = s.cameraX - s.trainX - track.x - s.lateral;
  const dz = s.cameraZ - track.z;
  const distance = Math.hypot(dx, dz);
  const span = 2 * Math.tan((s.fov * Math.PI) / 360);
  const panTo = Math.atan2(dx, dz) + span * aspect * (pan * 0.15 - portrait * 0.035);
  const error = Math.atan2(Math.sin(panTo - s.angle), Math.cos(panTo - s.angle));
  const limit = 0.092;
  const correction =
    Math.abs(error) < limit
      ? error
      : Math.sign(error) * (limit + 0.07 * Math.tanh((Math.abs(error) - limit) / 0.07));
  const centre = floorHeight + 0.9 + 0.075 * (track.y - floorHeight - 1.08);
  const screenY = 0.448 + portrait * 0.064;
  const rise = Math.atan2(centre - s.eye, distance) - Math.atan((s.horizon - screenY) * span);
  return { yaw: s.angle + s.focus * correction, pitch: blend(s.pitch, rise, s.focus) };
}
