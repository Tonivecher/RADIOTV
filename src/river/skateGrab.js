import { Quaternion, Vector3 } from 'three';

const upperArm = 0.32;
const forearm = 0.264;
const down = new Vector3(0, -1, 0);
const joint = new Vector3(), shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3();
const axis = new Vector3(), pole = new Vector3(), bend = new Vector3(), target = new Vector3();
const oldRotation = new Quaternion(), correction = new Quaternion(), palm = new Quaternion();

function aim(matrix, origin, end) {
  oldRotation.setFromRotationMatrix(matrix);
  axis.copy(down).applyQuaternion(oldRotation);
  joint.subVectors(end, origin).normalize();
  correction.setFromUnitVectors(axis, joint).multiply(oldRotation);
  matrix.makeRotationFromQuaternion(correction).setPosition(origin);
}

export function reachForEdge(rig, board, grip, amount) {
  shoulder.setFromMatrixPosition(rig[4]);
  elbow.setFromMatrixPosition(rig[5]);
  // Approach and release from outside the deck, so curled fingers clear the lip.
  const approach = 1 - amount;
  target.set(-0.146 - 1.10 * approach, grip + 0.09 - 0.45 * approach, 0.076 + 0.40 * approach)
    .applyQuaternion(board);
  wrist.setFromMatrixPosition(rig[6]).lerp(target, amount);
  axis.subVectors(wrist, shoulder);
  const distance = axis.length(), limit = upperArm + forearm - 0.006;
  const nearLimit = Math.max(0, 0.018 - Math.abs(distance - limit));
  const reach = Math.min(distance, limit) - nearLimit ** 2 / 0.072;
  axis.normalize();
  wrist.copy(shoulder).addScaledVector(axis, reach);
  const hinge = (reach ** 2 + upperArm ** 2 - forearm ** 2) / (2 * reach);
  bend.subVectors(elbow, shoulder).addScaledVector(axis, -bend.dot(axis)).normalize();
  pole.set(-0.18, 0.12, 0.82).applyQuaternion(board);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  const swing = Math.atan2(axis.dot(joint.crossVectors(bend, pole)), bend.dot(pole));
  bend.applyAxisAngle(axis, amount * swing);
  elbow.copy(shoulder).addScaledVector(axis, hinge).addScaledVector(bend, Math.sqrt(upperArm ** 2 - hinge ** 2));
  aim(rig[4], shoulder, elbow);
  aim(rig[5], elbow, wrist);
  palm.setFromRotationMatrix(rig[6]).slerp(board, amount);
  rig[6].makeRotationFromQuaternion(palm).setPosition(wrist);
}

// Bind-space digit pivots of the left hand on the shared wardrobe.
const fingers = [0.046, 0.059, 0.065, 0.057, 0.048].map((length, i) => {
  const thumb = i === 4;
  const root = new Vector3(0, thumb ? -0.054 : -0.089, thumb ? 0.034 : (i - 1.5) * 0.041 / 2);
  const direction = new Vector3(0, -1, thumb ? 0.88 : (i - 1.5) * 0.09).normalize();
  return {
    root,
    middle: root.clone().addScaledVector(direction, 0.52 * length),
    axis: new Vector3().crossVectors(direction, new Vector3(1, 0, thumb ? -0.77 : 0)).normalize(),
  };
});

export function curlAroundEdge(digits, relaxed, wristMatrix, amount) {
  function hinge(matrix, rest, pivot, axis, angle) {
    oldRotation.setFromRotationMatrix(rest);
    correction.setFromAxisAngle(axis, angle);
    matrix.makeRotationFromQuaternion(oldRotation.slerp(correction, amount));
    matrix.setPosition(target.copy(pivot).sub(joint.copy(pivot).applyMatrix4(matrix)));
  }

  for (let i = 0; i < fingers.length; i++) {
    const { root, middle, axis } = fingers[i];
    const base = digits[2 * i], tip = digits[2 * i + 1];
    const thumb = i === 4;
    hinge(base, relaxed[2 * i], root, axis, thumb ? 0.24 : 0.33 + 0.05 * (3 - i));
    hinge(tip, relaxed[2 * i + 1], middle, axis, thumb ? 0.35 : 1.31);
    tip.premultiply(base).premultiply(wristMatrix);
    base.premultiply(wristMatrix);
  }
}
