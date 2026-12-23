import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';

const { sin, cos, PI } = Math;
const { lerp, smootherstep, euclideanModulo, clamp } = MathUtils;
export const surface = 1.069;
export const channel = 0.041;
export const wheel = 0.413;
export const djMark = { x: -15.93, y: 5.318, z: 0, heading: -Math.PI / 2, lift: 0.008 };

export function makeControls() {
  const list = [];
  for (const side of [-1, 1]) {
    const x = side * channel;
    list.push(
      { type: 'gain', x, z: 0.493 },
      { type: 'filter', x, z: 0.414 },
      { type: 'level', x, z: 0.322 },
      { type: 'cue', x: side * 0.249, z: 0.309 },
      { type: 'play', x: side * 0.249, z: 0.253 },
      { type: 'jog', x: side * wheel, z: 0.397 },
      { type: 'pad', x: side * 0.347, z: 0.256 }
    );
  }
  list.push({ type: 'cross', x: 0, z: 0.231 });
  for (const [i, c] of list.entries()) {
    c.joint = i + 1;
    c.top =
      { gain: 0.033, filter: 0.033, level: 0.023, cross: 0.023, jog: 0.034, pad: 0.007 }[c.type] ?? 0.008;
    c.position = new Vector3();
    c.angle = 0;
  }
  return list;
}

// Seconds from the approach to the booth. Each hand has a different score.
// A missing control denotes a gesture in the same frame as the mixer.
const phrases = [
  [
    [0.12, 1.81, 2],
    [2.4, 3.83, 1],
    [4.32, 5.13, 3],
    [5.66, 7.12, 5],
    [7.77, 9.41, 14],
    [10.08, 11.14, 'point'],
    [11.93, 13.19, 0],
    [13.88, 15.46, 2],
  ],
  [
    [0.31, 1.66, 'ear'],
    [2.28, 3.01, 11],
    [3.57, 4.94, 8],
    [5.54, 6.92, 9],
    [7.45, 8.05, 13],
    [8.78, 10.93, 'raise'],
    [11.64, 12.4, 10],
    [13.07, 14.95, 7],
  ],
];
const sweep = (u, a, b) => smootherstep(u, a, b);
const pulse = (t, a, b, d) => sweep(t, a, a + d) * (1 - sweep(t, b - d, b));
export const setTime = (t) => euclideanModulo(t - 48, 16);

// Each row hears the cue a little later. Keep the last cheers alive as
// the camera pulls back, even when the next mixing phrase has started.
export function crowdResponse(cue, guest, music) {
  if (guest.role !== 'dance' || guest.index % 4 === 2) return 0;
  const delay = 0.13 * (-guest.x - 18) + 0.34 * sin(guest.phase);
  const hold = 3.04 + (guest.index % 5) * 0.87;
  if (music?.playing && music.confidence > 0) {
    if (music.phase === 'breakdown' || music.phase === 'build') return 0;
    if (!Number.isFinite(music.dropAge) || music.dropAge >= 7) return 0;
    const u = music.dropAge - delay;
    if (u <= 0) return 0;
    const energyScale = 0.7 + 0.3 * clamp(music.energy ?? 0, 0, 1);
    return sweep(u, 0, 0.75) * (1 - sweep(u, hold, hold + 1.53)) * energyScale;
  }
  const t = euclideanModulo(cue - delay - 9.02, 16);
  return sweep(t, 0, 0.86) * (1 - sweep(t, hold, hold + 1.53));
}

export function controlPose(controls, pose, t) {
  for (let i = 0; i < controls.length; i++) {
    const c = controls[i];
    let { x, z } = c,
      y = surface,
      angle = 0;
    switch (i) {
      case 0:
        angle = 0.62 - 1.26 * pulse(t, 12.02, 13.1, 0.49);
        break;
      case 1:
        angle = -0.61 + 1.75 * pulse(t, 2.48, 3.77, 0.57);
        break;
      case 2:
        z += 0.048 * (sweep(t, 0.28, 1.65) - sweep(t, 14.03, 15.29) - 0.45);
        break;
      case 3:
        y -= 0.004 * pulse(t, 4.42, 5.06, 0.12);
        break;
      case 5:
        angle = 0.96 * pulse(t, 5.8, 7.02, 0.52);
        break;
      case 7:
        angle = 0.26 - 1.76 * pulse(t, 13.16, 14.86, 0.79);
        break;
      case 8:
        angle = -0.39 + 1.63 * pulse(t, 3.66, 4.87, 0.57);
        break;
      case 9:
        z += 0.047 * (0.54 - pulse(t, 5.64, 6.84, 0.56));
        break;
      case 10:
        y -= 0.004 * pulse(t, 11.73, 12.24, 0.13);
        break;
      case 11:
        y -= 0.004 * pulse(t, 2.34, 2.86, 0.13);
        break;
      case 13:
        y -= 0.004 * pulse(t, 7.51, 7.95, 0.11);
        break;
      case 14:
        x = 0.04 - 0.078 * pulse(t, 7.87, 9.32, 0.66);
        break;
    }
    c.angle = angle;
    c.press = (surface - y) / 0.004;
    c.position.set(x, y + c.top, z);
    pose[c.joint].makeRotationY(angle).setPosition(x, y, z);
  }
}

// Finger axes run from the wrist along +Z, palm down. Both the posed
// geometry and the contact solver use these lengths and knuckle offsets.
export const fingers = [
  [0.038, 0.024, 0.021],
  [0.041, 0.027, 0.022],
  [0.038, 0.025, 0.02],
  [0.03, 0.019, 0.018],
  [0.036, 0.029, 0.021],
];
export const armStart = (side) => (side < 0 ? 4 : 22);
const upperArm = 0.321, lowerArm = 0.281;
export function knuckle(side, digit, out) {
  if (digit === 4) return out.set(-side * 0.036, -0.014, 0.036);
  return out.set(
    side * (digit - 1.5) * 0.021,
    -0.003 * Math.abs(digit - 1),
    0.085 - 0.004 * (digit - 1) ** 2
  );
}
const bend = {
  press: [0.19, 0.33, 0.2],
  turn: [0.72, 1.08, 0.7],
  hold: [0.28, 0.58, 0.41],
  flat: [0.065, 0.17, 0.07],
  open: [0.05, 0.085, 0.043],
  point: [0.03, 0.08, 0.04],
};
const fingerType = (type) =>
  type === 'gain' || type === 'filter'
    ? 'turn'
    : type === 'level' || type === 'cross'
      ? 'hold'
      : type === 'jog' || type === 'ear'
        ? 'flat'
        : type === 'point'
          ? 'point'
          : type === 'raise'
            ? 'open'
            : 'press';

const thumbTurn = (k) => (k === 'turn' ? -0.53 : k === 'open' ? -0.93 : -0.65);
const thumbBend = [0.19, 0.19, 0.16],
  flatThumb = [0.014, 0.078, 0.053],
  foldedThumb = [0.44, 0.3, 0.44],
  restBend = [0.44, 0.83, 0.47];
function handPlan(side, track, controls, pose) {
  const start = armStart(side);
  const a = { p: new Vector3(), q: new Quaternion() },
    b = { p: new Vector3(), q: new Quaternion() };
  const palm = new Vector3(),
    q = new Quaternion(),
    euler = new Euler(),
    bone = new Quaternion();
  const pivot = new Vector3(),
    tip = new Vector3(),
    temp = new Vector3(),
    approach = new Vector3();
  const elbow = new Vector3(),
    axis = new Vector3(),
    pole = new Vector3(),
    facing = new Vector3();
  const monitor = new Quaternion().setFromRotationMatrix(
    new Matrix4().set(0, side, 0, 0, 0, 0, 1, 0, side, 0, 0, 0, 0, 0, 0, 1)
  );
  const lateral = new Vector3(),
    forward = new Vector3(),
    wrist = new Vector3(),
    root = new Vector3();
  const arm = { side, wrist, elbow, root, tip };

  // Place the thumb opposite the index on the actual 26 mm knob. Solve the
  // opposition once in palm coordinates, then carry it through the wrist turn.
  const pinch = knuckle(side, 0, new Vector3());
  const direction = new Vector3(0, 0, 1);
  for (let i = 0; i < 3; i++) {
    bone.multiply(q.setFromEuler(euler.set(bend.turn[i], i ? 0 : -0.06 * side, 0, 'YXZ')));
    pinch.add(temp.set(0, 0, fingers[0][i]).applyQuaternion(bone));
  }
  pinch.x -= side * 0.04;
  pinch.sub(knuckle(side, 4, pivot));
  const l = pinch.length(),
    thumb = fingers[4];
  const along = (l * l + thumb[0] ** 2 - (thumb[1] + thumb[2]) ** 2) / (2 * l);
  const mid = pinch.clone().normalize().multiplyScalar(along);
  pole
    .set(-side, -0.5, 0)
    .addScaledVector(pinch, -pole.dot(pinch) / (l * l))
    .normalize();
  mid.addScaledVector(pole, Math.sqrt(Math.max(0, thumb[0] ** 2 - along ** 2)));
  const thumbBase = new Quaternion().setFromUnitVectors(direction, mid.clone().normalize());
  const thumbEnd = new Quaternion().setFromUnitVectors(direction, pinch.sub(mid).normalize());
  const thumbPose = new Quaternion();
  function digits(kind, d, i) {
    if (d === 4) return (kind === 'turn' ? foldedThumb : kind === 'flat' ? flatThumb : thumbBend)[i];
    if (d === 0 || kind === 'flat' || kind === 'open') return bend[kind][i];
    const curl = kind === 'point' ? 1 : kind === 'press' ? -0.13 : 0.26;
    return restBend[i] * (curl + 0.39 + 0.05 * d);
  }
  function fingersAt(from, to, mix, base, rotation, write) {
    for (let d = 0; d < (write ? 5 : 1); d++) {
      knuckle(side, d, pivot).applyQuaternion(rotation).add(base);
      bone.copy(rotation);
      for (let i = 0; i < 3; i++) {
        const pitch = lerp(digits(from, d, i), digits(to, d, i), mix);
        const yaw =
          d === 4
            ? i
              ? 0.46 * side
              : side * lerp(thumbTurn(from), thumbTurn(to), mix)
            : i
              ? 0
              : (d - 1.5) * side * (0.04 + 0.083 * lerp(+(from === 'open'), +(to === 'open'), mix));
        bone.multiply(q.setFromEuler(euler.set(pitch, yaw, 0, 'YXZ')));
        if (d === 4) {
          const close = lerp(+(from === 'turn'), +(to === 'turn'), mix);
          thumbPose.copy(rotation).multiply(i ? thumbEnd : thumbBase);
          bone.slerp(thumbPose, close);
        }
        if (write) pose[start + 3 + 3 * d + i].makeRotationFromQuaternion(bone).setPosition(pivot);
        pivot.add(temp.set(0, 0, fingers[d][i]).applyQuaternion(bone));
      }
      if (!d) tip.copy(pivot);
    }
  }
  function target(id, out, beat, head) {
    const c = controls[id],
      kind = fingerType(c?.type ?? id);
    out.kind = kind;
    if (id === 'ear') {
      out.q.copy(monitor).multiply(q.setFromEuler(euler.set(0, -side * 1.16, 0)));
      out.p.set(side * 0.12, -0.028, 0.047).applyMatrix4(head);
      out.q.premultiply(q.setFromRotationMatrix(head));
      out.p.sub(temp.set(0, -0.021, 0.067).applyQuaternion(out.q));
    } else if (id === 'raise' || id === 'point') {
      const high = id === 'raise',
        wave = sin(beat * PI * 0.5);
      out.p.set(
        side * ((high ? 0.345 : 0.37) + 0.067 * wave),
        (high ? 1.937 : 1.75) + 0.047 * cos(PI * beat),
        0.185 + 0.055 * wave
      );
      out.q.setFromEuler(euler.set(high ? -1.29 : -0.82, side * (-0.12 + 0.17 * wave), side * 0.23, 'YXZ'));
    } else {
      const turn = kind === 'turn',
        jog = kind === 'flat';
      // Start on the near side of each control. Split a long filter turn
      // between the pinch and a small roll of the pads against the knurl.
      const yaw = turn ? -side * 0.54 + 0.31 * c.angle
        : jog ? side * 0.08 : kind === 'hold' ? -side * (id === 14 ? 0.82 : 0.68)
        : id === 13 ? 0.07 * side : -side * 0.27;
      out.q.setFromEuler(euler.set(turn ? 0.22 : jog ? 0.21 : kind === 'hold' ? 0.19 : 0.29,
        yaw, turn ? 0 : 0.055 * side, 'YXZ'));
      approach.set(0, 0, 0);
      fingersAt(kind, kind, 0, approach, out.q, false);
      out.p.copy(c.position);
      if (jog) out.p.add(temp.set(0.059 * sin(c.angle), 0, 0.059 * cos(c.angle)));
      if (turn) out.p.add(temp.set(0.02 * side * cos(yaw), -0.015, -0.02 * side * sin(yaw)));
      out.p.y += 0.0075;
      out.p.sub(tip);
    }
  }
  function span(index, from, to) {
    facing.subVectors(from, to).normalize();
    forward.crossVectors(axis, pole).normalize();
    lateral.crossVectors(facing, forward);
    pose[index].makeBasis(lateral, facing, forward).setPosition(from);
  }
  function solve(blend, actionId, beat) {
    wrist.lerpVectors(a.p, b.p, blend);
    const arch = 4 * blend * (1 - blend);
    const salute = a.kind === 'point' || b.kind === 'point' || a.kind === 'open' || b.kind === 'open';
    wrist.y += arch * (salute ? 0.053 : 0.078);
    wrist.x += arch * side * (salute ? 0.107 : a.kind === 'flat' || b.kind === 'flat' ? 0.097 : 0.044);
    wrist.z += arch * (salute ? 0.132 : 0.068);
    // Let the clavicle follow the reach. The cueing side hikes as the
    // elbow rises, the working shoulder glides forward over the deck.
    const lift = sweep(wrist.y, 1.26, 1.96);
    root.y += 0.047 * lift;
    root.z += 0.043 * sweep(wrist.z, 0.12, 0.51) + 0.013 * lift;
    root.x += side * (0.01 * lift - 0.018 * sweep(0.20 - wrist.x * side, 0, 0.26));
    palm.copy(root);
    axis.subVectors(wrist, palm);
    const upper = upperArm, fore = lowerArm;
    const r = clamp(axis.length(), upper - fore + 0.001, upper + fore - 0.001);
    axis.normalize();
    wrist.copy(palm).addScaledVector(axis, r);
    const along = (r * r + upper * upper - fore * fore) / (2 * r);
    const cue =
      (a.kind === 'flat' && a.p.y > 1.4 ? 1 - blend : 0) + (b.kind === 'flat' && b.p.y > 1.4 ? blend : 0);
    pole.set(side * (0.96 + 0.58 * cue), -1.08 + 0.39 * cue, -0.68 + 2.21 * cue);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    elbow
      .copy(palm)
      .addScaledVector(axis, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, upper * upper - along * along)));
    span(start, palm, elbow);
    span(start + 1, elbow, wrist);
    b.q.slerp(a.q, 1 - blend);
    // During a transfer let the relaxed palm follow the forearm. Keep the
    // authored orientation at contact, including the opposing thumb.
    if (arch > 0) {
      forward.subVectors(wrist, elbow).normalize();
      lateral.copy(direction).applyQuaternion(b.q);
      q.setFromUnitVectors(lateral, forward);
      b.q.premultiply(bone.identity().slerp(q, 0.56 * arch));
    }
    pose[start + 2].makeRotationFromQuaternion(b.q).setPosition(wrist);
    fingersAt(a.kind, b.kind, blend, wrist, b.q, true);
    arm.action = blend === 1 ? actionId : null;
  }
  arm.move = (t, beat, head) => {
    let j = 0;
    while (j < track.length && t > track[j][1]) j++;
    const next = track[j % track.length],
      prev = track[(j + track.length - 1) % track.length];
    const end = prev[1] - (j === 0 ? 16 : 0),
      begin = next[0] + (j === track.length ? 16 : 0);
    const blend = sweep(t, end, begin);
    target(next[2], b, beat, head);
    if (blend < 1) target(prev[2], a, beat, head);
    else {
      a.p.copy(b.p);
      a.q.copy(b.q);
      a.kind = b.kind;
    }
    solve(blend, next[2], beat);
  };
  let fromId = null,
    toId = null,
    transferAge = 0,
    transferDur = 0.5,
    useSnap = false,
    snapKind = null,
    lastKind = null,
    initialized = false;
  const snapP = new Vector3(),
    snapQ = new Quaternion(),
    lastWrist = new Vector3(),
    lastQ = new Quaternion();
  arm.resetLive = () => {
    initialized = false;
    fromId = toId = null;
    transferAge = 0;
    useSnap = false;
  };
  arm.moveLive = (desiredId, beat, head, dt) => {
    target(desiredId, b, beat, head);
    if (!initialized) {
      fromId = toId = desiredId;
      transferAge = transferDur = 0.5;
      useSnap = false;
      initialized = true;
    } else if (desiredId !== toId) {
      snapP.copy(lastWrist);
      snapQ.copy(lastQ);
      snapKind = lastKind ?? b.kind;
      useSnap = true;
      const dist = snapP.distanceTo(b.p);
      const salute = snapKind === 'point' || b.kind === 'point' || snapKind === 'open' || b.kind === 'open';
      transferDur = clamp(salute ? 0.56 + dist * 0.12 : 0.42 + dist * 0.28, 0.42, 0.62);
      transferAge = 0;
      fromId = toId;
      toId = desiredId;
    }
    transferAge = Math.min(transferDur, transferAge + dt);
    const blend = transferDur > 0 ? sweep(transferAge / transferDur, 0, 1) : 1;
    if (blend < 1) {
      if (useSnap) {
        a.p.copy(snapP);
        a.q.copy(snapQ);
        a.kind = snapKind;
      } else {
        target(fromId, a, beat, head);
      }
    } else {
      a.p.copy(b.p);
      a.q.copy(b.q);
      a.kind = b.kind;
      useSnap = false;
    }
    solve(blend, toId, beat);
    lastWrist.copy(wrist);
    lastQ.copy(b.q);
    lastKind = blend >= 0.5 ? b.kind : a.kind;
  };
  return arm;
}

const breakdownL = [0, 1, 2];
const breakdownR = ['ear', 8, 7];
const buildL = [5, 2, 3];
const buildR = [9, 10, 13];
const grooveL = [2, 1, 5, 0, 14, 3];
const grooveR = ['ear', 8, 9, 11, 7, 13, 10];

export function performance(poses, desk) {
  const controls = makeControls();
  const hands = phrases.map((track, i) => handPlan(i ? 1 : -1, track, controls, poses));
  const rotation = new Quaternion(),
    angles = new Euler(),
    head = new Vector3(),
    hips = new Vector3();
  const liveCtrl = controls.map(() => ({ angle: 0, dx: 0, dz: 0, dy: 0 }));
  let wasLive = false,
    lastClock = null,
    dropVariant = 0,
    lastPhase = 'groove',
    smoothHype = 0,
    smoothListen = 0,
    smoothLook = 0,
    smoothWheel = 0,
    smoothHeadYaw = 0;
  const state = { controls, hands, poses, desk, head, update };

  function liveControlPose(dt, phase, beat, energy, dropAge, timeToDrop, leftId, rightId) {
    const downbeat = cos(2 * PI * beat);
    const wave = sin(beat * PI * 0.25);
    const slow = sin(beat * PI * 0.125);
    const preDrop = phase === 'build' && timeToDrop != null && timeToDrop < 0.75;
    const dropSnap = phase === 'drop' && dropAge < 0.45;
    const knobK = 1 - Math.exp(-dt * 7);
    const faderK = 1 - Math.exp(-dt * 9);
    const pressK = 1 - Math.exp(-dt * 22);

    for (let i = 0; i < controls.length; i++) {
      const c = controls[i];
      const s = liveCtrl[i];
      let ta = s.angle,
        tdx = 0,
        tdz = s.dz,
        tdy = 0;
      let k = knobK;

      switch (i) {
        case 0: // left LOW
          ta = phase === 'breakdown' ? -0.64 : phase === 'build' ? 0.12 + 0.32 * energy : phase === 'drop' ? 0.56 : 0.38 * wave;
          break;
        case 1: // left COLOR filter
          ta =
            phase === 'breakdown'
              ? 0.75 * wave
              : phase === 'build'
                ? -0.45 + 1.05 * clamp(1 - (timeToDrop ?? 1.5) / 2, 0, 1)
                : phase === 'drop'
                  ? 0
                  : 0.5 * wave;
          break;
        case 2: // left level fader
          k = faderK;
          tdz = phase === 'breakdown' ? 0.014 : phase === 'build' ? -0.02 : phase === 'drop' ? -0.018 : 0.012 * slow;
          break;
        case 3: // left CUE
          k = pressK;
          tdy = leftId === 3 && downbeat > 0.25 ? -0.004 : 0;
          break;
        case 5: // left jog
          ta = leftId === 5 ? 0.55 * sin(beat * PI * 0.5) : 0;
          break;
        case 7: // right LOW
          ta = phase === 'breakdown' ? -0.6 : phase === 'build' ? 0.1 + 0.3 * energy : phase === 'drop' ? 0.5 : 0.3 * sin(beat * PI * 0.25 + 1.2);
          break;
        case 8: // right COLOR filter
          ta =
            phase === 'breakdown'
              ? -0.25 + 0.75 * wave
              : phase === 'build'
                ? -0.35 + 0.9 * clamp(1 - (timeToDrop ?? 1.5) / 2, 0, 1)
                : phase === 'drop'
                  ? 0
                  : 0.45 * sin(beat * PI * 0.25 + 0.9);
          break;
        case 9: // right level fader
          k = faderK;
          tdz = phase === 'breakdown' ? 0.016 : phase === 'build' ? -0.018 : phase === 'drop' ? -0.02 : 0.01 * cos(beat * PI * 0.125);
          break;
        case 10: // right CUE
          k = pressK;
          tdy = rightId === 10 && downbeat > 0.25 ? -0.004 : 0;
          break;
        case 11: // right PLAY
          k = pressK;
          tdy =
            rightId === 11 && ((dropSnap && (dropAge < 0.28 || downbeat > -0.1)) || (phase === 'groove' && downbeat > 0.35))
              ? -0.004
              : 0;
          break;
        case 13: // right pad
          k = pressK;
          tdy =
            rightId === 13 && ((dropSnap && (dropAge < 0.28 || downbeat > -0.1)) || (phase === 'groove' && downbeat > 0.3))
              ? -0.004
              : 0;
          break;
        case 14: // crossfader
          k = faderK;
          tdx = preDrop ? 0.036 : dropSnap ? -0.036 * (downbeat > -0.2 ? 1 : 0.4) : 0.032 * slow;
          break;
        default:
          tdx = 0;
          tdz = 0;
          tdy = 0;
          break;
      }

      s.angle += (ta - s.angle) * k;
      s.dx += (tdx - s.dx) * k;
      s.dz += (tdz - s.dz) * k;
      s.dy += (tdy - s.dy) * k;
      if (i !== 14) s.dx = 0;
      if (i !== 2 && i !== 9) s.dz = 0;
      if (i !== 3 && i !== 10 && i !== 11 && i !== 13) s.dy = 0;

      const x = c.x + s.dx;
      const y = surface + s.dy;
      const z = c.z + s.dz;
      c.angle = s.angle;
      c.press = clamp((surface - y) / 0.004, 0, 1);
      c.position.set(x, y + c.top, z);
      desk[c.joint].makeRotationY(s.angle).setPosition(x, y, z);
    }
  }

  function update(time, beat, energy, clock, music) {
    const live = Boolean(music?.playing && music.confidence > 0);
    if (!live) {
      if (wasLive) {
        wasLive = false;
        lastClock = null;
        for (const hand of hands) hand.resetLive();
      }
      const t = setTime(time),
        swing = sin(PI * beat * 0.5),
        nod = cos(2 * PI * beat - 0.48);
      controlPose(controls, desk, t);
      const hype = pulse(t, 8.12, 11.77, 0.86);
      const listen = pulse(t, 0.05, 2.08, 0.38);
      const look = pulse(t, 1.58, 3.42, 0.58) + pulse(t, 6.48, 7.59, 0.48) + hype;
      const drive = 0.64 + 0.36 * energy;
      const weight = sin(PI * beat * 0.5 + 0.32);
      const breath = sin(clock * 1.71 + 0.3 * sin(clock * 0.57));
      const wheelReach = pulse(t, 5.13, 7.77, 0.59);
      const load = 0.5 + 0.5 * cos(2 * PI * beat + 0.24);
      hips.set(0.029 * weight - 0.024 * wheelReach,
        0.969 - drive * (0.017 * load + 0.009 * (1 - weight * weight)) + 0.008 * hype,
        -0.011 - 0.009 * load * drive);
      rotation.setFromEuler(angles.set(0.018, -0.059 * weight, -0.031 * weight, 'YXZ'));
      poses[3].makeRotationFromQuaternion(rotation).setPosition(hips);
      const lean = 0.129 + 0.028 * swing - 0.139 * look + 0.011 * breath + 0.024 * wheelReach;
      const twist = 0.105 * swing + 0.105 * listen - 0.115 * hype - 0.089 * wheelReach;
      rotation.setFromEuler(angles.set(lean, twist, 0.034 * cos(PI * 0.5 * beat + 0.75), 'YXZ'));
      poses[1].makeRotationFromQuaternion(rotation).setPosition(hips);
      head.set(0, 0.714, 0.032).applyMatrix4(poses[1]);
      const pitch = 0.354 - 0.365 * look + 0.058 * drive * cos(PI * beat - 0.37) + 0.029 * nod + 0.01 * breath;
      const yaw = 0.125 * sin(PI * t * 0.5) + 0.39 * pulse(t, 1.49, 3.9, 0.86) - 0.24 * hype
        - 0.29 * pulse(t, 4.93, 7.47, 0.56) + 0.23 * pulse(t, 7.12, 8.32, 0.44);
      rotation.setFromEuler(angles.set(pitch, yaw, 0.055 * swing - 0.13 * listen, 'YXZ'));
      poses[2].makeRotationFromQuaternion(rotation).setPosition(head);
      for (const hand of hands) {
        hand.root
          .set(hand.side * 0.188, 0.5 + 0.013 * cos(beat * PI + 0.6 * hand.side), 0.004)
          .applyMatrix4(poses[1]);
        hand.move(t, beat, poses[2]);
      }
      state.hype = hype;
      state.smile = 0.24 + 0.69 * look;
      state.blink = pulse(euclideanModulo(clock + 0.36 * sin(clock * 0.47), 4.15), 1.83, 2.04, 0.094);
      return;
    }

    let dt = 1 / 60;
    if (!wasLive) {
      wasLive = true;
      lastClock = clock;
      for (let i = 0; i < controls.length; i++) {
        const c = controls[i];
        liveCtrl[i].angle = c.angle || 0;
        liveCtrl[i].dx = c.position.x - c.x;
        liveCtrl[i].dz = c.position.z - c.z;
        liveCtrl[i].dy = c.position.y - c.top - surface;
      }
      for (const hand of hands) hand.resetLive();
      smoothHype = state.hype ?? 0;
      smoothListen = 0;
      smoothLook = 0;
      smoothWheel = 0;
      smoothHeadYaw = 0;
    } else if (lastClock !== null) {
      const rawDt = clock - lastClock;
      dt = rawDt > 0 ? Math.min(rawDt, 0.1) : 0;
      lastClock = clock;
    }

    const phase = music.phase ?? 'groove';
    const dropAge = Number.isFinite(music.dropAge) ? music.dropAge : Infinity;
    const timeToDrop = music.timeToDrop ?? null;
    if (phase === 'drop' && lastPhase !== 'drop') dropVariant++;
    lastPhase = phase;

    let leftId, rightId;
    if (phase === 'breakdown') {
      const idx = euclideanModulo(Math.floor(beat / 4), breakdownL.length);
      leftId = breakdownL[idx];
      rightId = breakdownR[idx];
    } else if (phase === 'build') {
      if (timeToDrop !== null && timeToDrop < 0.75) {
        leftId = dropVariant % 2 === 0 ? 14 : 2;
        rightId = dropVariant % 2 === 0 ? 11 : 13;
      } else {
        const idx = euclideanModulo(Math.floor(beat / 2), buildL.length);
        leftId = buildL[idx];
        rightId = buildR[idx];
      }
    } else if (phase === 'drop') {
      if (dropAge < 0.45) {
        leftId = dropVariant % 2 === 0 ? 14 : 2;
        rightId = dropVariant % 2 === 0 ? 11 : 13;
      } else if (dropAge < 2.8) {
        rightId = 'raise';
        leftId = dropAge >= 0.75 && dropAge < 2.2 ? 'point' : dropAge < 0.75 ? 2 : 1;
      } else {
        leftId = dropAge < 3.2 ? 2 : 1;
        rightId = dropAge < 3.2 ? 9 : 8;
      }
    } else {
      leftId = grooveL[euclideanModulo(Math.floor(beat / 4), grooveL.length)];
      rightId = grooveR[euclideanModulo(Math.floor((beat + 2) / 4), grooveR.length)];
    }

    const targetHype = phase === 'drop' && dropAge >= 0.45 && dropAge < 2.8 ? 1 : 0;
    const targetListen = rightId === 'ear' ? 1 : phase === 'breakdown' ? 0.55 : 0;
    const targetLook =
      phase === 'drop' && dropAge >= 0.45 && dropAge < 2.8
        ? 1
        : phase === 'build'
          ? 0.45
          : phase === 'breakdown'
            ? 0.1
            : 0.25;
    const targetWheel = leftId === 5 ? (rightId === 'ear' ? 0.25 : 0.85) : 0;
    const targetYaw =
      phase === 'drop' && dropAge >= 0.45 && dropAge < 2.8
        ? -0.2
        : rightId === 'ear'
          ? 0.08
          : leftId === 5
            ? -0.2
            : 0.12 * sin(beat * PI * 0.25);

    const postK = 1 - Math.exp(-dt * 5.2);
    smoothHype += (targetHype - smoothHype) * postK;
    smoothListen += (targetListen - smoothListen) * postK;
    smoothLook += (targetLook - smoothLook) * postK;
    smoothWheel += (targetWheel - smoothWheel) * postK;
    smoothHeadYaw += (targetYaw - smoothHeadYaw) * postK;

    liveControlPose(dt, phase, beat, energy, dropAge, timeToDrop, hands[0].action, hands[1].action);

    const swing = sin(PI * beat * 0.5),
      nod = cos(2 * PI * beat - 0.48);
    const liveEnergy = clamp(music.energy ?? energy, 0, 1);
    const calm = phase === 'breakdown' ? 0.45 : phase === 'build' ? 0.8 : 1;
    const drive = (0.48 + 0.52 * liveEnergy) * calm;
    const weight = sin(PI * beat * 0.5 + 0.32);
    const breath = sin(clock * 1.71 + 0.3 * sin(clock * 0.57));
    const load = 0.5 + 0.5 * cos(2 * PI * beat + 0.24);
    hips.set(0.025 * weight * calm - 0.02 * smoothWheel,
      0.969 - drive * (0.015 * load + 0.008 * (1 - weight * weight)) + 0.008 * smoothHype,
      -0.011 - 0.008 * load * drive);
    rotation.setFromEuler(angles.set(0.018, -0.052 * weight * calm, -0.026 * weight * calm, 'YXZ'));
    poses[3].makeRotationFromQuaternion(rotation).setPosition(hips);
    const lean = 0.125 + 0.024 * swing * calm - 0.125 * smoothLook + 0.011 * breath + 0.02 * smoothWheel;
    const twist = 0.088 * swing * calm + 0.092 * smoothListen - 0.1 * smoothHype - 0.075 * smoothWheel;
    rotation.setFromEuler(angles.set(lean, twist, 0.028 * cos(PI * 0.5 * beat + 0.75) * calm, 'YXZ'));
    poses[1].makeRotationFromQuaternion(rotation).setPosition(hips);
    head.set(0, 0.714, 0.032).applyMatrix4(poses[1]);
    const pitch = 0.34 - 0.32 * smoothLook + 0.055 * drive * cos(PI * beat - 0.37) + 0.026 * nod * calm + 0.01 * breath;
    rotation.setFromEuler(angles.set(pitch, smoothHeadYaw, 0.048 * swing * calm - 0.11 * smoothListen, 'YXZ'));
    poses[2].makeRotationFromQuaternion(rotation).setPosition(head);

    hands[0].root
      .set(hands[0].side * 0.188, 0.5 + 0.012 * cos(beat * PI + 0.6 * hands[0].side) * calm, 0.004)
      .applyMatrix4(poses[1]);
    hands[0].moveLive(leftId, beat, poses[2], dt);
    hands[1].root
      .set(hands[1].side * 0.188, 0.5 + 0.012 * cos(beat * PI + 0.6 * hands[1].side) * calm, 0.004)
      .applyMatrix4(poses[1]);
    hands[1].moveLive(rightId, beat, poses[2], dt);

    state.hype = smoothHype;
    state.smile = 0.22 + 0.68 * smoothLook;
    state.blink = pulse(euclideanModulo(clock + 0.36 * sin(clock * 0.47), 4.15), 1.83, 2.04, 0.094);
  }
  return state;
}
