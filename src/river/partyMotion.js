import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three';

const { smoothstep, euclideanModulo } = MathUtils;
const tau = Math.PI * 2;
const phrase = (x, start, end, fade) =>
  smoothstep(x, start, start + fade) * (1 - smoothstep(x, end - fade, end));

// All targets use the same metre-scale bind pose as the motion library.
// Solve in character space, before the deck or the ship is transformed.
export function partyMotion(bind) {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(bind, 3 * i).multiplyScalar(0.0001)
  );
  const lengths = rest.map((v, i) => (i === 0 ? 0 : v.distanceTo(rest[i - 1])));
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
  function aim(rig, i, anchor, target, blend, side) {
    from.subVectors(rest[i + 1], rest[i]).transformDirection(rig[i]);
    to.subVectors(target, anchor).normalize();
    // Travel forwards on a lift, even if the take has the arm pointing down.
    const curve = smoothstep(-from.dot(to), 0.08, 0.94) * blend * (1 - blend) * 2.8;
    to.lerp(from, 1 - blend);
    to.x += side * 0.44 * curve;
    to.z += curve;
    rotation.setFromUnitVectors(from, to.normalize());
    q.setFromRotationMatrix(rig[i]).premultiply(rotation);
    place(rig[i], i, anchor, q);
  }
  function limb(rig, i, side, blend) {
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
    aim(rig, i, origin, mid, blend, side);
    mid.copy(rest[i + 1]).applyMatrix4(rig[i]);
    aim(rig, i + 1, mid, goal, blend, side);
    end.copy(rest[i + 2]).applyMatrix4(rig[i + 1]);
  }

  function arm(rig, side, blend, handX, handY, handZ) {
    const i = side === 1 ? 11 : 24,
      wrist = i + 2;
    limb(rig, i, side, blend);
    // Keep the bases and tips of all five fingers attached as the palm turns.
    delta.copy(rig[wrist]).invert();
    from.subVectors(rest[wrist + 3], rest[wrist]).normalize();
    rotation.setFromUnitVectors(from, to.set(handX, handY, handZ).normalize());
    q.setFromRotationMatrix(rig[wrist]).slerp(rotation, blend);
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

  // At the hand-off from mocap to an overhead pose the two rotations
  // can be almost opposite. Limit the turn without shortening the arm.
  const history = new WeakMap();
  function follow(rig, beat) {
    let pose = history.get(rig);
    if (!pose) {
      pose = { beat: -Infinity, angles: Array.from({ length: 6 }, () => new Quaternion()) };
      history.set(rig, pose);
    }
    const dt = beat - pose.beat;
    pose.beat = beat;
    for (let s = 0; s < 2; s++) {
      const start = 11 + 13 * s;
      at(rig, start, pivot);
      delta.copy(rig[start + 2]).invert();
      for (let j = 0; j < 3; j++) {
        const i = start + j;
        const prev = pose.angles[3 * s + j];
        q.setFromRotationMatrix(rig[i]);
        if (dt >= 0 && dt < 0.32) prev.rotateTowards(q, dt * (j === 0 ? 5.8 : 7.6));
        else prev.copy(q);
        place(rig[i], i, pivot, prev);
        pivot.copy(rest[i + 1]).applyMatrix4(rig[i]);
      }
      delta.premultiply(rig[start + 2]);
      for (let j = 0; j < 5; j++) {
        rig[start + 3 + j].premultiply(delta);
        rig[32 + 5 * s + j].premultiply(delta);
      }
    }
  }

  // Sink into the beat on landing. Keep each captured ankle where it
  // was and fold the knee in the leg's original plane as the hips lower.
  function land(rig, amount) {
    if (amount < 0.00001) return;
    for (let i = 0; i < rig.length; i++) {
      if ((i >= 7 && i <= 9) || (i >= 20 && i <= 22)) continue;
      rig[i].elements[13] -= amount;
    }
    for (let s = 1; s >= -1; s -= 2) {
      const hip = s === 1 ? 6 : 19;
      at(rig, hip, origin);
      origin.y += amount;
      at(rig, hip + 2, goal);
      reach.subVectors(goal, origin).normalize();
      at(rig, hip + 1, pole).sub(origin);
      pole.addScaledVector(reach, -pole.dot(reach));
      pole.addScaledVector(from.set(0, 0, 1).transformDirection(rig[0]), 0.043);
      limb(rig, hip, s, 1);
    }
  }

  function dance(rig, mesh, spot, beat, energy, accent) {
    const { index, phase, role } = spot;
    const dj = role === 'dj',
      bar = euclideanModulo(beat + (dj ? 1.67 : 0.28 * Math.sin(phase)), 16);
    const call = phrase(bar, 1, 9.3, 1.56);
    const local = euclideanModulo(beat + phase, 13);
    const answer = phrase(local, 1, 8.3, 1.48);
    const mode = index % 5;
    let lift = Math.max(call * (mode === 3 ? 0.46 : 1), answer);
    if (mode === 0) lift = answer;
    if (dj || mode === 1) lift = call;
    const beatOffset = 0.056 * Math.cos(index * 1.14);
    const pulse = Math.sin(tau * (beat + beatOffset));
    const wave = Math.sin((beat + 0.19 * phase) * Math.PI * 0.5);
    const kick = 0.37 + 0.63 * energy;
    if (!dj) {
      const bouncing = mode === 2 || mode === 4;
      const step = euclideanModulo(beat + beatOffset, bouncing ? 1 : 2);
      const airborne = Math.sin(Math.PI * MathUtils.clamp((step - 0.08) / 0.78, 0, 1));
      const load = 1 - smoothstep(Math.min(step, (bouncing ? 1 : 2) - step), 0, 0.211);
      land(rig, load * lift * kick * (bouncing ? 0.068 : 0.035));
      mesh.position.y =
        spot.y + 0.008 + (bouncing ? 0.087 + 0.089 * kick : 0.05) * lift * airborne * airborne;
      lean(
        rig,
        0.056 * pulse * kick - 0.069 * lift + 0.052 * accent,
        0.115 * wave,
        0.104 * wave * (0.51 + lift) * kick
      );
    }
    if (lift < 0.001) return follow(rig, beat);
    const clap = !dj && mode === 1;
    const both = !dj && (clap || mode === 2 || mode === 3);
    const leader = index % 2 ? 1 : -1;
    for (let side = 1; side >= -1; side -= 2) {
      if (!both && side !== leader) continue;
      const swing = side === leader ? pulse : -pulse;
      const height = (0.08 + 0.053 * kick) * swing;
      const spread = 0.204 + 0.095 * wave;
      if (clap) {
        const open = 0.5 - 0.5 * Math.cos(tau * (beat + beatOffset));
        goal.set(side * (0.055 + 0.323 * open), 1.688 + 0.054 * open, 0.225 - 0.081 * open);
      } else {
        at(rig, side === 1 ? 11 : 24, goal);
        goal.x += side * spread + 0.148 * wave;
        goal.y += 0.36 + height + 0.03 * accent;
        goal.z += 0.14 + 0.09 * Math.cos(beat * 1.56 + phase);
      }
      pole.set(side * 0.95, -0.46, -0.57);
      arm(rig, side, lift, clap ? -side * 0.55 : 0.23 * wave, 0.87, 0.21);
    }
    follow(rig, beat);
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
        limb(rig, i, s, 1);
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
    arm(rig, -hand, 1, -hand * 0.36, -0.85 + 1.43 * chat, 0.68);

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
    arm(rig, hand, 1, hand * 0.025, 0.127, 1);
    grip(rig, hand);
    return cup.sub(goal).add(end);
  }
  return { dance, lounge };
}
