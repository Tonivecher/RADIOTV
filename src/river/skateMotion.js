import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

export const park = { min: 31.7, max: 41.48, center: 36.5, width: 3.62 };
export const wheelRadius = 0.029;
export const axle = 0.242;
export const grip = 0.101;
const left = 34.55;
const right = 38.2;
const radius = 1.94;
const straight = right - left;
const turn = Math.PI * radius;
export const trackLength = 2 * (straight + turn);
const speed = 2.55;
const popAt = 1.08;
const flight = 1.51;
const nosePitch = 0.39;
const noseLevel = 1.58;
const tuck = 0.105;
const compression = 0.45;
const recovery = 0.72;
const strokeStart = 0.2;
const footDown = 1.27;
const footUp = 2.02;
const strokeEnd = 3.42;
const foothold = 1.57;
const tailStance = -0.243;
const up = new Vector3(0, 1, 0);
const down = new Vector3(0, -1, 0);
const ease = (value) => {
  const x = MathUtils.clamp(value, 0, 1);
  return x ** 3 * (10 + x * (-15 + x * 6));
};

export const skaters = [
  { style: 2, stance: -1, rise: 0.43, tweak: 0.23, offset: 0, helmet: 0xee6341, deck: 0xe87548 },
  { style: 3, stance: 1, rise: 0.32, tweak: -0.07, offset: 0.33, helmet: 0x7ccac0, deck: 0x67b7b2 },
  { style: 0, stance: -1, rise: 0.24, tweak: 0.06, offset: 0.68, helmet: 0x436795, deck: 0xe9c55d },
];

export function parkWidth(x) {
  return park.width - 0.87 * ease((x - 39.5) / (park.max - 39.5));
}

// Matching circular transitions continue all the way to the coping.
export function parkHeight(x) {
  const bank = x < 34.1 ? 34.1 - x : Math.max(0, x - 38.55);
  const radius = x < 34.1 ? 4.65 : 5.85;
  return 5.065 + radius - Math.sqrt(radius ** 2 - bank ** 2);
}

function track(s, out) {
  s = MathUtils.euclideanModulo(s, trackLength);
  if (s < straight) return out.set(left + s, 0, radius);
  s -= straight;
  if (s < turn) return out.set(right + radius * Math.sin(s / radius), 0, radius * Math.cos(s / radius));
  s -= turn;
  if (s < straight) return out.set(right - s, 0, -radius);
  s -= straight;
  return out.set(left - radius * Math.sin(s / radius), 0, -radius * Math.cos(s / radius));
}

export function skateSample() {
  const point = new Vector3(), fore = new Vector3(), aft = new Vector3(), wheel = new Vector3();
  const orientation = new Quaternion(), world = new Quaternion(), tilt = new Quaternion();
  const roll = new Quaternion();
  const state = {
    x: 0, z: 0, y: 0, yaw: 0, tweak: 0, cushion: 0, fold: 0, lean: 0, push: 0,
    plant: 0, stroke: 0, glide: 0, air: 0, wheel: 0, board: orientation,
  };
  return (time, rider) => {
    const advance = (time - 94.4) * speed + trackLength * rider.offset;
    const phase = advance * 2 * Math.PI / trackLength;
    const distance = advance + 0.19 * Math.sin((time - 94.4) * 0.58 + rider.offset * 8) +
      0.24 * Math.sin(2 * phase - 1.03);
    const s = MathUtils.euclideanModulo(distance, trackLength);
    track(s, point);
    track(s + 0.18, fore).sub(track(s - 0.18, aft)).normalize();
    const yaw = Math.atan2(fore.x, fore.z);
    const height = parkHeight(point.x);
    const foreHeight = parkHeight(point.x + axle * fore.x);
    const aftHeight = parkHeight(point.x - axle * fore.x);
    const slope = Math.atan2(foreHeight - aftHeight, 2 * axle);
    const ollie = MathUtils.clamp((s - popAt) / flight, 0, 1);
    const load = ease((s - 0.19) / 0.76) * (1 - ease((s - 0.89) / 0.29));
    const air = 4 * ollie * (1 - ollie) * rider.rise;
    const flick = Math.sin(Math.PI * ollie);
    const pitch = slope + 0.135 * load + nosePitch * flick * (1 - noseLevel * ollie);
    const afterContact = s - popAt - flight;
    const release = 1 - ease((afterContact - compression) / recovery);
    const brace = 0.047 * ease(1 + afterContact / 0.54) * release;
    // At touchdown the trucks stop dropping. The pelvis keeps its incoming
    // velocity, including the last bit of nose pitch and the untuck.
    const impact = (4 * rider.rise + Math.PI * (axle * nosePitch * (noseLevel - 1) - tuck)) / flight;
    const loadTravel = MathUtils.clamp(afterContact / compression, 0, 1);
    const absorb = impact * compression / 3 * (1 - (1 - loadTravel) ** 3) * release;
    const tweak = rider.tweak * flick ** 2;
    const crossfall = (parkHeight(point.x + 0.08) - parkHeight(point.x - 0.08)) / 0.16;
    orientation.setFromAxisAngle(up, tweak)
      .multiply(tilt.setFromAxisAngle(rightAxis, -pitch))
      .multiply(roll.setFromAxisAngle(forwardAxis, Math.atan(crossfall * Math.cos(yaw))));
    world.setFromAxisAngle(up, yaw).multiply(orientation);
    // Fit the tilted trucks to the same bank as the mesh. The contact
    // switches to the rear truck as the nose is lifted for the ollie.
    let support = -Infinity;
    for (const x of [-0.095, 0.095]) for (const z of [-axle, axle]) {
      wheel.set(x, 0, z).applyQuaternion(world);
      support = Math.max(support, parkHeight(point.x + wheel.x) - wheel.y);
    }
    const stroke = s - straight - turn;
    const push = ease((stroke - strokeStart) / (footDown - strokeStart)) *
      (1 - ease((stroke - footUp) / (strokeEnd - footUp)));
    // Smooth the entry/exit of each carve across about one wheelbase.
    const carve = ease((s - straight + 0.17) / 0.43) * (1 - ease((s - straight - turn + 0.17) / 0.43)) +
      ease((s - 2 * straight - turn + 0.17) / 0.43) * (1 - ease((s - trackLength + 0.17) / 0.43)) +
      1 - ease((s + 0.17) / 0.43);
    state.x = point.x;
    state.z = point.z;
    state.y = support + wheelRadius + air;
    state.yaw = yaw;
    state.tweak = tweak;
    state.air = air;
    const crouch = 0.16 * load + brace + 0.045 * carve;
    state.cushion = crouch + tuck * flick + absorb;
    state.fold = crouch + 0.07 * flick ** 2 + 0.078 * ease(loadTravel) * release;
    state.lean = 0.19 * carve;
    state.plant = Number(stroke >= footDown && stroke <= footUp);
    state.push = push;
    state.glide = height;
    state.stroke = stroke;
    state.wheel = distance / wheelRadius;
    return state;
  };
}

const rightAxis = new Vector3(1, 0, 0);
const forwardAxis = new Vector3(0, 0, 1);
const from = new Vector3(), to = new Vector3(), axis = new Vector3(), pole = new Vector3(), knee = new Vector3();
const spin = new Quaternion(), shoe = new Quaternion();
const ankle = new Vector3(), bodyTurn = new Quaternion();
const rotation = new Euler();
function rotate(matrix, parent, x, y, z, pitch, yaw, roll) {
  matrix.makeRotationFromEuler(rotation.set(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
  if (parent) matrix.premultiply(parent);
}

// Integral of the smooth velocity ramp used at each end of the swing.
const swingRamp = 0.22;
function swingIntegral(t) {
  if (t <= 0) return 0;
  if (t >= swingRamp) return t - swingRamp / 2;
  const u = t / swingRamp;
  return swingRamp * u ** 3 * (1 - u / 2);
}

function swingTravel(u, delta, span) {
  const entry = swingIntegral(u);
  const settle = swingIntegral(u - (1 - swingRamp));
  const cruise = (delta - span * swingRamp / 2) / (1 - swingRamp);
  return span * (u - entry) + cruise * (entry - settle);
}

function swingFoot(sole, state, side) {
  const { stroke } = state;
  let ground = 1, along = foothold, lift = 0;
  if (stroke < footDown) {
    const span = footDown - strokeStart, u = (stroke - strokeStart) / span;
    ground = ease(u);
    const start = strokeStart + tailStance;
    along = start + swingTravel(u, foothold - start, span);
    lift = 0.10 * Math.sin(Math.PI * u) ** 2;
  } else if (stroke > footUp) {
    const span = strokeEnd - footUp, u = (stroke - footUp) / span;
    ground = 1 - ease(u);
    const end = strokeEnd + tailStance;
    along = end - swingTravel(1 - u, end - foothold, span);
    lift = 0.13 * Math.sin(Math.PI * u) ** 2;
  }
  // In deck space the sole matches the board at pickup/return and has
  // zero velocity at the fixed point throughout the power stroke.
  sole.x = MathUtils.lerp(side * 0.018, side * 0.43, ground);
  sole.y = MathUtils.lerp(grip, state.glide - state.y, ground) + lift;
  sole.z = along - stroke;
  return ground;
}

export function skatePose(rig, state, rider, time) {
  const { stance } = rider;
  const sway = Math.sin(2.28 * time + rider.style);
  const turn = stance * (1.22 - 0.16 * state.push) + state.tweak * 0.55;
  bodyTurn.setFromAxisAngle(up, turn);
  const inward = state.lean + 0.13 * stance * state.push;
  const h = grip + 0.855 - state.cushion - 0.25 * state.push;
  const z = 0.026 * sway + 0.25 * state.push * (foothold - state.stroke);
  const fold = 0.14 + state.fold * 1.55 + state.push * 0.15;
  rotate(rig[0], null, inward * 0.45, h, z, 0, turn, 0);
  rotate(rig[1], null, inward * 0.45, h, z, fold, turn - stance * 0.08, -0.68 * state.lean);
  rotate(rig[2], rig[1], 0, 0.679, 0.02, -fold * 0.64, -stance * (0.53 + 0.1 * sway), 0.07);
  rotate(rig[3], rig[2], 0, 0.085, -0.132, 0.02 * sway, 0, 0.08);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const j = 4 + 6 * i;
    const rear = side === stance;
    const footYaw = stance * (rear ? 1.39 : 0.88);
    shoe.setFromAxisAngle(up, footYaw).premultiply(state.board);
    to.set(side * 0.018, grip, rear ? tailStance : 0.192).applyQuaternion(state.board);
    if (rear && state.stroke > strokeStart && state.stroke < strokeEnd) {
      const ground = swingFoot(to, state, side);
      shoe.slerp(spin.setFromAxisAngle(up, stance * 0.24), ground);
    }
    // Offset from the centre of the trainer sole in the existing wardrobe.
    to.add(ankle.set(0, 0.085, -0.067).applyQuaternion(shoe));
    from.set(side * 0.102, 0, 0).applyMatrix4(rig[0]);
    axis.subVectors(to, from);
    const length = axis.length();
    axis.multiplyScalar(1 / length);
    const along = (length ** 2 + 0.448 ** 2 - 0.434 ** 2) / (2 * length);
    pole.set(side * 0.27, 0, 1).applyQuaternion(bodyTurn);
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    knee.copy(from).addScaledVector(axis, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, 0.448 ** 2 - along ** 2)));
    spin.setFromUnitVectors(down, pole.subVectors(knee, from).normalize());
    rig[j + 3].makeRotationFromQuaternion(spin).setPosition(from);
    spin.setFromUnitVectors(down, pole.subVectors(to, knee).normalize());
    rig[j + 4].makeRotationFromQuaternion(spin).setPosition(knee);
    rig[j + 5].makeRotationFromQuaternion(shoe).setPosition(to);
    const reach = 0.53 + 1.5 * state.air + state.lean + 0.11 * side * sway + 0.2 * state.push;
    rotate(rig[j], rig[1], side * (rider.style === 3 ? 0.178 : 0.212), 0.465, 0.008,
      -0.19 + side * 0.17 * sway, -0.22 - side * stance * 0.19, side * reach);
    rotate(rig[j + 1], rig[j], 0, -0.32, 0, -0.38 - 0.34 * state.cushion, -side * 0.17, 0);
    rotate(rig[j + 2], rig[j + 1], 0, -0.264, 0, -0.06 - 0.08 * sway, side * 0.08, 0.08 * side);
  }
}
