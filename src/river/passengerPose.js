import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { stairFooting, stairSurface } from './passengerRoutes.js';
import { flatCentre, shoeHeel, shoeToe, soleY } from './passengerSole.js';
import { socialFoot, socialWeight } from './socialFootwork.js';

const { lerp, clamp } = MathUtils;
const down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
const euler = new Euler(0, 0, 0, 'YXZ');
const axis = new Vector3(), pole = new Vector3(), knee = new Vector3(), hip = new Vector3();
const spin = new Quaternion();
const shoulderPivot = new Vector3(), wrist = new Vector3(), wristTarget = new Vector3();
const armAdjustment = new Matrix4();
const elbow = new Vector3(), forearm = new Vector3();
const gripFace = new Vector3(), gripLength = new Vector3(), gripEdge = new Vector3();
const armFace = new Vector3(), gripTwist = new Vector3();
const upperRotation = new Quaternion(), lowerRotation = new Quaternion(), handRotation = new Quaternion();
const shotUpper = new Quaternion(), shotLower = new Quaternion(), shotHand = new Quaternion();
const shotForearm = new Quaternion(), twist = new Quaternion();
const readyUpper = new Quaternion().setFromEuler(new Euler(-0.17, -0.035, 0.20, 'YXZ'));
const readyLower = new Quaternion().setFromEuler(new Euler(-0.39, 0, 0.035, 'YXZ'));
const readyHand = new Quaternion().setFromEuler(new Euler(-0.06, 0, -0.04, 'YXZ'));
const left = {}, right = {};
const ease = (x) => MathUtils.smoothstep(x, 0, 1);
const glide = (x) => MathUtils.smootherstep(x, 0, 1);
const arch = (x) => (4 * x * (1 - x)) ** 3;
function softMinimum(a, b, width) {
  const overlap = Math.max(0, width - Math.abs(a - b));
  return Math.min(a, b) - overlap * overlap / (4 * width);
}

function rotate(matrix, parent, x, y, z, pitch, yaw, roll) {
  matrix.makeRotationFromEuler(euler.set(pitch, yaw, roll)).setPosition(x, y, z);
  if (parent) matrix.premultiply(parent);
}

function leg(top, bottom, ankle, body, side, kneeYaw = 0) {
  hip.set(side * 0.102, 0, 0).applyMatrix4(body);
  axis.subVectors(ankle, hip);
  const a = 0.448, b = 0.434;
  const length = Math.min(axis.length(), a + b - 0.0001);
  axis.normalize();
  const along = (length * length + a * a - b * b) / (2 * length);
  pole.set(side * 0.12, 0, 1);
  if (kneeYaw) pole.applyAxisAngle(up, kneeYaw);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  knee.copy(hip).addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(a * a - along * along));
  spin.setFromUnitVectors(down, pole.subVectors(knee, hip).normalize());
  top.makeRotationFromQuaternion(spin).setPosition(hip);
  spin.setFromUnitVectors(down, pole.subVectors(ankle, knee).normalize());
  bottom.makeRotationFromQuaternion(spin).setPosition(knee);
}

function mark(walk, person, state, phase, time, side, out) {
  walk.contact(person, phase + (person.route.stairs ? 0.44 : 0.63), time, out, state);
  const spread = 0.103 * person.scale;
  out.x += side * spread * Math.cos(out.yaw);
  out.z -= side * spread * Math.sin(out.yaw);
  out.yaw += side * (person.toeOut ?? 0.075);
  if (person.route.stairs) {
    out.x = stairFooting(out.x, out.yaw, person.scale);
    out.y = stairSurface(out.x);
  }
}

function foot(walk, person, state, time, side, out) {
  const phase = state.pace - (side > 0 ? 1 : 0);
  const contact = 2 * Math.floor(phase / 2) + (side > 0 ? 1 : 0);
  const portion = (state.pace - contact) / 2;
  const stair = person.route.stairs;
  const stance = stair ? 0.52 : 0.56;
  const planted = portion <= stance;
  mark(walk, person, state, contact, time, side, left);
  if (!planted) mark(walk, person, state, contact + 2, time, side, right);
  const scale = person.scale;
  const drive = state.drive ?? state.speed;
  const stride = ease((drive + 0.035) / (stair ? 0.30 : 0.69));
  let { x, y, z, yaw } = left;
  let pitch;
  if (planted) {
    const heel = 1 - glide(portion / 0.14);
    const toe = glide((portion - 0.30) / (stance - 0.30));
    pitch = stride * (-0.21 * heel + 0.43 * toe);
  } else {
    const u = (portion - stance) / (1 - stance);
    const rise = right.y - left.y;
    // On a rise the shoe lifts before crossing a nosing. A descent
    // reverses that arc so the heel clears the edge before dropping.
    const stepped = stair && Math.abs(rise) > 0.012;
    const ascent = rise > 0 ? u : 1 - u;
    const crossing = glide((ascent - 0.22) / 0.78);
    const travel = stepped ? (rise > 0 ? crossing : 1 - crossing)
      : lerp(ease(u), glide(u), 0.32);
    x = lerp(x, right.x, travel);
    z = lerp(z, right.z, travel);
    yaw = lerp(yaw, right.yaw, travel);
    const lift = (4 * u * (1 - u)) ** 2;
    const elevation = glide(ascent / 0.85);
    // The rolling shoe already raises the ankle at push-off. Only the toe
    // needs clearance as it passes the stance foot. Keep the high arc on steps.
    const clearance = stair ? 0.127 : 0.045 + 0.115 * (1 - u) ** 1.55;
    y = stepped
      ? lerp(left.y, right.y, rise > 0 ? elevation : 1 - elevation) + 0.139 * lift
      : lerp(y, right.y, travel) + scale * clearance * lift * stride;
    pitch = stride * (0.43 * (1 - glide(u / 0.57)) - 0.21 * glide((u - 0.54) / 0.46));
  }
  if (stair) pitch = 0;
  const c = Math.cos(state.yaw), s = Math.sin(state.yaw);
  out.sole.set((c * (x - state.x) - s * (z - state.z)) / scale, (y - state.y) / scale,
    (s * (x - state.x) + c * (z - state.z)) / scale);
  out.rotation.setFromEuler(euler.set(pitch, yaw - state.yaw, 0));
  const pivot = pitch < 0 ? shoeHeel : shoeToe;
  // Keep the loaded vertex fixed in ship space through each heel/toe arc.
  out.ankle.set(0, -soleY, -pivot).applyQuaternion(out.rotation)
    .add(out.pivot.set(0, 0, pivot - flatCentre).applyAxisAngle(up, yaw - state.yaw))
    .add(out.sole);
  out.planted = planted;
  out.shoeYaw = yaw - state.yaw;
  const transfer = stance - 0.5;
  out.shadow = planted ? Math.sqrt(lerp(
    glide(portion / transfer) * glide((stance - portion) / transfer), 0.68, 1 - ease(drive / 0.19))) : 0;
  if (state.footBlend !== undefined) {
    // At a turn, step around one planted shoe at a time. The sole follows
    // the same arc as its yaw, including during the transfer onto a cushion.
    const blend = state.footBlend;
    const u = state.progress;
    const index = side < 0 ? 0 : 1;
    const pivotStart = 0.07 + 0.39 * index;
    const pivotPhase = clamp((u - pivotStart) / 0.47, 0, 1);
    const pivotYaw = state.pivot * (ease(pivotPhase) - ease(u));
    const lifted = Math.abs(state.pivot) > 0.12 && pivotPhase > 0 && pivotPhase < 1;
    const lift = lifted ? 0.065 * arch(pivotPhase) : 0;
    const spread = side * 0.117;
    const forward = state.footForward + 0.028 * side;
    const x = spread * Math.cos(pivotYaw) + forward * Math.sin(pivotYaw);
    const z = forward * Math.cos(pivotYaw) - spread * Math.sin(pivotYaw);
    out.sole.set(lerp(x, out.sole.x, blend), lerp(lift, out.sole.y, blend), lerp(z, out.sole.z, blend));
    out.ankle.set(lerp(x, out.ankle.x, blend), lerp(lift - soleY, out.ankle.y, blend),
      lerp(z - flatCentre * Math.cos(pivotYaw), out.ankle.z, blend));
    out.rotation.setFromEuler(euler.set(pitch * blend, lerp(pivotYaw + side * 0.075, yaw - state.yaw, blend), 0));
    out.planted = blend < 0.001 ? !lifted : planted;
    out.shadow = lerp(Number(!lifted), out.shadow, blend);
  }
}

function placeSocialShoe(state, person, side, out) {
  const pitch = socialFoot(state, person, side, out);
  const yaw = out.shoeYaw;
  out.rotation.setFromEuler(euler.set(pitch, yaw, 0));
  // The heel and toe limits come from the bottom ring of the shoe mesh.
  const pivot = pitch < 0 ? -0.099 : 0.209;
  out.ankle.set(0, -soleY, -pivot).applyQuaternion(out.rotation)
    .add(out.pivot.set(0, 0, pivot - flatCentre).applyAxisAngle(up, yaw)).add(out.sole);
}

function footState() {
  return { sole: new Vector3(), ankle: new Vector3(), pivot: new Vector3(), rotation: new Quaternion(), planted: false };
}

function keepHandClear(rig, joint, target, gesture) {
  shoulderPivot.setFromMatrixPosition(rig[joint]);
  const hand = rig[joint + 2];
  wrist.setFromMatrixPosition(hand).sub(shoulderPivot);
  // Swing the whole arm as a unit around the shoulder. Preserve the
  // elevation and reach in its forward/up plane while setting palm width.
  // This remains defined when the palm rises past the shoulder.
  const length = wrist.length();
  const x = clamp(target - shoulderPivot.x, -0.69 * length, 0.69 * length);
  const reach = Math.sqrt(length ** 2 - x ** 2) / Math.max(0.001, Math.hypot(wrist.y, wrist.z));
  wristTarget.set(x, wrist.y * reach, wrist.z * reach).normalize();
  spin.setFromUnitVectors(wrist.normalize(), wristTarget);
  armAdjustment.makeRotationFromQuaternion(spin);
  wrist.copy(shoulderPivot).applyMatrix4(armAdjustment);
  armAdjustment.setPosition(shoulderPivot.sub(wrist));
  for (let k = joint; k <= joint + 2; k++) rig[k].premultiply(armAdjustment);
  // Let the hand hang below its wrist within the narrow lateral envelope.
  wrist.setFromMatrixPosition(hand);
  const [, , , , handTilt, handUp] = hand.elements;
  const roll = Math.atan2(handTilt, Math.max(0.27, handUp)) * glide((handUp - 0.1) / 0.55) * (1 - gesture);
  hand.premultiply(armAdjustment.makeRotationZ(roll)).setPosition(wrist);
}

function rightHandWithPhone(rig, state) {
  const ready = state.phoneReady;
  if (!ready) return;
  const lift = state.phone;
  const upper = rig[10], lower = rig[11], hand = rig[12];
  shoulderPivot.setFromMatrixPosition(upper);
  const azimuth = state.phoneAim, tilt = state.phoneTilt;
  const chest = spin.setFromRotationMatrix(rig[1]);
  // The lens faces along negative X in the grip. Hold the phone upright
  // with the knuckles pointing up the forearm's projection on its screen.
  shotUpper.setFromEuler(euler.set(-1.33 - 0.17 * tilt, 0.08 + 0.16 * azimuth, 0.20));
  shotLower.setFromEuler(euler.set(-1.55 - 0.02 * tilt, 0, 0.055));
  shotForearm.copy(chest).multiply(shotUpper).multiply(shotLower);
  forearm.copy(down).applyQuaternion(shotForearm);
  elbow.copy(down).multiplyScalar(0.32).applyQuaternion(twist.copy(chest).multiply(shotUpper)).add(shoulderPivot);
  wrist.copy(elbow).addScaledVector(forearm, 0.264);
  gripFace.subVectors(wrist, state.phoneTarget).normalize();
  gripLength.copy(forearm).addScaledVector(gripFace, -forearm.dot(gripFace)).normalize().negate();
  gripEdge.crossVectors(gripFace, gripLength);
  shotHand.setFromRotationMatrix(armAdjustment.makeBasis(gripFace, gripLength, gripEdge));
  // Supinate the forearm toward the grip before assigning the remainder
  // to the wrist. The twist leaves the wrist position and elbow flex alone.
  armFace.set(1, 0, 0).applyQuaternion(shotForearm);
  gripTwist.copy(gripFace).addScaledVector(forearm, -gripFace.dot(forearm)).normalize();
  const roll = Math.atan2(forearm.dot(gripEdge.crossVectors(armFace, gripTwist)), armFace.dot(gripTwist));
  twist.setFromAxisAngle(down, 0.86 * roll);
  shotLower.multiply(twist);
  shotHand.premultiply(shotForearm.multiply(twist).invert());

  // Blend rotations in each joint's parent space. Rebuild the chain from
  // the shoulder so neither link approaches an IK extension boundary.
  upperRotation.setFromRotationMatrix(upper);
  lowerRotation.setFromRotationMatrix(lower);
  handRotation.setFromRotationMatrix(hand).premultiply(twist.copy(lowerRotation).invert());
  lowerRotation.premultiply(twist.copy(upperRotation).invert());
  upperRotation.premultiply(twist.copy(chest).invert());
  upperRotation.slerp(readyUpper, ready).slerp(shotUpper, lift).premultiply(chest);
  lowerRotation.slerp(readyLower, ready).slerp(shotLower, lift).premultiply(upperRotation);
  handRotation.slerp(readyHand, ready).slerp(shotHand, lift).premultiply(lowerRotation);
  elbow.copy(down).multiplyScalar(0.32).applyQuaternion(upperRotation).add(shoulderPivot);
  wrist.copy(down).multiplyScalar(0.264).applyQuaternion(lowerRotation).add(elbow);
  upper.makeRotationFromQuaternion(upperRotation).setPosition(shoulderPivot);
  lower.makeRotationFromQuaternion(lowerRotation).setPosition(elbow);
  hand.makeRotationFromQuaternion(handRotation).setPosition(wrist);
}

const socialSway = 0.019;
const socialRoll = -0.042;
const socialReach = 0.842;

function socialPelvisHeight(person, state, motion) {
  return state.hipY ?? 0.925 - (person.id === 20 ? 0.053 : 0.046) * motion;
}

function socialPelvisDepth(state, motion) {
  return (state.hipZ || 0) - 0.014 * motion;
}

function legLead(feet, stair) {
  const distance = feet[0].ankle.z - feet[1].ankle.z;
  return distance / Math.hypot(stair ? 0.40 : 0.45, distance);
}

export function planSocialPelvis(person, sample) {
  const rate = 48;
  const cells = Math.ceil(person.period * rate) + 1;
  const needs = new Float64Array(cells), limits = new Float64Array(cells), offsets = new Float64Array(cells);
  const feet = [footState(), footState()];
  const state = {}, pelvis = new Matrix4();
  for (let i = 0; i < cells; i++) {
    sample(person, Math.min(i / rate, person.period - 1e-8), state);
    const motion = ease(state.speed / 0.8), transfer = socialWeight(state);
    placeSocialShoe(state, person, -1, feet[0]);
    placeSocialShoe(state, person, 1, feet[1]);
    rotate(pelvis, null, socialSway * transfer, 0, socialPelvisDepth(state, motion),
      0.016, legLead(feet, false) * 0.077 * motion, socialRoll * transfer);
    const nominal = socialPelvisHeight(person, state, motion) + 0.006 * (1 - state.seat);
    for (const [j, foot] of feet.entries()) {
      hip.set(j ? 0.102 : -0.102, 0, 0).applyMatrix4(pelvis);
      const dx = foot.ankle.x - hip.x, dz = foot.ankle.z - hip.z;
      const maxHeight = foot.ankle.y - hip.y + Math.sqrt(Math.max(0, socialReach ** 2 - dx * dx - dz * dz));
      needs[i] = Math.max(needs[i], nominal - maxHeight);
    }
  }
  // Budget each brief reach constraint across the surrounding transfer.
  // Widen first, then average the widened bound so anticipation stays
  // conservative even at the edge of the filter.
  const radius = Math.ceil(0.18 * rate);
  for (let i = 0; i < cells; i++) {
    for (let j = Math.max(0, i - radius - 1); j <= Math.min(cells - 1, i + radius + 1); j++)
      limits[i] = Math.max(limits[i], needs[j]);
  }
  const weights = Array.from({ length: 2 * radius + 1 }, (_, j) => (1 - ((j - radius) / radius) ** 2) ** 3);
  const normalizer = weights.reduce((sum, w) => sum + w, 0);
  for (let i = 0; i < cells; i++) {
    for (let j = -radius; j <= radius; j++)
      offsets[i] += weights[j + radius] * limits[clamp(i + j, 0, cells - 1)] / normalizer;
  }
  return { rate, offsets };
}

function pelvisOffset(person, state) {
  const { rate, offsets } = person.pelvis;
  const index = state.itineraryTime * rate;
  const i = Math.floor(index);
  return lerp(offsets[i], offsets[Math.min(i + 1, offsets.length - 1)], index - i);
}

export function passengerPoser() {
  const feet = [footState(), footState()];
  return (rig, walk, person, state, time) => {
    const phase = state.socialFeet ? 0 : state.pace * Math.PI;
    const drive = state.drive ?? state.speed;
    const motion = ease(drive / 0.8);
    const narrow = person.route.y === 12.13;
    const stairBlend = person.route.stairs ? glide((state.x + 40.2) / 0.82) *
      glide((-35.16 - state.x) / 0.64) : 0;
    const ascent = stairBlend * Math.max(0, Math.sin(state.yaw));
    const bias = Math.sin(phase - 0.18);
    const breath = Math.sin(time * 2.1 + person.id) * 0.006;
    const transfer = state.socialFeet ? socialWeight(state) : 0;
    const character = person.gait ?? 0.5;
    const brake = state.brake || 0;
    const pelvisRoll = state.socialFeet ? socialRoll * transfer : bias * (0.018 + 0.014 * character) * motion;
    const aftRail = narrow ? glide((state.x + 7.3) / 1.1) * glide((-4.65 - state.x) / 0.8) : 0;
    const partition = narrow ? glide((state.x + 4.7) / 2.0) * glide((20.8 - state.x) / 1.5) : 0;
    const bowPinch = narrow ? glide((state.x - 19.0) / 1.15) * glide((22.35 - state.x) / 1.28) : 0;
    const galleryShift = Math.sign(state.z) * (0.024 * partition - 0.068 * aftRail - 0.019 * bowPinch);
    const absZ = Math.abs(state.z);
    const gate = person.route.stairs ? glide((-38.5 - state.x) / 0.8) *
      glide((5.38 - absZ) / 0.55) * glide((absZ - 3.85) / 0.46) : 0;
    const gateShift = 0.055 * gate;
    const sway = state.socialFeet ? socialSway * transfer
      : -(0.023 + 0.010 * character) * bias * motion - galleryShift * Math.sin(state.yaw) - gateShift * Math.cos(state.yaw);
    const setback = state.socialFeet ? socialPelvisDepth(state, motion)
      : (state.hipZ || 0) - 0.037 * brake - 0.064 * ascent + galleryShift * Math.cos(state.yaw) - gateShift * Math.sin(state.yaw);
    const bend = (state.lean || 0) - 0.060 * brake + 0.065 * stairBlend * Math.sin(state.yaw);
    const level = person.route.stairs || state.socialFeet || state.footBlend !== undefined ? 0 : motion;
    const stepHeight = 0.925 - 0.045 * motion + 0.074 * level - 0.123 * stairBlend + 0.057 * ascent - 0.026 * brake;
    const reachBlend = lerp(lerp(0.042, 0.095, Math.max(motion, stairBlend)) + 0.068 * stairBlend,
      0.028 + 0.052 * level, Math.max(level, state.seat || 0));
    let h = (state.socialFeet ? socialPelvisHeight(person, state, motion) - pelvisOffset(person, state)
      : state.hipY ?? (stepHeight - 0.009 * Math.cos(phase * 2 - 0.42) * motion)) +
      breath * (1 - (state.seat || 0)) * (1 - 0.74 * level);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      if (state.socialFeet) {
        placeSocialShoe(state, person, side, feet[i]);
        continue;
      }
      foot(walk, person, state, time, side, feet[i]);
      const target = feet[i].ankle;
      const dx = target.x - side * 0.102 - sway;
      const span = dx * dx + (target.z - setback) ** 2;
      const limit = target.y + Math.sqrt(Math.max(0.16, (0.866 + 0.008 * level) ** 2 - span));
      // Gradually lower the pelvis ahead of a long step, before either
      // leg reaches full extension. Avoid snapping the knee on toe-off.
      h = softMinimum(h, limit, reachBlend + 0.031 * level * ease(span / 0.27));
    }
    // Positive lead places the left ankle forward. Derive the arm phase
    // from the solved stride so it also follows the uneven stair contacts.
    const lead = legLead(feet, person.route.stairs);
    const pelvisYaw = lead * 0.077 * motion + (state.socialFeet ? 0 : state.look * 0.14);
    const shoulderYaw = state.socialFeet ? state.shoulderLook + state.look * 0.11
      : state.look * lerp(0.17, 0.34, ease(drive / 0.42));
    const headYaw = state.look - shoulderYaw + (state.socialFeet ? 0.10 * lead * motion : 0);
    const armEffort = person.route.stairs ? 0.73 * ease(drive / 0.49) : motion;
    rotate(rig[0], null, sway, h, setback, 0.016, pelvisYaw, pelvisRoll);
    rotate(rig[1], null, sway, h, setback, 0.028 + 0.042 * motion + bend,
      shoulderYaw - 0.10 * lead * armEffort, -0.65 * pelvisRoll);
    rotate(rig[2], rig[1], 0, 0.679, 0.02, -0.04 + (person.route.stairs ? 0.11 : 0) + (state.nod || 0) - 0.47 * bend,
      headYaw, 0.025 * Math.sin(time * 1.3 + person.id));
    rotate(rig[3], rig[2], 0, 0.085, -0.132, 0, 0, 0);
    const femme = person.style === 1 || person.style === 3 || person.style === 4 || person.style === 6;
    // The crossovers are wider than the gallery beside the cabin dividers.
    const aftRoom = 0.027 * ease((-6.45 - state.x) / 2.45);
    const sideRoom = 0.005 * ease((state.x + 5.1) / 2) * ease((21.2 - state.x) / 2.4);
    const bowRoom = 0.017 * ease((state.x - 21.42) / 1.44);
    const bowRail = person.route.y === 15.37 ? glide((state.x - 25.9) / 1.04) : 0;
    const handWidth = person.route.stairs ? 0.365 - 0.182 * gate
      : narrow ? 0.201 + aftRoom + sideRoom + bowRoom - 0.026 * aftRail
      : 0.291 - 0.046 * bowRail;
    // On the narrow gallery there is room in front of the hip. Bend the
    // elbow through the crossover so the hand can pass above the pocket.
    const upperPitch = narrow ? -0.145 - 0.10 * armEffort : 0.075 - 0.16 * gate;
    const swingArc = narrow ? 0.305 + 0.155 * ease((Math.abs(state.look) - 0.25) / 0.48)
      : person.route.stairs ? 0.34 : 0.295 + 0.052 * character;
    const elbowRest = narrow ? 0.43 + 0.28 * armEffort : 0.17 + 0.105 * armEffort + 0.24 * gate;
    const free = level * (1 - ease(Math.abs(state.turn || 0) / 0.28)) * (narrow ? 0.34 : 1);
    const pendulum = lerp(lead, 0.73 * Math.cos(phase - 0.18), 0.06 * free);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, j = 4 + 6 * i, f = feet[i];
      leg(rig[j + 3], rig[j + 4], f.ankle, rig[0], side, state.socialFeet ? 0.20 * f.shoeYaw : 0);
      rig[j + 5].makeRotationFromQuaternion(f.rotation).setPosition(f.ankle);
      // The wrist trails the elbow through each reversal. Use the actual
      // foot lead on stairs and turns, where a periodic swing gets ahead.
      const swing = -side * pendulum * armEffort;
      const lag = -side * Math.sin(phase - 0.30) * free;
      const sign = state.hand * side;
      const gesture = Math.max(0, sign || 0);
      const release = state.socialFeet ? Math.max(0, side * state.wristRelease) : gesture;
      const elbowGesture = state.socialFeet ? lerp(gesture, release, 0.28) : gesture;
      const tuck = 0.51 * (state.gestureTuck || 0) * gesture;
      const wave = side > 0 ? state.wave || 0 : 0;
      const greeting = side > 0 ? state.waveLift || 0 : 0;
      const space = state.gestureRoom ?? 0.42;
      const settle = state.seat || 0;
      const shoulderWidth = narrow ? (femme ? 0.152 : 0.155) : (femme ? 0.172 : 0.206) - 0.043 * gate;
      const follow = (1 - Math.max(gesture, greeting, settle)) * (1 - (state.phoneReady || 0));
      rotate(rig[j], rig[1], side * shoulderWidth, 0.465 - 0.006 * lag * follow, 0.008,
        upperPitch + swingArc * swing - 1.29 * gesture - 0.19 * greeting - 0.22 * settle,
        side * (0.055 + 0.13 * gesture), side * space * 0.25 * gesture);
      rotate(rig[j + 1], rig[j], 0, -0.32, 0,
        -elbowRest + 0.085 * swing + 0.036 * lag * follow - 1.25 * elbowGesture - 0.41 * settle - tuck, -side * 0.08,
        0.35 * wave);
      rotate(rig[j + 2], rig[j + 1], 0, -0.264, 0,
        0.026 + 0.06 * swing + 0.086 * lag * follow + 0.29 * release,
        side * (0.055 + 0.42 * release - 0.09 * lag * follow), side * (0.017 + 0.35 * release) + 0.52 * wave);
      const carryRoom = side > 0 && state.phoneReady !== undefined ? 0.047 : 0;
      keepHandClear(rig, j, side * (handWidth + carryRoom + space * 0.093 * gesture + 0.10 * wave) / person.scale,
        Math.max(gesture, release));
    }
    rightHandWithPhone(rig, state);
    return feet;
  };
}
