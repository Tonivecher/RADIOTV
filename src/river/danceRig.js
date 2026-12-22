import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { danceHands } from './danceHands.js';

const up = new Vector3(0, 1, 0);
const across = new Vector3(1, 0, 0);

// Use the same joint angles on the two different skeletons. The returned
// orientations take a hanging limb (-Y) into its posed direction.
export function armFrames() {
  const turn = new Euler(), rotation = new Quaternion();
  const upper = new Quaternion(), lower = new Quaternion();
  const frame = { upper, lower };
  return (hand, side) => {
    upper.setFromEuler(turn.set(0, -side * hand.sweep, side * hand.lift, 'YZX'));
    upper.multiply(rotation.setFromAxisAngle(up, side * hand.twist));
    lower.copy(upper).multiply(rotation.setFromAxisAngle(across, -hand.bend));
    return frame;
  };
}

export function danceRig(bind) {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(bind, 3 * i).multiplyScalar(0.0001)
  );
  const frames = armFrames();
  const arms = [11, 24].map((i) => {
    // The bind pose already flexes the elbow. Undo that flexion in the
    // arm's own plane before applying the new hinge angle.
    const y = new Vector3().subVectors(rest[i], rest[i + 1]).normalize();
    const z = new Vector3().subVectors(rest[i + 2], rest[i + 1]).normalize();
    const x = new Vector3().crossVectors(y, z).normalize();
    const basis = new Matrix4();
    const upper = new Quaternion().setFromRotationMatrix(basis.makeBasis(x, y, z.crossVectors(x, y))).invert();
    y.subVectors(rest[i + 1], rest[i + 2]).normalize();
    const lower = new Quaternion().setFromRotationMatrix(basis.makeBasis(x, y, z.crossVectors(x, y))).invert();
    return { i, upper, lower };
  });
  const legs = [6, 19].map((i) => ({
    i, hip: new Vector3(), ankle: new Vector3(),
    a: rest[i].distanceTo(rest[i + 1]), b: rest[i + 1].distanceTo(rest[i + 2]),
    thigh: new Vector3().subVectors(rest[i + 1], rest[i]).normalize(),
    shin: new Vector3().subVectors(rest[i + 2], rest[i + 1]).normalize(),
  }));
  const root = new Vector3(), pivot = new Vector3(), offset = new Vector3();
  const axis = new Vector3(), pole = new Vector3(), knee = new Vector3();
  const q = new Quaternion(), turn = new Quaternion(), neutral = new Quaternion(), euler = new Euler();
  const transform = new Matrix4(), delta = new Matrix4();
  const hands = danceHands(rest, place);
  function place(matrix, i, position, orientation) {
    offset.copy(rest[i]).applyQuaternion(orientation).negate().add(position);
    matrix.makeRotationFromQuaternion(orientation).setPosition(offset);
  }
  function aim(matrix, i, from, to, direction, swing) {
    axis.subVectors(to, from).normalize();
    q.setFromAxisAngle(up, swing);
    turn.setFromUnitVectors(pole.copy(direction).applyQuaternion(q), axis);
    place(matrix, i, from, q.premultiply(turn));
  }

  function step(rig, pose) {
    // The two feet define the base of support. Keep the captured spine
    // relative to the old pelvis, but don't add a second, unrelated step.
    pivot.copy(rest[0]).applyMatrix4(rig[0]);
    root.set(pose.x, rest[0].y - pose.sink, pose.z);
    q.setFromRotationMatrix(rig[0]).slerp(turn.identity(), 0.84);
    q.premultiply(turn.setFromEuler(euler.set(0, pose.yaw, pose.tilt, 'YXZ')));
    // Both feet must be reachable, even at the widest point of a cross step.
    for (let k = 0; k < 2; k++) {
      const { i, hip, ankle, a, b } = legs[k];
      const foot = pose.feet[k];
      const toe = Math.sin(foot.pitch);
      ankle.set(foot.x, rest[i + 2].y + foot.y + Math.max(0.193 * toe, -0.053 * toe), foot.z);
      hip.subVectors(rest[i], rest[0]).applyQuaternion(q);
      const dx = root.x + hip.x - ankle.x, dz = root.z + hip.z - ankle.z;
      const limit = Math.sqrt(Math.max(0, (a + b - 0.009) ** 2 - dx * dx - dz * dz));
      // Keep some flexion in both knees. Ease into the reach limit before
      // full extension so the knee never snaps straight on the downbeat.
      const room = ankle.y + limit - hip.y - root.y;
      root.y += 0.5 * (room - Math.hypot(room, 0.012));
    }
    place(rig[0], 0, root, q);
    q.setFromEuler(euler.set(pose.pitch, pose.turn, pose.lean, 'YXZ'));
    // Let the partner lead the gaze instead of carrying the old solo's
    // downward glance or shoulder twist through a conversation.
    if (pose.attention) {
      turn.setFromRotationMatrix(rig[3]).invert();
      q.multiply(turn.slerp(neutral, 1 - pose.attention));
    }
    // Keep the rib cage balanced when the take and the new sway both
    // lean the same way. Rotate the spine as a unit about the pelvis.
    offset.copy(rest[5]).applyMatrix4(rig[5]).sub(pivot).applyQuaternion(q);
    if (pose.attention) {
      const pitch = Math.atan2(offset.z, offset.y);
      q.premultiply(turn.setFromAxisAngle(across, pose.attention * (pose.pitch - pitch)));
      offset.applyQuaternion(turn);
    }
    const lean = Math.atan2(offset.x + pose.x * 0.36, offset.y);
    const correction = lean - 0.19 * Math.tanh(lean / 0.24);
    q.premultiply(turn.setFromAxisAngle(axis.set(0, 0, 1), correction));
    offset.copy(pivot).applyQuaternion(q).negate().add(root);
    transform.makeRotationFromQuaternion(q).setPosition(offset);
    for (let i = 1; i < rig.length; i++) {
      if (i === 6 || i === 19) i += 4;
      rig[i].premultiply(transform);
    }
    pivot.copy(rest[5]).applyMatrix4(rig[5]);
    q.setFromEuler(euler.set(pose.nod - 0.45 * pose.pitch,
      (pose.glance ?? 0) - 0.34 * pose.turn, -0.36 * pose.lean));
    offset.copy(pivot).applyQuaternion(q).negate().add(pivot);
    rig[5].premultiply(transform.makeRotationFromQuaternion(q).setPosition(offset));
    if (pose.attention) {
      q.setFromRotationMatrix(rig[5]);
      turn.setFromEuler(euler.set(pose.chin + pose.nod, pose.glance + pose.turn,
        -0.44 * pose.lean, 'YXZ'));
      place(rig[5], 5, pivot, q.slerp(turn, pose.attention));
    }

    for (let k = 0; k < 2; k++) {
      const { i, hip, ankle, a, b, thigh, shin } = legs[k];
      const foot = pose.feet[k];
      hip.add(root);
      axis.subVectors(ankle, hip);
      const d = axis.length();
      axis.multiplyScalar(1 / d);
      const along = (a * a - b * b + d * d) / (2 * d);
      const swing = 0.5 * (pose.yaw + foot.yaw);
      const kneeOut = pose.heading === undefined ? 0.092 : 0.024;
      pole.set(k ? -kneeOut : kneeOut, 0, 1).applyAxisAngle(up, swing);
      pole.addScaledVector(axis, -pole.dot(axis)).normalize();
      knee.copy(hip).addScaledVector(axis, along)
        .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
      aim(rig[i], i, hip, knee, thigh, swing);
      aim(rig[i + 1], i + 1, knee, ankle, shin, swing);
      q.setFromEuler(euler.set(foot.pitch, foot.yaw, 0, 'YXZ'));
      place(rig[i + 2], i + 2, ankle, q);
      rig[i + 3].copy(rig[i + 2]);
    }
  }

  const chest = new Quaternion();
  // Blend directions rather than Euler angles. Fade opposing directions
  // before they can cancel or flip through an ambiguous half turn.
  function followTake(rig, index, influence) {
    pole.subVectors(rest[index + 1], rest[index]).normalize();
    axis.copy(pole).applyQuaternion(q);
    pole.transformDirection(rig[index]);
    const blend = influence * (1 - 0.25 * (1 - axis.dot(pole)) ** 2);
    pole.lerp(axis, 1 - blend).normalize();
    q.premultiply(turn.setFromUnitVectors(axis, pole));
  }

  function gesture(rig, pose, beat, id, prop = false) {
    chest.setFromRotationMatrix(rig[3]).slerp(turn.identity(), 0.32);
    for (let k = 0; k < 2; k++) {
      const { i, upper, lower } = arms[k];
      const side = k ? -1 : 1;
      if (prop && k === 1) continue;
      const hand = pose.arms[k];
      const frame = frames(hand, side);
      pivot.copy(rest[i]).applyMatrix4(rig[i]);
      pivot.y += side * 0.24 * pose.shrug;
      // Move the clavicle with the shoulder socket, keeping both ends attached.
      const clavicle = i - 1;
      axis.copy(rest[clavicle]).applyMatrix4(rig[clavicle]);
      pole.subVectors(rest[i], rest[clavicle]).normalize().transformDirection(rig[clavicle]);
      turn.setFromUnitVectors(pole, offset.subVectors(pivot, axis).normalize());
      q.setFromRotationMatrix(rig[clavicle]).premultiply(turn);
      place(rig[clavicle], clavicle, axis, q);
      pivot.copy(rest[i]).applyMatrix4(rig[clavicle]);
      q.copy(chest).multiply(frame.upper).multiply(upper);
      if (pose.capture) followTake(rig, i, pose.capture);
      place(rig[i], i, pivot, q);
      pivot.copy(rest[i + 1]).applyMatrix4(rig[i]);
      delta.copy(rig[i + 1]).invert();
      q.copy(chest).multiply(frame.lower).multiply(lower);
      if (pose.capture) followTake(rig, i + 1, pose.capture);
      place(rig[i + 1], i + 1, pivot, q);
      // Carry the captured wrist and all ten finger joints through the same
      // rigid transform, then add delayed wrist motion and independent curl.
      delta.premultiply(rig[i + 1]);
      for (let j = i + 2; j < i + 8; j++) rig[j].premultiply(delta);
      for (let j = 32 + 5 * k; j < 37 + 5 * k; j++) rig[j].premultiply(delta);
      const release = 0.5 + 0.5 * Math.sin(0.5 * Math.PI * beat + 0.71 * id + side * 0.85);
      const open = Math.min(1, hand.lift / 2.5);
      hands(rig, side, 0.94 - 0.44 * open, -0.14 * (hand.wrist ?? pose.wrist),
        0.33 + 0.48 * release - 0.22 * open + 0.19 * Math.sin(Math.PI * beat - 0.53), open);
      if (pose.hipClearance) {
        // A counter-rotating spine can bring a low palm through the skirt.
        // Ease the whole arm out at the shoulder, preserving the elbow bend.
        const tip = 32 + 5 * k;
        pole.copy(rest[i + 2]).applyMatrix4(rig[i + 2]);
        offset.copy(rest[tip + 2]).applyMatrix4(rig[tip + 2]);
        const proximity = 1 - pole.lerp(offset, 0.64).distanceTo(root) / pose.hipClearance;
        if (proximity <= 0) continue;
        pivot.copy(rest[i]).applyMatrix4(rig[i]);
        q.setFromAxisAngle(axis.set(0, 0, 1), side * 0.75 * proximity ** 2);
        offset.copy(pivot).applyQuaternion(q).negate().add(pivot);
        delta.makeRotationFromQuaternion(q).setPosition(offset);
        for (let j = i; j < i + 8; j++) rig[j].premultiply(delta);
        for (let j = tip; j < tip + 5; j++) rig[j].premultiply(delta);
      }
    }
  }
  return { step, gesture };
}
