import { floorHeight, boothX, GLASS_BOUNDS } from './booth.js';

// Metres, seconds and radians. Each lap advances a whole number of spans,
// keeping the low crossing midway between the piers even after a resize.
export const GAP = 7;
// Keep the approach, underpass and seven-second interval on their original
// clock. Reserve extra whole spans only while the camera is alongside.
const routeDuration = 38;
const extraDistance = 110 * 32;
const filmingDistance = 54 * 32;
const tau = 2 * Math.PI,
  angularSpeed = tau / routeDuration;
const stride = 32 * 32,
  cruise = 4;
export const speed = 46.5;
const extraTime = extraDistance / speed;
const filmingTime = filmingDistance / speed;
export const LAP = routeDuration + extraTime + filmingTime;
export const STRIDE = stride + extraDistance + filmingDistance;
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
// The first and last carriage have current collectors. Leave both on the
// inboard side. The other five can be photographed from either end.
const pairs = [
  [1, 4],
  [2, 5],
  [1, 3],
  [2, 4],
  [3, 5],
  [1, 5],
];
const firstCue = 9.76,
  finish = 28;
const firstShot = trackingTime(firstCue),
  lastShot = trackingTime(finish) + filmingTime;
const turns = 3 * tau;
const entry = [boundary(8.35), [firstCue, -boothAt(0), 0]];
const exit = [
  [lastShot, -boothAt(6), 0],
  [32 + extraTime + filmingTime, ...boundary(32).slice(1)],
];
const width = 7 * 20.25;
const oscillate = (n, i) => Math.sin(2.4 * n + 3.68 * i + 0.7);

// Build only once per train, never per frame. A session keeps its first
// take across view switches. The same clock can be paused or replayed.
function itinerary(n) {
  const full = pairs[n % pairs.length];
  const short = [1, 2, 3, 4, 5].filter((i) => !full.includes(i));
  const shots = [];
  let halfTurns = 0;
  for (let i = 0; i < 7; i++) {
    const circle = full.includes(i);
    // Five signed half-turns, followed by one under the bridge.
    // The rear cab passes its pantograph on the inboard side.
    const direction = i === 6 || i === short[(n + 1) % 3] ? -1 : 1;
    const sweep = circle ? 2 : 1;
    const bank = halfTurns % 2 === 0 ? 1 : -1;
    const variation = oscillate(n, i);
    shots.push({
      bank,
      direction,
      sweep,
      yaw: -halfTurns * Math.PI,
      // The fixed dance mark faces the middle of a half-orbit. A full
      // orbit starts and ends at the front so both hand-offs stay readable.
      heading:
        (bank === 1 ? 0 : Math.PI) -
        direction * (circle ? 0.14 * variation : Math.PI / 2 + 0.09 * variation),
      duration: sweep * (7.16 + 0.43 * variation),
      radius: 7.72 + 0.34 * variation,
      lift: 0.08 + 0.38 * Math.cos(1.92 * i + 2.013 * n),
      height: 5.38 + 0.17 * Math.sin(n * 1.68 - i * 1.29),
      variation,
    });
    halfTurns += direction * sweep;
  }
  // Shoot the skyline from both shores, with at least one local transfer
  // between the two establishing shots. Rotate independently of livery.
  const cuts = [];
  for (let a = 0; a < 3; a++)
    for (let b = Math.max(3, a + 2); b < 6; b++) {
      if (shots[a + 1].bank !== shots[b + 1].bank) cuts.push([a, b]);
    }
  const [early, late] = cuts[(n + Math.floor(n / 3)) % cuts.length];
  let travel = 0,
    dance = 0;
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const wide = i === early || i === late;
    const high = wide && (i === late) === ((n + Math.floor(n / 5)) % 2 === 0);
    shot.reveal = wide ? (high ? 'high' : 'low') : null;
    shot.transfer =
      i === 6 ? 0 : wide ? 18.1 + 0.83 * shot.variation : 3.47 + 0.28 * shot.variation;
    travel += shot.transfer;
    dance += shot.duration;
  }
  const scale = (lastShot - firstShot - travel) / dance;
  let time = firstShot;
  for (const shot of shots) {
    shot.start = time;
    shot.duration *= scale;
    time += shot.duration;
    shot.end = time;
    time += shot.transfer;
  }
  const bridge = shots[Math.floor(n / 2) % 2 ? late : early];
  return { shots, flyby: bridge.end + bridge.transfer * 0.5 };
}

const radiusOf = (shot, mobile) => shot.radius + 2.08 * mobile;
const ease = (t) => t * t * t * (10 + t * (-15 + 6 * t));
const derivative = (t) => 30 * t * t * (1 - t) * (1 - t);

// A near broadside on desktop; on a phone move beyond the cab and
// look down the track. Both buffers fit without crossing the quays.
function panorama(i, shot, f, aspect, baseX, velocity, radius, dRadius) {
  const high = shot.reveal === 'high';
  const narrow = clamp((1.28 - aspect) / 0.89);
  const diagonal = smooth((1.66 - aspect) / 1.16);
  const end = i < 3 ? 1 : -1;
  const z =
    119 -
    13 * smooth((aspect - 1.6) / 0.87) +
    10 * smooth((1.6 - aspect) / 0.38) -
    86 * narrow ** 1.45;
  const driftRate = blend(high ? 88 : 63, 19, diagonal);
  const skew =
    end * (blend((high ? 58 : 19) + shot.variation * 12, 152, diagonal) + (f - 0.5) * driftRate);
  const altitude =
    blend(high ? 43 : 15.5, high ? 92 : 71, diagonal) +
    5 * shot.variation +
    (high ? 14 : -9) * (f - 0.5);
  const rollOut = Math.min(f, 1 - f) / 0.449;
  const progress = clamp(rollOut);
  const reveal = ease(progress);
  const slope = ((f < 0.5 ? 1 : -1) * derivative(progress)) / (0.449 * shot.transfer);

  const fov = blend(41, 58, smooth((2.38 - aspect) / 1.05)) + 16 * smooth((1.4 - aspect) / 0.85);
  // Move on an expanding arc around a point which glides from the
  // current booth to mid-train. Differentiate the same path for motion blur.
  const range = Math.hypot(skew, z);
  const yaw = Math.atan2(skew, z);
  const edge = (Math.atan2(skew + width / 2, z) + Math.atan2(skew - width / 2, z)) / 2;
  const pitch =
    Math.atan2(3.2 - altitude, range) +
    (high ? 0.041 : 0.028) -
    0.025 * narrow -
    0.013 * smooth((aspect - 1.8) / 0.55);
  const swing = smooth(progress);
  const theta = yaw * swing;
  const horizontal = blend(radius, range, reveal);
  const dSkew = (end * driftRate) / shot.transfer;
  const dTheta =
    (yaw * (f < 0.5 ? 1 : -1) * 6 * progress * (1 - progress)) / (0.449 * shot.transfer) +
    (swing * z * dSkew) / (range * range);
  const dRange = (range - radius) * slope + blend(dRadius, (skew * dSkew) / range, reveal);
  return {
    x: blend(baseX, -width / 2, reveal) + horizontal * Math.sin(theta),
    speed:
      velocity * (1 - reveal) +
      (-width / 2 - baseX) * slope +
      dRange * Math.sin(theta) +
      horizontal * Math.cos(theta) * dTheta,
    z: horizontal * Math.cos(theta),
    yaw: theta + (edge - yaw) * 0.51 * reveal,
    swing,
    pitch,
    fov,
    altitude,
    reveal,
  };
}
const opening = trackingTime(7.24);
export function sequence(firstTake = 0) {
  let lastPass, plan;
  return (t, aspect, drag = 0, ambient = t) => {
    const clock = t + opening;
    const number = Math.floor(clock / LAP);
    if (number !== lastPass) {
      plan = itinerary(number + firstTake);
      lastPass = number;
    }
    const { shots, flyby } = plan;
    const elapsed = clock - number * LAP;
    const wait = elapsed >= LAP - GAP ? LAP - elapsed : 0;
    const filmed = filmingTime * clamp((elapsed - firstShot) / (lastShot - firstShot));
    const rail = elapsed - filmed;
    const lag =
      filmed +
      (1 - pace) *
        (integral(rail, startRamp, startRamp + ramp) - integral(rail, endRamp - ramp, endRamp));
    const rate =
      1 - (1 - pace) * (smooth((rail - startRamp) / ramp) - smooth((rail - endRamp + ramp) / ramp));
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
    cameraSpeed = speed + (cameraSpeed - speed) * rate;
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
      arcProgress = -1,
      lateral = 0,
      reveal = 0;
    // The projected glass is widest from the sides and obliques. Ease into
    // the narrower end-on view with enough room for both near corners.
    const narrowReserve = 0.22 * smooth((0.48 - aspect) / 0.09);
    const framing = Math.max(6.13, (6.25 + narrowReserve) / Math.max(0.41, aspect));
    const portraitFraming = 1 - smooth((aspect - 0.69) / 0.48);
    const lens = (distance, span = framing) => (360 / Math.PI) * Math.atan(span / (2 * distance));
    let fov = field;
    if (elapsed >= firstShot && elapsed < lastShot) {
      while (soloist < 6 && elapsed >= shots[soloist + 1].start) soloist++;
      const i = soloist,
        shot = shots[i];
      const { bank, yaw, direction, sweep, height, variation } = shot;
      const radius = radiusOf(shot, mobile);
      if (elapsed <= shot.end || i === 6) {
        const u = clamp((elapsed - shot.start) / shot.duration);
        arcProgress = u;
        const full = sweep === 2;
        const ramp = full ? 0.095 : 0.165;
        const scale = (sweep * Math.PI) / (1 - ramp);
        // The middle of a half turn and both ends of a full turn face the
        // dancer. Ease through them and flatten the speed across the rear.
        const phase = scale * (integral(u, 0, ramp) - integral(u, 1 - ramp, 1));
        const front = full ? -blend(0.58, 0.67, smooth((shot.duration - 13) / 1.7)) : 0;
        const rate = scale / shot.duration;
        const rampAcceleration = (1.5 * rate) / (shot.duration * ramp);
        const bias = full
          ? -0.12
          : Math.max(0, Math.min(0.15, 0.602 / rate - 1, 0.866 / rampAcceleration - 1));
        const alpha = phase + front * Math.sin(phase) + 0.5 * bias * Math.sin(2 * phase);
        const angular =
          (1 + front * Math.cos(phase) + bias * Math.cos(2 * phase)) *
          rate *
          (smooth(u / ramp) - smooth((u - 1 + ramp) / ramp));
        const wave = Math.sin(alpha),
          c = Math.cos(alpha);
        const arcLift = full ? (1 - c) * 0.5 : wave * wave;
        const bend = 0.26 + 0.14 * variation;
        const radial = radius + bend * wave * wave;
        cameraX = trainX - boothAt(i) - bank * direction * radial * wave + hand.x;
        cameraSpeed = speed - bank * direction * angular * c * (radial + 2 * bend * wave * wave);
        cameraZ = bank * radial * c + hand.z;
        angle = yaw - direction * alpha;
        eye = height + hand.y + shot.lift * arcLift + 0.105 * wave * wave;
        focus = 1;
        pitch = -0.043;
        const endOn = wave ** 6;
        const breathingRoom = (0.128 + 0.11 * variation) * arcLift;
        fov = lens(radial, framing + breathingRoom - (0.69 * portraitFraming * endOn) / aspect);
      } else {
        const next = shots[i + 1];
        const f = clamp((elapsed - shot.end) / shot.transfer);
        const glide = smooth(f),
          pull = Math.sin(Math.PI * f) ** 2;
        const baseX = -blend(boothAt(i), boothAt(i + 1), glide);
        const velocity = (-(boothAt(i + 1) - boothAt(i)) * 6 * f * (1 - f)) / shot.transfer;
        const distance = blend(radius, radiusOf(next, mobile), glide);
        const level = blend(height, next.height, glide);
        if (f > 0.5) soloist++;
        lateral = boothAt(soloist) + baseX;
        if (shot.reveal) {
          const dRadius = ((radiusOf(next, mobile) - radius) * 6 * f * (1 - f)) / shot.transfer;
          const view = panorama(i, shot, f, aspect, baseX, velocity, distance, dRadius);
          reveal = view.reveal;
          cameraX = trainX + view.x + hand.x;
          cameraSpeed = speed + view.speed;
          cameraZ = next.bank * view.z + hand.z;
          eye = blend(level, view.altitude, reveal * view.swing) + hand.y;
          angle = next.yaw + next.bank * view.yaw;
          pitch = blend(-0.043, view.pitch, view.swing);
          fov = blend(lens(distance), view.fov, reveal);
          focus = 1 - ease(clamp((Math.min(f, 1 - f) * shot.transfer) / 1.53));
        } else {
          cameraX = trainX + baseX + hand.x;
          cameraSpeed = speed + velocity;
          cameraZ = next.bank * (distance + (6.4 + variation * 2) * pull) + hand.z;
          eye = level + hand.y + (0.63 + variation * 0.92) * pull;
          angle = next.yaw + next.bank * (0.108 * Math.sin(tau * f) + 0.126 * variation) * pull;
          focus = 1 - smooth(2 * Math.min(f, 1 - f));
          pitch = -0.043 - (0.09 + variation * 0.084) * (1 - focus);
          fov = blend(lens(distance), field, (0.34 - 0.18 * mobile) * pull);
        }
      }
    } else if (elapsed < firstShot) {
      const glide = smooth((age - 8.35) / (firstCue - 8.35));
      // Start widening the lens before changing the tracking target.
      const r = radiusOf(shots[0], mobile);
      fov = blend(field, lens(r), smooth((age - 7.94) / (firstCue - 7.94)));
      if (age > 8.35) {
        const [x, v] = spline(entry, age);
        cameraX = trainX + x + hand.x;
        cameraSpeed = speed + v * rate;
        cameraZ = blend(cameraZ, r + hand.z, glide);
        eye = blend(eye, shots[0].height + hand.y, glide);
        angle = blend(angle, 0, glide);
        pitch = blend(pitch, -0.043, glide);
        focus = smooth((age - 9.16) / 0.6);
      }
    } else {
      soloist = 6;
      if (age < 32) {
        const [x, v] = spline(exit, elapsed);
        cameraX = trainX + x + hand.x;
        cameraSpeed = speed + v;
      }
      const leave = smooth((age - finish) / 1.87);
      const r = radiusOf(shots[6], mobile);
      cameraZ = blend(-r + hand.z, cameraZ, leave);
      eye = blend(shots[6].height + hand.y, eye, leave);
      pitch = blend(-0.043, pitch, leave);
      angle = blend(-Math.PI, angle, leave) - 2 * tau;
      focus = 1 - smooth((age - finish) / 0.73);
      fov = blend(lens(r), field, leave);
    }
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
      cameraSpeed,
      cameraZ,
      eye,
      angle,
      pitch,
      horizon: 0.514 + 0.045 * mobile,
      roll: hand.roll + 0.005 * Math.sin(2 * phase),
      arrival: smooth(age / 1.26) * smooth((routeDuration - GAP - age) / 0.35),
      fov,
      shots,
      flyby,
      reveal,
      arcProgress,
      focus,
      soloist,
      lateral,
      close: smooth((age - 9.2) / 0.54) * (1 - smooth((age - finish) / 0.86)),
      overpass: top * (1 - reveal),
    };
  };
}

// Sample an established shot but keep the same cast and follow the moving
// train. The editor's route clock may be on the liner or between trains.
export function holdTrainShot(run, s, wide, step, elapsed, aspect, pan, ambient) {
  const count = s.shots.length;
  const index = ((s.soloist + step) % count + count) % count;
  const shot = s.shots[index];
  const onDancer = s.arcProgress >= 0 && s.focus === 1 && s.soloist === index;
  const front = shot.start + shot.duration * (shot.sweep === 2 ? 0.045 : 0.5);
  const sample = wide ? s.flyby : onDancer ? s.age : front;
  const lens = run(s.number * LAP + sample - opening, aspect, pan, ambient);
  // Keep the wheels, background and lights moving without reaching the
  // seven-second gap or letting the next automatic edit take over.
  const trainX = s.trainX + elapsed * s.speed;
  lens.cameraX += trainX - lens.trainX;
  lens.trainX = trainX;
  lens.age = (s.age + elapsed) % LAP;
  lens.visible = true;
  lens.arrival = 1;
  lens.cameraSpeed = s.speed;
  if (!wide && !onDancer) {
    const distance = Math.hypot(lens.cameraX - trainX + boothAt(index), lens.cameraZ);
    const span = 4.65 + 0.65 * (1 - smooth((aspect - 0.45) / 0.85));
    lens.fov = (360 / Math.PI) * Math.atan(span / (2 * distance));
  }
  Object.assign(s, lens, { near: 0.95, formLift: wide ? 0.04 : 0.1, djView: undefined });
}

// A coach can still be several metres off axis at the beginning of a shot.
// Limit that correction so picking up its dancer never reverses the pan.
export function followBooth(s, track, aspect, portrait, pan) {
  const dx = s.cameraX - s.trainX - track.x - s.lateral;
  const dz = s.cameraZ - track.z;
  const distance = Math.hypot(dx, dz);
  const span = 2 * Math.tan((s.fov * Math.PI) / 360);
  const panTo = Math.atan2(dx, dz) + span * aspect * pan * 0.15;
  const error = Math.atan2(Math.sin(panTo - s.angle), Math.cos(panTo - s.angle));
  const limit = 0.092;
  const correction =
    Math.abs(error) < limit
      ? error
      : Math.sign(error) * (limit + 0.07 * Math.tanh((Math.abs(error) - limit) / 0.07));
  const centre = floorHeight + 1.24 + 0.055 * (track.y - floorHeight - 1.08);
  const screenY = 0.5 - portrait * 0.015;
  const rise = Math.atan2(centre - s.eye, distance) - Math.atan((s.horizon - screenY) * span);
  return { yaw: s.angle + s.focus * correction, pitch: blend(s.pitch, rise, s.focus) };
}

// Hold the director's shot while the train keeps rolling:
// - target === 'train': wide tracking view framing all seven cars and their roof markers;
// - typeof target === 'number': perpendicular close-up facing that cabin's glass touchscreen;
// - target === null: smooth return to the live voyage route.
// Preserves C1 velocity across mid-flight interruptions and scales duration by remaining distance.
export function cabinCamera() {
  let selected = null,
    from = null,
    fromTrainLag = 0,
    fromVel = null,
    last = null,
    liveVel = {},
    progress = 1,
    duration = 1,
    anchorX = 0,
    turn = 0;
  const glassMidY = floorHeight + (GLASS_BOUNDS.yMin + GLASS_BOUNDS.yMax) * 0.5;
  const blendedKeys = [
    'cameraX',
    'cameraZ',
    'cameraSpeed',
    'eye',
    'pitch',
    'roll',
    'fov',
    'horizon',
    'offsetX',
    'offsetY',
    'arrival',
    'reveal',
    'overpass',
    'close',
    'glassProjection',
    'cabinOverview',
  ];
  const velocityCaps = {
    cameraX: 34,
    cameraZ: 34,
    eye: 14,
    pitch: 0.34,
    roll: 0.25,
    fov: 16,
  };

  function computeDestination(route, target, aspect, currentFrom) {
    const s = {
      ...route,
      projectedCabin: null,
      glassProjection: 0,
      cabinOverview: 0,
    };
    if (target === 'train') {
      const portrait = smooth(clamp((1.12 - aspect) / 0.66));
      const camX = blend(anchorX - width * 0.5, anchorX + 34, portrait);
      const camZ = blend(-96, -18.5, portrait);
      const eye = blend(16.4, 24.8, portrait);
      const aimX = blend(anchorX - width * 0.5, anchorX - 68, portrait);
      const aimY = blend(5.85, 5.2, portrait);
      const aimZ = blend(0, -1.6, portrait);
      const dx = camX - aimX,
        dz = camZ - aimZ;
      const dist = Math.hypot(dx, dz);
      const wideHalfY = 166 / aspect / (2 * Math.hypot(96, 16.4 - 5.85));
      const wideFov = (360 / Math.PI) * Math.atan(wideHalfY);
      Object.assign(s, {
        trainX: anchorX,
        cameraX: camX,
        cameraZ: camZ,
        cameraSpeed: route.speed,
        eye,
        angle: Math.atan2(dx, dz),
        pitch: Math.atan2(aimY - eye, dist),
        roll: 0,
        fov: blend(wideFov, 62, portrait),
        horizon: 0.5,
        offsetX: 0,
        offsetY: 0,
        near: 0.95,
        focus: 0,
        close: 0,
        soloist: 0,
        projectedCabin: null,
        glassProjection: 0,
        cabinOverview: 1,
        lateral: 0,
        visible: true,
        arrival: 1,
        reveal: 0,
        overpass: 1,
      });
    } else if (typeof target === 'number') {
      const fov = 40;
      const halfTan = Math.tan((fov * Math.PI) / 360);
      const desiredSpanX = blend(2.42, 4.92, smooth(clamp((aspect - 0.52) / 0.78)));
      const requiredHalfY = Math.max(1.52, (desiredSpanX * 0.5) / aspect);
      const distFromGlass = requiredHalfY / halfTan;
      Object.assign(s, {
        trainX: anchorX,
        cameraX: anchorX - boothAt(target),
        cameraZ: -1.365 - distFromGlass,
        cameraSpeed: route.speed,
        eye: glassMidY,
        angle: Math.PI,
        pitch: 0,
        roll: 0,
        fov,
        horizon: 0.5,
        offsetX: 0,
        offsetY: 0,
        near: 0.65,
        focus: 1,
        close: 1,
        soloist: target,
        projectedCabin: target,
        glassProjection: 1,
        cabinOverview: 0,
        lateral: 0,
        visible: true,
        arrival: 1,
        reveal: 0,
        overpass: 1,
      });
    } else if (!route.arrival && currentFrom) {
      s.trainX = currentFrom.trainX;
    }
    return s;
  }

  return (route, target, dt, elapsed, widthPx, heightPx, reduced) => {
    const aspect = Math.max(0.32, widthPx / Math.max(1, heightPx));
    if (selected !== target) {
      const prevSelected = selected;
      from = last ?? {
        ...route,
        projectedCabin: null,
        glassProjection: 0,
        cabinOverview: 0,
      };
      fromTrainLag = (from.trainX ?? route.trainX) - route.trainX;
      fromVel = last && !reduced ? { ...liveVel } : {};
      if (prevSelected === null && target !== null) {
        anchorX = last
          ? last.trainX
          : route.visible && route.arrival > 0.001
            ? route.trainX
            : route.cameraX + width * 0.5;
      }
      const destPreview = computeDestination(route, target, aspect, from);
      const baseDur = prevSelected === null || target === null ? 1.48 : 1.12;
      const dPos = Math.hypot(
        destPreview.cameraX - (from.cameraX ?? 0),
        destPreview.cameraZ - (from.cameraZ ?? 0),
        (destPreview.eye ?? 0) - (from.eye ?? 0)
      );
      const dYaw = Math.abs(
        Math.atan2(
          Math.sin(destPreview.angle - (from.angle ?? 0)),
          Math.cos(destPreview.angle - (from.angle ?? 0))
        )
      );
      const refDist = prevSelected === null || target === null ? 78 : 88;
      const scale = clamp(Math.max(dPos / refDist, dYaw / 1.15), 0.28, 1);
      duration = baseDur * scale;
      selected = target;
      progress = 0;
      turn = 0;
    }

    const safeDt = Math.max(0, dt);
    progress = reduced ? 1 : clamp(progress + safeDt / Math.max(0.18, duration));
    const u = progress;
    const k = ease(u);
    if (target === null && k === 1) {
      last = null;
      fromVel = null;
      liveVel = {};
      return route;
    }

    const prevFrame = last;
    const s = computeDestination(route, target, aspect, from);

    if (k < 1 && from) {
      // Cubic Hermite basis: h00(u)*p0 + h01(u)*p1 + h10(u)*(v0*duration)
      const h10 = u * (1 - u) * (1 - u);
      const arc = 4 * k * (1 - k);
      const distance = Math.hypot(s.cameraX - from.cameraX, s.cameraZ - from.cameraZ);
      const delta = s.angle - from.angle - turn;
      turn += Math.atan2(Math.sin(delta), Math.cos(delta));
      const vYawTerm = clamp((fromVel?.angle ?? 0) * duration, -0.75, 0.75);
      s.angle = from.angle + k * turn + h10 * vYawTerm;

      if (from.arrival > 0) {
        s.trainX =
          target === null && route.arrival > 0
            ? route.trainX + fromTrainLag * (1 - k)
            : blend(from.trainX, s.trainX, k);
      }
      for (const key of blendedKeys) {
        const p0 = from[key] ?? 0;
        const p1 = s[key] ?? 0;
        const cap = velocityCaps[key] ?? 0;
        const vTerm = cap > 0 ? clamp((fromVel?.[key] ?? 0) * duration, -cap, cap) : 0;
        s[key] = blend(p0, p1, k) + h10 * vTerm;
      }
      // Keep normalized weights strictly bounded in [0, 1]
      for (const wKey of ['arrival', 'reveal', 'overpass', 'close', 'glassProjection', 'cabinOverview']) {
        s[wKey] = clamp(s[wKey]);
      }

      s.projectedCabin = typeof target === 'number' ? target : from.projectedCabin ?? null;
      s.visible = true;
      s.near = blend(from.near ?? 0.95, s.near ?? 0.95, k);

      // Ceiling-bounded clearance arc: clears bridge catenary when crossing Z=0,
      // never double-stacks altitude when reversed mid-flight.
      const crossesDeck = (from.cameraZ ?? 0) * (s.cameraZ ?? 0) < -4;
      const maxEndEye = Math.max(from.eye ?? 0, computeDestination(route, target, aspect, from).eye ?? 0);
      const desiredApex = crossesDeck
        ? Math.max(maxEndEye, 17.5) + Math.min(4.5, distance * 0.08)
        : maxEndEye + Math.min(1.8, distance * 0.024);
      const lift = Math.max(0, desiredApex - s.eye) * arc;
      s.eye += lift;
      s.pitch -= lift * 0.017;

      if (k < 0.5) {
        s.soloist = from.soloist;
        s.lateral = from.lateral;
        s.focus = (from.focus ?? 0) * (1 - smooth(2 * k));
      } else {
        s.focus = (s.focus ?? 0) * smooth(2 * k - 1);
      }
    }

    if (prevFrame && safeDt > 1e-4 && !reduced) {
      const nextVel = {
        angle:
          Math.atan2(Math.sin(s.angle - prevFrame.angle), Math.cos(s.angle - prevFrame.angle)) /
          safeDt,
      };
      for (const key of Object.keys(velocityCaps)) {
        nextVel[key] = ((s[key] ?? 0) - (prevFrame[key] ?? 0)) / safeDt;
      }
      liveVel = nextVel;
    } else {
      liveVel = {};
    }

    last = { ...s };
    return s;
  };
}
