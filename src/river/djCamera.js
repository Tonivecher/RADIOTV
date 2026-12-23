import { Euler, MathUtils, Vector3 } from 'three';
import { djMark } from './djSet.js';
import { holdTrainShot, LAP, operator } from './travelling.js';
import { departure, lane, shipMotion, shipSpeed, voyage, voyagePeriod } from './voyage.js';

const { clamp, euclideanModulo, lerp, smoothstep } = MathUtils;
const take = 4;
const inserts = [
  { at: 14, cue: 0.26, views: ['face', 'hands', 'floor'] },
  { at: 106.3, cue: 0.25, views: ['face', 'hands'], reverse: true },
  { after: 1, cue: 4.22, views: ['hands', 'floor'] },
  { after: 3, cue: 6.05, views: ['face', 'floor'] },
  { after: 5, cue: 0.28, views: ['face', 'hands', 'floor'], reverse: true },
];
export const broadcastPeriod = voyagePeriod + inserts.reduce((n, shot) => n + shot.views.length * take, 0);

const shipModes = new Set(['face', 'hands', 'floor', 'deck', 'ship']);
const boothModes = new Set(['face', 'hands', 'floor']);
const trainModes = new Set(['roof', 'train']);
const floorCenterX = 22.2;
const floorMinRadius = 6.65;
const cutDuration = 0.38;
const velLimits = {
  relX: 320,
  relY: 160,
  relZ: 280,
  angle: 12,
  pitch: 10,
  roll: 6,
  fov: 140,
  horizon: 6,
  near: 10,
  reveal: 6,
  formLift: 6,
};

const shortestAngle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const smooth = (x) => {
  const k = clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};
const effectiveStepFor = (camera, step) =>
  camera === 'deck' ? euclideanModulo(step, 4) : camera === 'roof' ? euclideanModulo(step, 7) : 0;

function worldFor(camera, s) {
  if (shipModes.has(camera)) return 'ship';
  if (trainModes.has(camera)) return 'train';
  if (s.djView != null || (s.voyageTime >= 0 && s.voyageTime < departure + 2)) return 'ship';
  return s.visible ? 'train' : 'gap';
}

function capturePose(s, world, water) {
  const onShip = world === 'ship';
  return {
    relX: s.cameraX - (onShip ? s.shipX : s.trainX),
    relY: onShip ? s.eye - water : s.eye,
    relZ: onShip ? s.cameraZ - lane : s.cameraZ,
    angle: s.angle,
    pitch: s.pitch,
    roll: s.roll,
    fov: s.fov,
    horizon: s.horizon,
    near: s.near ?? 0.95,
    reveal: s.reveal,
    formLift: s.formLift ?? 0,
    focus: s.focus ?? 0,
    soloist: s.soloist ?? 0,
    lateral: s.lateral ?? 0,
  };
}

function zeroVelocity() {
  return {
    relX: 0, relY: 0, relZ: 0,
    angle: 0, pitch: 0, roll: 0,
    fov: 0, horizon: 0, near: 0,
    reveal: 0, formLift: 0,
  };
}

function clampVelocity(v, world) {
  const maxX = world === 'ship' ? 200 : velLimits.relX;
  return {
    relX: clamp(v.relX, -maxX, maxX),
    relY: clamp(v.relY, -velLimits.relY, velLimits.relY),
    relZ: clamp(v.relZ, -velLimits.relZ, velLimits.relZ),
    angle: clamp(v.angle, -velLimits.angle, velLimits.angle),
    pitch: clamp(v.pitch, -velLimits.pitch, velLimits.pitch),
    roll: clamp(v.roll, -velLimits.roll, velLimits.roll),
    fov: clamp(v.fov, -velLimits.fov, velLimits.fov),
    horizon: clamp(v.horizon, -velLimits.horizon, velLimits.horizon),
    near: clamp(v.near, -velLimits.near, velLimits.near),
    reveal: clamp(v.reveal, -velLimits.reveal, velLimits.reveal),
    formLift: clamp(v.formLift, -velLimits.formLift, velLimits.formLift),
  };
}

function measureVelocity(prev, curr, dt, world) {
  if (!prev || !curr || dt <= 1e-6) return zeroVelocity();
  return clampVelocity({
    relX: (curr.relX - prev.relX) / dt,
    relY: (curr.relY - prev.relY) / dt,
    relZ: (curr.relZ - prev.relZ) / dt,
    angle: shortestAngle(prev.angle, curr.angle) / dt,
    pitch: (curr.pitch - prev.pitch) / dt,
    roll: (curr.roll - prev.roll) / dt,
    fov: (curr.fov - prev.fov) / dt,
    horizon: (curr.horizon - prev.horizon) / dt,
    near: (curr.near - prev.near) / dt,
    reveal: (curr.reveal - prev.reveal) / dt,
    formLift: (curr.formLift - prev.formLift) / dt,
  }, world);
}

function flightDuration(prevCam, nextCam, p0, p1) {
  if (boothModes.has(prevCam) && boothModes.has(nextCam)) return 0.62;
  if (prevCam === 'deck' && nextCam === 'deck') return 0.72;
  if (prevCam === 'roof' && nextCam === 'roof') return p0.relZ * p1.relZ < 0 ? 0.86 : 0.76;
  return 0.90;
}

function evaluateFlight(flight, targetPose, age) {
  const { world, p0, v0, duration, boothArc, deckArc, crossBank, sameBankSign } = flight;
  const u = clamp(age / duration, 0, 1);
  const h01 = u * u * (3 - 2 * u);
  const h00 = 1 - h01;
  const h10 = u * (1 - u) * (1 - u);
  const arc = 4 * h01 * (1 - h01);
  const hermite = (k) => h00 * p0[k] + h01 * targetPose[k] + h10 * v0[k] * duration;

  let relX = hermite('relX');
  let relY = hermite('relY');
  let relZ = hermite('relZ');
  const dAngle = shortestAngle(p0.angle, targetPose.angle);
  const angle = p0.angle + h01 * dAngle + h10 * v0.angle * duration;
  let pitch = hermite('pitch');
  const roll = hermite('roll');
  const fov = hermite('fov');
  const horizon = hermite('horizon');
  const near = Math.max(0.05, hermite('near'));
  const reveal = clamp(hermite('reveal'), 0, 1);
  const formLift = hermite('formLift');

  if (world === 'ship') {
    if (boothArc) {
      relZ -= 0.72 * arc;
      relY += 0.22 * arc;
    } else if (deckArc) {
      const dx0 = p0.relX - floorCenterX, dz0 = p0.relZ;
      const dx1 = targetPose.relX - floorCenterX, dz1 = targetPose.relZ;
      const r0 = Math.hypot(dx0, dz0), r1 = Math.hypot(dx1, dz1);
      const th0 = Math.atan2(dz0, dx0), th1 = Math.atan2(dz1, dx1);
      const dTh = shortestAngle(th0, th1);
      const th = th0 + dTh * h01;
      const orbitR = Math.max(floorMinRadius, lerp(r0, r1, h01));
      const env = 1 - (1 - arc) * (1 - arc) * (1 - arc);
      relX = lerp(relX, floorCenterX + orbitR * Math.cos(th), env);
      relZ = lerp(relZ, orbitR * Math.sin(th), env);
      relY = clamp(relY + 0.52 * arc, 7.02, 8.68);
    }
  } else if (world === 'train') {
    if (crossBank) {
      const desiredApex = Math.max(p0.relY, targetPose.relY, 10.6) + 1.2;
      let lift = Math.max(0, desiredApex - relY) * arc;
      const wireZone = (1 - smooth(Math.abs(relZ) / 4.2)) * (1 - (1 - arc) * (1 - arc));
      if (relY + lift < 10.6 && wireZone > 0) {
        lift = Math.max(lift, (10.6 - relY) * wireZone);
      }
      relY += lift;
      pitch -= lift * 0.022;
    } else if (sameBankSign) {
      relZ += sameBankSign * 1.35 * arc;
    }
  }

  let focus = lerp(p0.focus, targetPose.focus, h01);
  let soloist = u < 0.5 ? p0.soloist : targetPose.soloist;
  let lateral = u < 0.5 ? p0.lateral : targetPose.lateral;
  if ((p0.focus > 0 || targetPose.focus > 0) && p0.soloist !== targetPose.soloist) {
    if (u < 0.5) {
      focus = p0.focus * (1 - smooth(2 * u));
      soloist = p0.soloist;
      lateral = p0.lateral;
    } else {
      focus = targetPose.focus * smooth(2 * u - 1);
      soloist = targetPose.soloist;
      lateral = targetPose.lateral;
    }
  }

  return {
    relX, relY, relZ,
    angle, pitch, roll,
    fov, horizon, near,
    reveal, formLift,
    focus, soloist, lateral,
  };
}

function applyPose(s, pose, world, water) {
  if (world === 'ship') {
    s.cameraX = s.shipX + pose.relX;
    s.eye = water + pose.relY;
    s.cameraZ = lane + pose.relZ;
  } else {
    s.cameraX = s.trainX + pose.relX;
    s.eye = pose.relY;
    s.cameraZ = pose.relZ;
  }
  s.angle = pose.angle;
  s.pitch = pose.pitch;
  s.roll = pose.roll;
  s.fov = pose.fov;
  s.horizon = pose.horizon;
  s.near = pose.near;
  s.reveal = pose.reveal;
  s.formLift = pose.formLift;
  s.focus = pose.focus;
  s.soloist = pose.soloist;
  s.lateral = pose.lateral;
}

export function createCameraDirector(run) {
  const direct = broadcast(run);
  let initialized = false;
  let prevWorld, prevCamera, prevKey;
  let prevPose = null, lastPose = null, lastDt = 0;
  let flight = null;
  let lastFlightTarget = null;
  let cutAge = cutDuration;
  let cutPulse = 0;

  return (t, aspect, pan, ambient, water, camera = 'auto', step = 0, dt = 0, reduced = false) => {
    const stepDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
    const s = direct(t, aspect, pan, ambient, water, camera, step);
    const nextWorld = worldFor(camera, s);
    const effStep = effectiveStepFor(camera, step);
    const nextKey = `${camera}:${effStep}`;
    const targetPose = capturePose(s, nextWorld, water);

    if (!initialized) {
      initialized = true;
      prevWorld = nextWorld;
      prevCamera = camera;
      prevKey = nextKey;
      prevPose = null;
      lastPose = targetPose;
      lastDt = 0;
      flight = null;
      cutAge = cutDuration;
      cutPulse = 0;
      s.cutPulse = 0;
      return s;
    }

    if (reduced) {
      flight = null;
      lastFlightTarget = null;
      cutAge = cutDuration;
      cutPulse = 0;
      prevWorld = nextWorld;
      prevCamera = camera;
      prevKey = nextKey;
      prevPose = null;
      lastPose = targetPose;
      lastDt = 0;
      s.cutPulse = 0;
      return s;
    }

    // Decay editorial cut pulse smoothly to 0 over 0.38 s.
    if (cutAge < cutDuration) {
      cutAge = Math.min(cutDuration, cutAge + stepDt);
      const rem = 1 - cutAge / cutDuration;
      cutPulse = rem * rem;
    } else {
      cutPulse = 0;
    }

    const keyChanged = nextKey !== prevKey;
    if (keyChanged) {
      if (prevWorld === nextWorld && (prevWorld === 'ship' || prevWorld === 'train')) {
        let p0, v0, startAge = 0;
        if (flight && lastFlightTarget) {
          const sampleAge = Math.min(flight.duration, flight.age + stepDt);
          const eps = 1e-3;
          p0 = evaluateFlight(flight, lastFlightTarget, sampleAge);
          const before = sampleAge >= eps
            ? evaluateFlight(flight, lastFlightTarget, sampleAge - eps)
            : p0;
          const after = sampleAge >= eps
            ? p0
            : evaluateFlight(flight, lastFlightTarget, Math.min(flight.duration, sampleAge + eps));
          const span = sampleAge >= eps
            ? eps
            : Math.min(flight.duration, sampleAge + eps) - sampleAge;
          v0 = measureVelocity(before, after, span, nextWorld);
          startAge = 0;
        } else {
          p0 = lastPose;
          v0 = measureVelocity(prevPose, lastPose, lastDt, nextWorld);
          startAge = stepDt;
        }

        const crossBooth =
          (p0.relX < 15.8 && targetPose.relX > 16.0) ||
          (targetPose.relX < 15.8 && p0.relX > 16.0);
        const boothSwitch =
          boothModes.has(prevCamera) && boothModes.has(camera) &&
          (prevCamera === 'floor' || camera === 'floor') && prevCamera !== camera;
        const boothArc = nextWorld === 'ship' && (crossBooth && (boothModes.has(prevCamera) || boothModes.has(camera)) || boothSwitch);
        const deckArc = nextWorld === 'ship' && prevCamera === 'deck' && camera === 'deck';
        const crossBank = nextWorld === 'train' && p0.relZ * targetPose.relZ < 0 &&
          (Math.abs(p0.relZ) > 1.0 && Math.abs(targetPose.relZ) > 1.0);
        const sameBankSign = nextWorld === 'train' && !crossBank &&
          p0.relZ * targetPose.relZ > 0 && Math.abs(targetPose.relZ) > 1.0
          ? Math.sign(targetPose.relZ)
          : 0;
        const duration = flightDuration(prevCamera, camera, p0, targetPose);

        flight = {
          world: nextWorld,
          p0,
          v0,
          age: startAge,
          duration,
          boothArc,
          deckArc,
          crossBank,
          sameBankSign,
        };
        lastFlightTarget = targetPose;
      } else {
        // Cross-world cut (ship <-> train or into/out of train gap)
        flight = null;
        lastFlightTarget = null;
        cutAge = 0;
        cutPulse = 1.0;
        prevPose = null;
        lastPose = targetPose;
        lastDt = 0;
      }
      prevWorld = nextWorld;
      prevCamera = camera;
      prevKey = nextKey;
    } else if (flight) {
      if (prevWorld !== nextWorld) {
        flight = null;
        lastFlightTarget = null;
        prevWorld = nextWorld;
      } else {
        flight.age += stepDt;
        lastFlightTarget = targetPose;
      }
    } else {
      prevWorld = nextWorld;
    }

    if (flight) {
      if (flight.age >= flight.duration) {
        flight = null;
        lastFlightTarget = null;
        prevPose = lastPose;
        lastPose = targetPose;
        lastDt = stepDt;
      } else {
        const livePose = evaluateFlight(flight, targetPose, flight.age);
        applyPose(s, livePose, nextWorld, water);
        prevPose = lastPose;
        lastPose = livePose;
        lastDt = stepDt;
      }
    } else {
      prevPose = keyChanged ? null : lastPose;
      lastPose = targetPose;
      lastDt = keyChanged ? 0 : stepDt;
    }

    s.cutPulse = cutPulse;
    return s;
  };
}

// Hold the travelling camera off air. Resume on the same frame so no dancer,
// conversation or stunt is skipped. The three rail joins vary with each train.
function schedule(run, lap) {
  const { shots } = run(lap * LAP, 1);
  let offset = lap * broadcastPeriod;
  return inserts.map((shot) => {
    const start = (shot.at ?? departure + shots[shot.after].end) + offset;
    const duration = shot.views.length * take;
    offset += duration;
    return { ...shot, start, duration };
  });
}

// The three dolly tracks are in the same local metres as the hands and
// decks. Transform both ends of the sightline with the rocking liner.
function boothCamera() {
  const eye = new Vector3(), aim = new Vector3(), frame = new Euler();
  const heading = new Euler(0, djMark.heading, 0);
  const mark = new Vector3(djMark.x, djMark.y + djMark.lift, djMark.z);
  return (s, view, progress, aspect, pan, ambient, water) => {
    const portrait = 1 - smoothstep(aspect, 0.48, 1.37);
    const narrow = 1 - smoothstep(aspect, 0.39, 0.51);
    const k = lerp(progress, smoothstep(progress, 0, 1), 0.36);
    if (view === 'face') {
      eye.set(lerp(0.47 - 0.71 * k, 0.31 - 0.39 * k, portrait), 1.81, 1.27 + 0.12 * portrait);
      aim.set(0.009 * portrait, 1.638, 0.05 + 0.056 * portrait);
      s.fov = 30 + 13 * portrait + 6 * narrow;
    } else if (view === 'hands') {
      eye.set(0.24 - 0.62 * k, 1.83, 0.976);
      // Follow the exchange from the left wheel to the right performance pad.
      const pad = smoothstep(progress, 0.59, 0.84);
      aim.set(lerp(-0.03 - 0.13 * k, -0.085, portrait) + 0.085 * pad, 1.12, 0.364);
      // Pull back along the lens axis to retain both wrists on a phone.
      eye.lerp(aim, -0.86 * portrait - 0.3 * narrow - 0.08 * (1 - smoothstep(aspect, 1.35, 1.68)));
      s.fov = 41 + 17 * portrait + 6 * narrow;
    } else {
      eye.set(lerp(0.42 + 0.45 * k, 0.116 + 0.15 * k, portrait), 2.095 + 0.18 * k, -0.815 - 0.14 * portrait);
      aim.set(0.02 + 0.024 * portrait, 1.21 + 0.21 * portrait, 1.97);
      s.fov = 64 + 9 * portrait;
    }
    const sway = shipMotion(ambient);
    frame.set(sway.pitch, Math.PI, sway.roll, 'YXZ');
    eye.applyEuler(heading).add(mark).applyEuler(frame);
    aim.applyEuler(heading).add(mark).applyEuler(frame);
    s.cameraX = s.shipX + eye.x;
    s.eye = water + sway.heave + eye.y;
    s.cameraZ = lane + eye.z;
    eye.sub(aim);
    s.angle = Math.atan2(eye.x, eye.z) + 0.1 * Math.min(aspect, 1.8) * pan;
    s.pitch = Math.atan2(-eye.y, Math.hypot(eye.x, eye.z));
    s.roll = 0;
    s.near = 0.06;
    s.horizon = view === 'hands' ? 0.55 - 0.035 * portrait : 0.5;
    s.focus = s.close = 0;
    s.reveal = 1;
    s.formLift = 0.08 + 0.015 * portrait;
    s.djView = view;
  };
}

// Fixed marks in the clear aisles of the dance floor, measured in the
// same stern-facing frame as the voyage. Eye XYZ, target XYZ and lens.
const deckCuts = [
  [16.68, 7.08, 0.15, 20.25, 5.7, 0.31, 54],
  [22.35, 7.34, -7.87, 21.93, 5.8, -3.85, 54],
  [28.23, 7.42, 0.06, 23.17, 5.64, 0.04, 53],
  [21.6, 7.27, 7.94, 21.75, 5.81, 3.24, 55],
];

function holdShipShot(s, wide, step, elapsed, aspect, pan, ambient, water) {
  const portrait = 1 - smoothstep(aspect, 0.4, 1.36);
  const narrow = 1 - smoothstep(aspect, 0.38, 0.55);
  const hand = operator(ambient);
  const sway = shipMotion(ambient);
  const index = MathUtils.euclideanModulo(step, deckCuts.length);
  let [x, y, z, tx, ty, tz, fov] = deckCuts[index];
  if (wide) {
    // Sight along the hull on a phone and across it on a wide screen.
    x = 43 + 54 * portrait;
    y = 27 + 16 * portrait;
    z = 62 - 27 * portrait;
    // The aft swimming platform projects beyond the waterline on the right.
    tx = 8.3 + 8.4 * portrait;
    ty = 6;
    tz = 0;
    const square = smoothstep(aspect, 0.67, 1.1) * (1 - smoothstep(aspect, 1.1, 1.58));
    fov = 43 + 12 * portrait + 9 * narrow + 5.5 * square;
  } else {
    y += 0.12 * portrait;
    fov += 13 * portrait + 4 * narrow;
  }
  s.shipX -= shipSpeed * elapsed;
  s.cameraSpeed = -shipSpeed;
  s.cameraX = s.shipX + x + hand.x;
  s.cameraZ = lane + z + hand.z;
  s.eye = water + y + hand.y + (wide ? 0 : sway.heave - x * sway.roll + z * sway.pitch);
  s.angle = Math.atan2(x - tx, z - tz) + hand.yaw + pan * aspect * 0.12;
  s.pitch = Math.atan2(ty - y, Math.hypot(x - tx, z - tz)) + hand.tilt;
  s.roll = hand.roll;
  s.fov = fov;
  s.horizon = wide ? 0.5 : 0.47;
  s.near = wide ? 0.95 : 0.085;
  s.focus = s.close = 0;
  s.reveal = 1;
  s.formLift = wide ? 0.04 : 0.105;
  s.djView = undefined;
  s.skateTime += elapsed;
  s.voyageTime += elapsed;
  // Both ends of the encounter sequence have everyone on their own marks.
  s.partyTime = MathUtils.euclideanModulo(s.partyTime, 54);
}

export function broadcast(run) {
  const frame = boothCamera();
  let lastLap, cuts, previousView, pinnedAt, pause = 0;
  return (t, aspect, pan, ambient, water, camera = 'auto', step = 0) => {
    const lap = Math.floor(t / broadcastPeriod);
    if (lap !== lastLap) {
      cuts = schedule(run, lap);
      lastLap = lap;
    }
    let route = t - lap * (broadcastPeriod - voyagePeriod);
    let insert;
    for (const cut of cuts) {
      if (t < cut.start) break;
      if (t < cut.start + cut.duration) {
        insert = cut;
        route -= t - cut.start;
        break;
      }
      route -= cut.duration;
    }
    const s = voyage(run, route, aspect, pan, ambient, water);
    const a = s.voyageTime;
    let cue = a;
    if (insert) {
      const elapsed = t - insert.start;
      const i = Math.floor(elapsed / take);
      const progress = elapsed / take - i;
      cue = insert.cue + elapsed;
      s.cameraSpeed = 0;
      const view = insert.views[i];
      frame(s, view, insert.reverse && view !== 'hands' ? 1 - progress : progress, aspect, pan, ambient, water);
    } else if (a >= 52.75 && a < 56.35) {
      // Leave room for the DJ's line and the front view of the raised arm.
      frame(s, 'hands', (a - 52.75) / 3.6, aspect, pan, ambient, water);
    } else if (a >= 59.15 && a < 63.55) {
      frame(s, 'floor', (a - 59.15) / 4.4, aspect, pan, ambient, water);
    }
    // Let a stopped shot keep playing. Rejoin the score on the next cut,
    // so a pause on the portrait never pushes the hand shot past the mix.
    const view = s.djView ?? (a >= 44 && a < 66 ? 'stage' : 'voyage');
    if (view !== previousView) {
      previousView = view;
      pause = ambient - t;
    }
    s.boothTime = cue + (ambient - t - pause);
    // Keep the cue clock shared across manual cuts. Pinning the current
    // dolly shot preserves its exact framing, including an off-centre lens.
    if (camera === 'auto') {
      pinnedAt = undefined;
    } else {
      pinnedAt ??= ambient;
      const elapsed = ambient - pinnedAt;
      s.partyTime = a + elapsed;
      if (camera === 'deck' || camera === 'ship') {
        holdShipShot(s, camera === 'ship', step, elapsed, aspect, pan, ambient, water);
      } else if (camera === 'roof' || camera === 'train') {
        holdTrainShot(run, s, camera === 'train', step, elapsed, aspect, pan, ambient);
      } else {
        s.cameraSpeed = 0;
        if (camera !== s.djView) frame(s, camera, 0.5, aspect, pan, ambient, water);
      }
    }
    return s;
  };
}
