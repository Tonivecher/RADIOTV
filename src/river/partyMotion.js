import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three';
import { forearmRoll } from './gesture.js';
import { createDanceScore } from '../utils/danceScore.ts';
import { danceRig } from './danceRig.js';

const { euclideanModulo } = MathUtils;
const phrase = (x, start, end, fade) =>
  MathUtils.smootherstep(x, start, start + fade) * (1 - MathUtils.smootherstep(x, end - fade, end));

// All targets use the same metre-scale bind pose as the motion library.
// Solve in character space, before the deck or the ship is transformed.
export function partyMotion(bind) {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(bind, 3 * i).multiplyScalar(0.0001)
  );
  const lengths = rest.map((v, i) => (i === 0 ? 0 : v.distanceTo(rest[i - 1])));
  const softenRoll = forearmRoll(bind);
  const score = createDanceScore();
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

  function arm(rig, side, handX, handY, handZ) {
    const i = side === 1 ? 11 : 24,
      wrist = i + 2;
    limb(rig, i);
    // Keep the bases and tips of all five fingers attached as the palm turns.
    delta.copy(rig[wrist]).invert();
    from.subVectors(rest[wrist + 3], rest[wrist]).normalize();
    q.setFromUnitVectors(from, to.set(handX, handY, handZ).normalize());
    place(rig[wrist], wrist, end, q);
    delta.premultiply(rig[wrist]);
    for (let j = wrist + 1; j <= wrist + 5; j++) rig[j].premultiply(delta);
    const tips = side === 1 ? 32 : 37;
    for (let j = tips; j < tips + 5; j++) rig[j].premultiply(delta);
  }

  function lean(rig, x, y, z) {
    at(rig, 0, pivot);
    q.setFromEuler(euler.set(x, y, z, 'YXZ'));
    offset.copy(pivot).applyQuaternion(q).negate().add(pivot);
    m.makeRotationFromQuaternion(q).setPosition(offset);
    for (let j = 1; j < 42; j++) {
      if (j === 6 || j === 19) j += 4;
      rig[j].premultiply(m);
    }
  }

  // The upper-body pass also accepts an unmodified take with captured
  // foot contacts. In the live ensemble, step first sets the new contacts.
  function step(rig, spot, beat, energy, accent, hz) {
    const pose = score(beat, spot, energy, accent, hz);
    // Compress the whole step in deck space, including the planted interval.
    for (const foot of pose.feet) foot.x *= 0.62;
    pose.x *= 0.76;
    pose.sink *= 0.81;
    pose.yaw += 0.09 * Math.sin(0.5 * Math.PI * beat + spot.phase);
    movement.step(rig, pose);
    return pose;
  }

  function dance(rig, mesh, spot, beat, energy, accent, pose) {
    if (spot.role === 'dj') return softenRoll(rig);
    pose ??= score(beat, spot, energy, accent);
    mesh.position.y = spot.y + 0.008 + pose.jump;
    movement.gesture(rig, pose, beat, spot.index);
    softenRoll(rig);
  }

  // Curl each finger around the glass. The thumb opposes the other four.
  function grip(rig, side) {
    const wrist = side === 1 ? 13 : 26,
      tip = side === 1 ? 32 : 37;
    for (let j = 0; j < 5; j++) {
      const root = wrist + 1 + j;
      for (let k = 0; k < 2; k++) {
        const bone = k === 0 ? root : tip + j;
        const parent = k === 0 ? wrist : root;
        pivot.copy(rest[bone]).applyMatrix4(rig[parent]);
        const angle = j === 0 ? 0.34 : k === 0 ? -0.24 - 0.05 * j : -0.83;
        rotation.setFromAxisAngle(to.set(0, side, 0), angle);
        q.setFromRotationMatrix(rig[parent]).premultiply(rotation);
        place(rig[bone], bone, pivot, q);
      }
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
    for (const bone of rig) bone.makeTranslation(0, height, 0);
    if (seat)
      for (let s = 1; s >= -1; s -= 2) {
        const i = s === 1 ? 6 : 19;
        pole.set(0.12 * s, 0.13, 1);
        goal.set(s * 0.148, 0.294 / mesh.scale.y, 0.396 + 0.027 * s * listen);
        limb(rig, i);
        offset.subVectors(end, rest[i + 2]);
        rig[i + 2].makeTranslation(offset.x, offset.y, offset.z);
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

    const chat = phrase(euclideanModulo(time + index, 6.4), 0.15, 4.53, 1.05);
    goal.set(
      -hand * (0.245 + 0.119 * chat),
      height + 1.0 + 0.307 * chat + 0.035 * nod,
      0.178 + 0.146 * chat + 0.036 * talk
    );
    pole.set(-hand, -0.78, -0.31);
    arm(rig, -hand, -hand * 0.36, -0.85 + 1.43 * chat, 0.68);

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
