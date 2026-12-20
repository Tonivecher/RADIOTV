import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { stairFooting, stairSurface } from './passengerRoutes.js';

const { lerp, clamp } = MathUtils;
const down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
const euler = new Euler(0, 0, 0, 'YXZ');
const axis = new Vector3(), pole = new Vector3(), knee = new Vector3(), hip = new Vector3();
const spin = new Quaternion();
const shoulderPivot = new Vector3(), wrist = new Vector3();
const armAdjustment = new Matrix4();
const left = {}, right = {};
const ease = (x) => clamp(x, 0, 1) ** 2 * (3 - 2 * clamp(x, 0, 1));
const soleY = -0.084;
const flatCentre = 0.052;

function rotate(matrix, parent, x, y, z, pitch, yaw, roll) {
  matrix.makeRotationFromEuler(euler.set(pitch, yaw, roll)).setPosition(x, y, z);
  if (parent) matrix.premultiply(parent);
}

function leg(top, bottom, ankle, body, side) {
  hip.set(side * 0.102, 0, 0).applyMatrix4(body);
  axis.subVectors(ankle, hip);
  const a = 0.448, b = 0.434;
  const length = Math.min(axis.length(), a + b - 0.0001);
  axis.normalize();
  const along = (length * length + a * a - b * b) / (2 * length);
  pole.set(side * 0.12, 0, 1);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  knee.copy(hip).addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(a * a - along * along));
  spin.setFromUnitVectors(down, pole.subVectors(knee, hip).normalize());
  top.makeRotationFromQuaternion(spin).setPosition(hip);
  spin.setFromUnitVectors(down, pole.subVectors(ankle, knee).normalize());
  bottom.makeRotationFromQuaternion(spin).setPosition(knee);
}

function mark(walk, person, phase, time, side, out) {
  walk.contact(person, phase + (person.route.stairs ? 0.44 : 0.63), time, out);
  const spread = 0.103 * person.scale;
  out.x += side * spread * Math.cos(out.yaw);
  out.z -= side * spread * Math.sin(out.yaw);
  if (person.route.stairs) {
    out.x = stairFooting(out.x, out.yaw, person.scale);
    out.y = stairSurface(out.x);
  }
  out.yaw += side * 0.075;
}

function foot(walk, person, state, time, side, out) {
  const phase = state.pace - (side > 0 ? 1 : 0);
  const contact = 2 * Math.floor(phase / 2) + (side > 0 ? 1 : 0);
  const portion = (state.pace - contact) / 2;
  const stance = 0.60;
  const planted = portion <= stance;
  mark(walk, person, contact, time, side, left);
  if (!planted) mark(walk, person, contact + 2, time, side, right);
  const scale = person.scale;
  const stride = ease((state.speed + 0.04) / (person.route.stairs ? 0.30 : 0.69));
  let { x, y, z, yaw } = left;
  let pitch;
  if (planted) {
    const heel = 1 - ease(portion / 0.125);
    const toe = ease((portion - 0.36) / (stance - 0.36));
    pitch = stride * (-0.23 * heel + 0.45 * toe);
  } else {
    const u = (portion - stance) / (1 - stance);
    const rise = right.y - left.y;
    const travel = person.route.stairs && Math.abs(rise) > 0.04
      ? ease(rise > 0 ? (u - 0.20) / 0.80 : u / 0.77) : ease(u);
    x = lerp(x, right.x, travel);
    z = lerp(z, right.z, travel);
    yaw = lerp(yaw, right.yaw, travel);
    const lift = Math.sin(Math.PI * u) ** 1.6 * stride;
    y = lerp(y, right.y, travel) + scale * 0.145 * lift;
    if (person.route.stairs) {
      // Clear the next nosing before passing it on the way up.
      const progress = rise > 0 ? ease(u / 0.37) : ease((u - 0.55) / 0.45);
      y = lerp(left.y, right.y, progress) + 0.145 * lift;
    }
    pitch = stride * lerp(0.45, -0.23, ease(u));
  }
  if (person.route.stairs) pitch *= 0.18;
  const c = Math.cos(state.yaw), s = Math.sin(state.yaw);
  out.sole.set((c * (x - state.x) - s * (z - state.z)) / scale, (y - state.y) / scale,
    (s * (x - state.x) + c * (z - state.z)) / scale);
  out.rotation.setFromEuler(euler.set(pitch, yaw - state.yaw, 0));
  const pivot = pitch < 0 ? -0.072 : 0.177;
  // Rotate around the grounded end of the sole and keep the ankle offset.
  out.ankle.set(0, -soleY, -pivot).applyQuaternion(out.rotation)
    .add(out.pivot.set(0, 0, pivot - flatCentre).applyAxisAngle(up, yaw - state.yaw))
    .add(out.sole);
  out.planted = planted;
}

function footState() {
  return { sole: new Vector3(), ankle: new Vector3(), pivot: new Vector3(), rotation: new Quaternion(), planted: false };
}

function keepHandClear(rig, joint, target) {
  shoulderPivot.setFromMatrixPosition(rig[joint]);
  const hand = rig[joint + 2];
  wrist.setFromMatrixPosition(hand).sub(shoulderPivot);
  const radius = Math.hypot(wrist.x, wrist.y);
  const angle = Math.asin(clamp((target - shoulderPivot.x) / radius, -0.5, 0.5)) -
    Math.atan2(wrist.x, -wrist.y);
  // Abduct from the shoulder to clear the trousers without sliding the
  // wrist along the forearm. Z is preserved throughout the adjustment.
  armAdjustment.makeRotationZ(angle);
  wrist.copy(shoulderPivot).applyMatrix4(armAdjustment);
  armAdjustment.setPosition(shoulderPivot.sub(wrist));
  for (let k = joint; k <= joint + 2; k++) rig[k].premultiply(armAdjustment);
  // Let the hand hang below its wrist within the narrow lateral envelope.
  wrist.setFromMatrixPosition(hand);
  const [, , , , handTilt, vertical] = hand.elements;
  hand.premultiply(armAdjustment.makeRotationZ(Math.atan2(handTilt, vertical))).setPosition(wrist);
}

export function passengerPoser() {
  const feet = [footState(), footState()];
  return (rig, walk, person, state, time) => {
    const phase = state.pace * Math.PI;
    const motion = ease(state.speed / 0.8);
    const bias = Math.sin(phase);
    const breath = Math.sin(time * 2.1 + person.id) * 0.006;
    const pelvisRoll = bias * 0.052 * motion;
    const pelvisYaw = Math.cos(phase) * 0.085 * motion + state.look * 0.14;
    const sway = -0.034 * bias * motion;
    let h = 0.925 + 0.024 * Math.cos(phase * 2 - 0.6) * motion + breath;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      foot(walk, person, state, time, side, feet[i]);
      const target = feet[i].ankle;
      const dx = target.x - side * 0.102 - sway;
      const span = dx * dx + target.z * target.z;
      h = Math.min(h, target.y + Math.sqrt(Math.max(0.16, 0.862 ** 2 - span)));
    }
    // Positive lead places the left ankle forward. Derive the arm phase
    // from the solved stride so it also follows the uneven stair contacts.
    const lead = Math.tanh((feet[0].ankle.z - feet[1].ankle.z) * 2.7);
    const armEffort = person.route.stairs ? 0.73 * ease(state.speed / 0.49) : motion;
    rotate(rig[0], null, sway, h, 0, 0.016, pelvisYaw, pelvisRoll);
    rotate(rig[1], null, sway, h, 0, 0.028 + 0.042 * motion,
      state.look * 0.34 - 0.10 * lead * armEffort, -0.65 * pelvisRoll);
    rotate(rig[2], rig[1], 0, 0.679, 0.02, -0.04 + (person.route.stairs ? 0.11 : 0),
      state.look * 0.68, 0.025 * Math.sin(time * 1.3 + person.id));
    rotate(rig[3], rig[2], 0, 0.085, -0.132, 0, 0, 0);
    const femme = person.style === 1 || person.style === 3 || person.style === 4 || person.style === 6;
    const narrow = person.route.y === 12.13;
    // The crossovers are wider than the gallery beside the cabin dividers.
    const aftRoom = 0.027 * ease((-6.45 - state.x) / 2.45);
    const sideRoom = 0.005 * ease((state.x + 5.1) / 2) * ease((21.2 - state.x) / 2.4);
    const bowRoom = 0.017 * ease((state.x - 21.42) / 1.44);
    const handWidth = person.route.stairs ? 0.365 : narrow ? 0.243 + aftRoom + sideRoom + bowRoom : 0.291;
    // On the narrow gallery there is room in front of the hip. Bend the
    // elbow through the crossover so the hand can pass above the pocket.
    const upperPitch = narrow ? -0.145 - 0.10 * armEffort : 0.075;
    const swingArc = narrow ? 0.20 : 0.29;
    const elbowRest = narrow ? 0.43 + 0.28 * armEffort : 0.17 + 0.105 * armEffort;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, j = 4 + 6 * i, f = feet[i];
      leg(rig[j + 3], rig[j + 4], f.ankle, rig[0], side);
      rig[j + 5].makeRotationFromQuaternion(f.rotation).setPosition(f.ankle);
      const swing = -side * lead * armEffort;
      rotate(rig[j], rig[1], side * (femme ? 0.172 : 0.206), 0.465, 0.008,
        upperPitch + swingArc * swing, side * 0.055, 0);
      rotate(rig[j + 1], rig[j], 0, -0.32, 0,
        -elbowRest + 0.085 * swing, -side * 0.08, 0);
      rotate(rig[j + 2], rig[j + 1], 0, -0.264, 0, 0.026 + 0.06 * swing, side * 0.055, side * 0.017);
      keepHandClear(rig, j, side * handWidth / person.scale);
    }
    return feet;
  };
}
