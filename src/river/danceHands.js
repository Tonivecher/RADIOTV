import { Quaternion, Vector3 } from 'three';

const curlAtKnuckles = [0.21, 0.12, 0.19, 0.26, 0.32];
const curlAtMiddle = [0.16, 0.29, 0.40, 0.48, 0.51];

export function danceHands(rest, place) {
  const hands = [11, 24].map((upper, side) => {
    const wrist = upper + 2;
    const forward = new Vector3().subVectors(rest[wrist + 3], rest[wrist]).normalize();
    const radial = new Vector3().subVectors(rest[wrist + 2], rest[wrist + 5]).normalize();
    const inward = new Vector3().crossVectors(forward, radial).normalize().multiplyScalar(1 - 2 * side);
    const wristAxis = new Vector3().crossVectors(forward, inward).normalize();
    const lower = new Vector3().subVectors(rest[wrist], rest[wrist - 1]).normalize();
    const fingers = Array.from({ length: 5 }, (_, digit) => {
      const base = wrist + 1 + digit, tip = 32 + 5 * side + digit;
      const direction = new Vector3().subVectors(rest[tip], rest[base]).normalize();
      // The thumb moves across the palm towards the pads of the other digits.
      const close = digit === 0
        ? new Vector3().subVectors(rest[wrist + 3], rest[tip]).normalize().addScaledVector(inward, 0.56)
        : inward;
      return { base, tip, axis: direction.cross(close).normalize() };
    });
    return { wrist, forward, wristAxis, lower, fingers };
  });
  const raw = new Quaternion(), parent = new Quaternion(), local = new Quaternion();
  const orient = new Quaternion(), hinge = new Quaternion(), takeBase = new Quaternion();
  const anchor = new Vector3(), forearm = new Vector3(), palm = new Vector3(), axis = new Vector3();

  return function pose(rig, side, relaxed, drag, gather, reach) {
    const { wrist, forward, wristAxis, lower, fingers } = hands[side === 1 ? 0 : 1];
    raw.setFromRotationMatrix(rig[wrist]);
    palm.copy(forward).applyQuaternion(raw);
    forearm.copy(lower).transformDirection(rig[wrist - 1]);
    const swing = forearm.angleTo(palm);
    const excess = Math.max(0, swing - 0.72);
    // Keep the character of the captured wrist, easing the swing where it
    // would fold into the forearm. The small follow-through is in palm space.
    hinge.setFromAxisAngle(axis.crossVectors(forearm, palm).normalize(),
      0.23 * Math.tanh(excess / 0.23) - excess);
    parent.copy(raw).premultiply(hinge);
    hinge.setFromAxisAngle(wristAxis, (0.08 + 0.24 * reach) * relaxed + drag);
    parent.multiply(hinge);
    place(rig[wrist], wrist, anchor.copy(rest[wrist]).applyMatrix4(rig[wrist - 1]), parent);
    raw.invert();

    for (let digit = 0; digit < fingers.length; digit++) {
      const { base, tip, axis } = fingers[digit];
      const baseCurl = curlAtKnuckles[digit] * relaxed + gather * (0.10 + 0.025 * digit);
      const midCurl = curlAtMiddle[digit] * relaxed + gather * (0.25 + 0.035 * digit) + drag * 0.21 * digit;
      // Use the unmodified parent to read the take's local motion, then
      // attach the result to the newly posed parent at the original joint.
      takeBase.setFromRotationMatrix(rig[base]);
      local.copy(raw).multiply(takeBase);
      orient.copy(parent).multiply(local.slerp(
        hinge.setFromAxisAngle(axis, baseCurl), digit === 0 ? 0.47 : 0.61));
      place(rig[base], base, anchor.copy(rest[base]).applyMatrix4(rig[wrist]), orient);
      local.copy(takeBase).invert().multiply(hinge.setFromRotationMatrix(rig[tip]));
      orient.multiply(local.slerp(
        hinge.setFromAxisAngle(axis, midCurl), digit === 0 ? 0.51 : 0.69));
      place(rig[tip], tip, anchor.copy(rest[tip]).applyMatrix4(rig[base]), orient);
    }
  };
}
