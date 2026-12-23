import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three';
import { forearmRoll } from './gesture.js';
import { createDanceScore } from '../utils/danceScore.ts';
import { danceRig } from './danceRig.js';
import { meetingPose } from './encounters.js';

const { euclideanModulo } = MathUtils;
const { sin, cos, PI } = Math;
const armAngles = ['lift', 'sweep', 'bend', 'twist'];
const phrase = (x, start, end, fade) =>
  MathUtils.smootherstep(x, start, start + fade) * (1 - MathUtils.smootherstep(x, end - fade, end));

// Four transfers make one out-and-back phrase. Leave both feet on the
// deck for the sustained rolls. Step on the other phrases with only the
// unloaded foot, and alternate the direction of the next touch.
function floorStep(pose, spot, beat, energy, mood) {
  const activeMood = mood && mood.active !== false ? mood : null;
  const bounceScale = activeMood ? activeMood.bounceScale ?? 1 : 1;
  const swayScale = activeMood ? activeMood.swayScale ?? 1 : 1;
  const jumpScale = activeMood ? activeMood.jumpScale ?? 1 : 1;
  if (activeMood) {
    pose.jump *= jumpScale;
    pose.rebound *= jumpScale;
  }
  const { index, style, phase } = spot;
  const lead = index % 2 ? 1 : -1;
  const halfTime = (index + Math.floor(index / 7)) % 3 !== 1;
  const time = beat + phase + 0.16 * sin(index * 1.77);
  const count = time / (halfTime ? 2 : 1);
  const bar = Math.floor(count / 4);
  const u = count - 4 * bar;
  const drive = 0.76 + 0.24 * energy;
  const male = style >= 4;
  const width = (male ? 0.112 : 0.075) + 0.007 * sin(phase);
  const turn = PI * count + 0.07 * sin(2 * PI * count);
  const weight = -lead * sin(turn);
  const roll = -lead * cos(turn);
  const phrase = 0.25 * PI * count + phase;
  const orbit = 0.5 * PI * time + phase;
  const stepping = (bar + index) % 3 !== 0;
  const sideStep = stepping ? 0.031 * cos(phase + bar * 2.4) : 0;
  const forward = stepping ? 0.037 * sin(phase - bar * 1.5) : 0;
  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1;
    const foot = pose.feet[k];
    const local = u - (side === lead ? 0 : 1);
    const t = MathUtils.clamp((local - (local >= 2 ? 2 : 0) - 0.12) / 0.76, 0, 1);
    const blend = t ** 3 * (10 + t * (6 * t - 15));
    const travel = local >= 2 ? 1 - blend : blend;
    const lift = stepping && t < 1 ? sin(PI * t) ** 2 : 0;
    foot.x = side * width + sideStep * travel;
    foot.z = -0.057 + 0.021 * side * cos(phase) + forward * side * travel;
    foot.y = lift * (halfTime ? 0.005 : 0.012);
    foot.pitch = 0.033 * lift;
    foot.yaw = side * (0.087 + travel * forward * 2);
  }
  const wave = 0.5 + 0.5 * cos(phrase);
  // An accented hip rises on the planted side, while the other knee
  // releases. The upper body follows a fraction of a beat later.
  pose.x = drive * ((male ? 0.054 : 0.079) * weight + 0.013 * sin(orbit)) * swayScale;
  pose.z = -0.013 + 0.024 * roll + 0.012 * sin(2 * orbit - 0.6);
  pose.tilt = (male ? 0.054 : 0.101) * weight + 0.018 * roll;
  pose.yaw = drive * (0.22 * roll + 0.13 * sin(phrase) + 0.24 * pose.yaw);
  pose.sink = 0.035 + pose.rebound + 0.013 * (1 - weight ** 2) + 0.012 * wave
    + drive * (male ? 0.011 : 0.007) * cos(2 * PI * time - 0.67) * bounceScale;
  pose.lean = 0.052 * weight - 0.039 * roll + 0.026 * sin(phrase - 0.7);
  pose.pitch = 0.042 + 0.068 * sin(orbit - 0.71) + 0.23 * pose.pitch;
  pose.turn = 0.49 * pose.turn - 0.095 * roll + 0.11 * sin(phrase + 0.44);
  pose.shrug = 0.049 * sin(PI * time - 0.5 + phase) * bounceScale;
  pose.nod = (0.049 * sin(PI * time - 1.11 + phase) + 0.044 * cos(orbit)) * bounceScale;
  pose.capture = 0.23 + 0.09 * wave;
  pose.hipClearance = 0.29;
  pose.glance = 0;
  pose.attention = 0;
}

// A glance precedes the shoulder turn. The neighbour answers with a
// delayed nod and picks up the gesture, then both return to the music.
function exchange(pose, spot, beat) {
  const other = spot.friend ?? spot.partner;
  if (other === undefined) return;
  const first = Math.min(spot.index, other);
  const cycle = 24 + 4 * (first % 3);
  const cue = beat + first * 5.37;
  const reply = (Math.floor(cue / cycle) % 2 === 0) !== (spot.index === first);
  const t = euclideanModulo(cue, cycle) - (reply ? 1.18 : 0);
  if (t <= 0 || t >= 7) return;
  const look = phrase(t, 0, 6.7, 1.32);
  const follow = phrase(t, 0.48, 6.94, 1.67);
  const side = spot.glance ?? (spot.index === first ? 1 : -1);
  const accent = phrase(t, 1.28, 4.34, 1.13);
  const toward = spot.friend !== undefined ? side * 0.86 : 0;
  pose.turn += (toward * 0.43 - pose.turn * 0.51) * follow;
  pose.glance = (toward - pose.turn * 0.66) * look;
  pose.pitch += (reply ? 0.065 : 0.034) * follow;
  pose.nod += (reply ? 0.115 : 0.067) * sin(PI * (t - 1.4)) * accent;
  pose.shrug += side * 0.071 * accent;
  const hand = pose.arms[side > 0 ? 0 : 1];
  hand.lift += (0.95 - hand.lift) * 0.35 * accent;
  hand.bend += (1.42 - hand.bend) * 0.4 * accent;
}

// Both the detailed and the lightweight cast follow the same contacts.
export function createFloorScore() {
  const score = createDanceScore();
  const before = createDanceScore(), after = createDanceScore();
  return (beat, spot, energy, accent, hz, mood) => {
    const pose = score(beat, spot, energy, accent, hz);
    floorStep(pose, spot, beat, energy, mood);
    // Let gestures flow through the beat without freezing at each key.
    // Sample on both sides so a seek gives exactly the same arm position.
    const previous = before(beat - 0.36, spot, energy, accent, hz);
    const next = after(beat + 0.36, spot, energy, accent, hz);
    const activeMood = mood && mood.active !== false ? mood : null;
    const armScale = activeMood ? activeMood.armScale ?? 1 : 1;
    for (let side = 0; side < 2; side++) {
      const hand = pose.arms[side];
      hand.wrist = pose.wrist;
      for (const key of armAngles)
        hand[key] = 0.44 * hand[key] + 0.28 * (previous.arms[side][key] + next.arms[side][key]);
      if (activeMood && armScale !== 1) {
        hand.lift = Math.min(2.92, Math.max(0.08, 0.36 + (hand.lift - 0.36) * armScale));
        hand.sweep *= armScale;
      }
    }
    exchange(pose, spot, beat);
    if (spot.rally) {
      const w = spot.rally, cue = Math.PI * beat + spot.phase;
      pose.nod -= w * (0.12 + 0.062 * cos(cue));
      pose.pitch -= w * 0.078;
      pose.sink *= 1 - 0.46 * w;
      for (let k = 0; k < 2; k++) {
        const lift = w * (k === (spot.index & 1) || spot.index % 5 === 0 ? 1 : 0.25);
        const arm = pose.arms[k];
        arm.lift += (2.76 + 0.21 * cos(cue + k) - arm.lift) * lift;
        arm.bend += (0.41 + 0.25 * sin(cue) - arm.bend) * lift;
        arm.sweep += (0.43 + 0.19 * cos(cue) - arm.sweep) * lift;
        arm.wrist += 0.39 * sin(cue * 0.5) * lift;
      }
    }
    meetingPose(pose, spot, beat, energy);
    return pose;
  };
}

// All targets use the same metre-scale bind pose as the motion library.
// Solve in character space, before the deck or the ship is transformed.
export function partyMotion(bind) {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(bind, 3 * i).multiplyScalar(0.0001)
  );
  const lengths = rest.map((v, i) => (i === 0 ? 0 : v.distanceTo(rest[i - 1])));
  const softenRoll = forearmRoll(bind);
  const score = createFloorScore();
  const original = createDanceScore();
  const movement = danceRig(bind);
  const origin = new Vector3(),
    reach = new Vector3(),
    pole = new Vector3(),
    mid = new Vector3(),
    end = new Vector3();
  const from = new Vector3(),
    to = new Vector3(),
    pivot = new Vector3(),
    offset = new Vector3(),
    goal = new Vector3();
  const euler = new Euler(),
    q = new Quaternion(),
    rotation = new Quaternion(),
    m = new Matrix4(),
    delta = new Matrix4();

  function at(rig, i, out) {
    return out.copy(rest[i]).applyMatrix4(rig[i]);
  }
  function place(matrix, i, anchor, orientation) {
    offset.copy(rest[i]).applyQuaternion(orientation).negate().add(anchor);
    matrix.makeRotationFromQuaternion(orientation).setPosition(offset);
  }
  function aim(rig, i, anchor, target) {
    from.subVectors(rest[i + 1], rest[i]).transformDirection(rig[i]);
    to.subVectors(target, anchor).normalize();
    rotation.setFromUnitVectors(from, to);
    q.setFromRotationMatrix(rig[i]).premultiply(rotation);
    place(rig[i], i, anchor, q);
  }
  function limb(rig, i) {
    at(rig, i, origin);
    reach.subVectors(goal, origin);
    const a = lengths[i + 1],
      b = lengths[i + 2];
    const d = MathUtils.clamp(reach.length(), 0.055, a + b - 0.001);
    reach.normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    pole.addScaledVector(reach, -reach.dot(pole)).normalize();
    mid
      .copy(origin)
      .addScaledVector(reach, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
    aim(rig, i, origin, mid);
    aim(rig, i + 1, mid, goal);
    end.copy(rest[i + 2]).applyMatrix4(rig[i + 1]);
  }

  const originalArm = [new Quaternion(), new Quaternion(), new Quaternion()];
  function arm(rig, side, handX, handY, handZ, blend = 1) {
    const i = side === 1 ? 11 : 24,
      wrist = i + 2;
    if (blend < 1)
      for (let k = 0; k < 3; k++) originalArm[k].setFromRotationMatrix(rig[i + k]);
    limb(rig, i);
    if (blend < 1) {
      for (let k = 0; k < 2; k++) {
        q.setFromRotationMatrix(rig[i + k]);
        place(rig[i + k], i + k, origin, originalArm[k].slerp(q, blend));
        origin.copy(rest[i + k + 1]).applyMatrix4(rig[i + k]);
      }
      end.copy(origin);
    }
    from.subVectors(rest[wrist + 3], rest[wrist]).normalize();
    q.setFromUnitVectors(from, to.set(handX, handY, handZ).normalize());
    if (blend < 1) q.slerp(originalArm[2], 1 - blend);
    place(rig[wrist], wrist, end, q);
  }

  const loungeTorso = [1, 2, 3, 4, 5, 10, 11, 12, 13, 23, 24, 25, 26];
  function lean(rig, x, y, z) {
    at(rig, 0, pivot);
    q.setFromEuler(euler.set(x, y, z, 'YXZ'));
    offset.copy(pivot).applyQuaternion(q).negate().add(pivot);
    // Lounge guests start in one rest frame. Pose their fingers only
    // after the free wrist and the glass have reached their targets.
    m.makeRotationFromQuaternion(q).setPosition(offset).multiply(rig[0]);
    for (const j of loungeTorso) rig[j].copy(m);
  }

  // The upper-body pass also accepts an unmodified take with captured
  // foot contacts. In the live ensemble, step first sets the new contacts.
  function step(rig, spot, beat, energy, accent, hz, mood) {
    const pose = mood ? score(beat, spot, energy, accent, hz, mood) : score(beat, spot, energy, accent, hz);
    movement.step(rig, pose);
    return pose;
  }

  function dance(rig, mesh, spot, beat, energy, accent, pose) {
    pose ??= original(beat, spot, energy, accent);
    mesh.position.y = spot.y + 0.008 + pose.jump;
    movement.gesture(rig, pose, beat, spot.index);
    const p = spot.meeting;
    if (p?.amount && p.touch > 0) {
      // Both dancers reach for the same point in ship space with opposite
      // hands. Keep the elbow soft as their shoulders follow the music.
      const arc = PI * beat / 2 + p.index;
      const x = p.hand * (0.18 + 0.05 * sin(arc));
      const height = 1.26 + 0.08 * cos(arc);
      goal.set(x / mesh.scale.x, height / mesh.scale.y, (p.gap / 2 - 0.095) / mesh.scale.z);
      pole.set(p.hand * 0.41, -1, 0);
      // Only a meeting carries an articulated take through the wrist turn.
      const wrist = p.hand === 1 ? 13 : 26, tips = p.hand === 1 ? 32 : 37;
      delta.copy(rig[wrist]).invert();
      arm(rig, p.hand, 0, p.reply ? 0.19 : -0.19, 1, p.touch);
      delta.premultiply(rig[wrist]);
      for (let j = wrist + 1; j <= wrist + 5; j++) rig[j].premultiply(delta);
      for (let j = tips; j < tips + 5; j++) rig[j].premultiply(delta);
    }
    softenRoll(rig);
  }

  // Curl each finger around the glass. The thumb opposes the other four.
  const glassGrips = [1, -1].map(side => {
    const axis = new Vector3(0, side, 0);
    const bend = angle => new Quaternion().setFromAxisAngle(axis, angle);
    return Array.from({ length: 5 }, (_, j) =>
      [bend(j === 0 ? 0.34 : -0.24 - 0.05 * j), bend(j === 0 ? 0.34 : -0.83)]);
  });
  function grip(rig, side) {
    const wrist = side === 1 ? 13 : 26,
      tip = side === 1 ? 32 : 37,
      bends = glassGrips[side === 1 ? 0 : 1];
    rotation.setFromRotationMatrix(rig[wrist]);
    for (let j = 0; j < 5; j++) {
      const root = wrist + 1 + j;
      pivot.copy(rest[root]).applyMatrix4(rig[wrist]);
      place(rig[root], root, pivot, q.copy(rotation).premultiply(bends[j][0]));
      pivot.copy(rest[tip + j]).applyMatrix4(rig[root]);
      place(rig[tip + j], tip + j, pivot, q.setFromRotationMatrix(rig[root]).premultiply(bends[j][1]));
    }
  }
  const cup = new Vector3(),
    lip = new Vector3(),
    clink = new Vector3(),
    inverse = new Matrix4();
  function lounge(rig, mesh, spot, time, beat) {
    const { seat, index, heading, hand, offset: delay, toast, second } = spot;
    const clock = euclideanModulo(time + delay, 16);
    const cheers = seat ? 0 : phrase(clock, 4.58, 6.59, 0.82);
    const sip = phrase(clock - (second ? 2.04 : 0), 6.37, 9.83, 0.91);
    const listen = Math.sin(1.71 * time + index);
    const talk = Math.sin(3.43 * time + index * 2);
    const nod = Math.sin(beat * Math.PI + index);
    mesh.rotation.y = heading - 0.45 * hand * cheers + 0.082 * listen * (1 - cheers);
    mesh.updateMatrix();
    // Start the conversation from an upright stance. The hip pivot sits
    // above the cushion, with the feet hanging over the edge of the seat.
    const height = seat ? 0.724 / mesh.scale.y - rest[0].y : 0;
    rig[0].makeTranslation(0, height, 0);
    for (let s = 1; s >= -1; s -= 2) {
      const i = s === 1 ? 6 : 19;
      rig[i].copy(rig[0]);
      rig[i + 1].copy(rig[0]);
      if (seat) {
        pole.set(0.12 * s, 0.13, 1);
        goal.set(s * 0.148, 0.294 / mesh.scale.y, 0.396 + 0.027 * s * listen);
        limb(rig, i);
        offset.subVectors(end, rest[i + 2]);
        rig[i + 2].makeTranslation(offset.x, offset.y, offset.z);
      } else rig[i + 2].copy(rig[0]);
      rig[i + 3].copy(rig[i + 2]);
    }
    lean(
      rig,
      0.055 * listen + 0.103 * cheers + 0.084 * sip + 0.02 * nod,
      0.115 * hand * talk * (1 - cheers),
      0.064 * listen
    );
    at(rig, 4, pivot);
    q.setFromEuler(
      euler.set(
        0.063 * talk + 0.115 * sip - 0.042 * nod,
        hand * (0.19 * listen + 0.21 * phrase(clock, 10, 15, 1.5)),
        0.036 * talk
      )
    );
    offset.copy(pivot).applyQuaternion(q).negate().add(pivot);
    m.makeRotationFromQuaternion(q).setPosition(offset);
    rig[4].premultiply(m);
    rig[5].premultiply(m);

    // Let one guest finish before the other takes over the conversation.
    const chat = phrase(euclideanModulo(clock + (second ? 4 : 0), 8), 0.07, 3.96, 0.91)
      * (1 - Math.max(cheers, sip));
    goal.set(
      -hand * (0.245 + 0.119 * chat),
      height + 1.0 + 0.307 * chat + 0.035 * nod,
      0.178 + 0.146 * chat + 0.036 * talk
    );
    pole.set(-hand, -0.78, -0.31);
    const wrist = hand === 1 ? 26 : 13, tips = hand === 1 ? 37 : 32;
    delta.copy(rig[wrist]).invert();
    arm(rig, -hand, -hand * 0.36, -0.85 + 1.43 * chat, 0.68);
    // Apply the original wrist delta once to the shared rest transform
    // to preserve the same multiplication order for all ten joints.
    delta.premultiply(rig[wrist]).multiply(rig[1]);
    for (let j = 0; j < 5; j++) {
      rig[wrist + 1 + j].copy(delta);
      rig[tips + j].copy(delta);
    }

    // Both glasses meet at the same point in ship space. Only the straw
    // goes to the lips. The wrist follows it, never the other way round.
    cup.set(
      hand * (0.212 + 0.034 * talk),
      height + 1.133 + 0.038 * listen + 0.015 * nod,
      0.312 + 0.029 * talk
    );
    if (cheers > 0)
      cup.lerp(clink.copy(toast).applyMatrix4(inverse.copy(mesh.matrix).invert()), cheers);
    lip.set(0, 1.544, 0.066).applyMatrix4(rig[5]);
    lip.y -= 0.207;
    lip.z += 0.063;
    cup.lerp(lip, sip);
    goal.copy(cup);
    goal.x += hand * 0.049;
    goal.y -= 0.008;
    goal.z -= 0.078;
    pole.set(hand * 0.82, -1, 0.18);
    arm(rig, hand, hand * 0.025, 0.127, 1);
    grip(rig, hand);
    softenRoll(rig);
    return cup.sub(goal).add(end);
  }
  return { step, dance, lounge };
}
