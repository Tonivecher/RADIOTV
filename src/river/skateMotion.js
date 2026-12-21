import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { grindRail, parkHeight } from './skateTerrain.js';
import { cues, railEntry, railExit, runPhase, skateLine, wheelTravel } from './skateRuns.js';
import { voyagePeriod } from './voyage.js';
import { reachForEdge } from './skateGrab.js';

export const wheelRadius = 0.029;
export const axle = 0.242;
export const grip = 0.101;
const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
const rightAxis = new Vector3(1, 0, 0), forwardAxis = new Vector3(0, 0, 1);
const { clamp, lerp } = MathUtils;
const ease = (u) => {
  const x = clamp(u, 0, 1);
  return x ** 3 * (10 + x * (-15 + x * 6));
};

export const skaters = [
  { line: 0, style: 2, stance: -1, helmet: 0xee6341, deck: 0xe87548 },
  { line: 1, style: 3, stance: 1, helmet: 0x7ccac0, deck: 0x67b7b2 },
  { line: 2, style: 0, stance: -1, helmet: 0x436795, deck: 0xe9c55d },
];

function weight(t, start, end, ramp) {
  return ease((t - start) / ramp) * ease((end - t) / ramp);
}

export function skateSample() {
  const point = new Vector3(), fore = new Vector3(), aft = new Vector3();
  const heading = new Vector3(), next = new Vector3(), prev = new Vector3();
  const world = new Quaternion(), tilt = new Quaternion(), roll = new Quaternion();
  const wheel = new Vector3(), wheelDown = new Vector3(), contact = new Vector3();
  const state = { board: new Quaternion(), feet: new Quaternion() };
  const top = grindRail.y + grindRail.radius;
  const dt = 0.025;

  function support(x, z, yaw, board) {
    world.setFromAxisAngle(up, yaw).multiply(board);
    let y = -Infinity;
    for (const side of [-0.095, 0.095]) for (const end of [-axle, axle]) {
      wheel.set(side, 0, end).applyQuaternion(world);
      const wx = x + wheel.x, wz = z + wheel.z;
      const gx = (parkHeight(wx + 0.012, wz) - parkHeight(wx - 0.012, wz)) / 0.024;
      const gz = (parkHeight(wx, wz + 0.012) - parkHeight(wx, wz - 0.012)) / 0.024;
      // The cylinder can contact the bank with its tread or one of its shoulders.
      wheelDown.set(-gx, 1, -gz).applyQuaternion(world.invert());
      const tread = Math.hypot(wheelDown.y, wheelDown.z);
      contact.set(Math.sign(-wheelDown.x) * 0.015, -wheelDown.y * wheelRadius / tread,
        -wheelDown.z * wheelRadius / tread).applyQuaternion(world.invert());
      y = Math.max(y, parkHeight(wx + contact.x, wz + contact.z) - wheel.y - contact.y);
    }
    return y;
  }

  function ground(line, phase, p, board, manual = 0) {
    skateLine(line, phase, p);
    skateLine(line, phase + dt, fore);
    skateLine(line, phase - dt, aft);
    heading.subVectors(fore, aft).normalize();
    const { x, z } = p;
    const gx = (parkHeight(x + 0.12, z) - parkHeight(x - 0.12, z)) / 0.24;
    const gz = (parkHeight(x, z + 0.12) - parkHeight(x, z - 0.12)) / 0.24;
    const pitch = Math.atan(gx * heading.x + gz * heading.z);
    const bank = Math.atan((gx * heading.z - gz * heading.x) * Math.cos(pitch));
    board.setFromAxisAngle(rightAxis, -pitch - 0.19 * manual).multiply(roll.setFromAxisAngle(forwardAxis, bank));
    const yaw = Math.atan2(heading.x, heading.z);
    state.gradeX = gx * heading.z - gz * heading.x;
    state.gradeZ = gx * heading.x + gz * heading.z;
    p.y = support(x, z, yaw, board);
    return yaw;
  }

  const landing = new Quaternion(), takeoff = new Quaternion(), endpoint = new Vector3();
  const schedules = cues.map((route, line) => route.map((cue) => {
    ground(line, cue.start, endpoint, takeoff);
    const y0 = cue.fromRail ? top + 0.014 : endpoint.y;
    const departureX = cue.fromRail ? 0 : state.gradeX;
    const departureZ = cue.fromRail ? 0 : state.gradeZ;
    const departureSpeed = cue.fromRail ? 0 : (y0 - groundHeight(line, cue.start - 0.002)) / 0.002;
    ground(line, cue.start, endpoint, takeoff);
    ground(line, cue.end, endpoint, landing);
    const y1 = cue.toRail ? top + 0.014 : endpoint.y;
    const arrivalX = cue.toRail ? 0 : state.gradeX, arrivalZ = cue.toRail ? 0 : state.gradeZ;
    const span = cue.end - cue.start;
    const ballisticImpact = (y1 - y0) / span - cue.gravity * span / 2;
    const landingSpeed = cue.toRail ? 0 : (groundHeight(line, cue.end + 0.002) - y1) / 0.002;
    const impact = Math.min(3.35, Math.max(0, landingSpeed - ballisticImpact)) *
      (cue.trick === 'spin' ? 0.68 : 1);
    return {
      ...cue, y0, y1, span, impact, departureX, departureZ,
      arrivalX, arrivalZ,
      launchCorrection: departureSpeed - (y1 - y0) / span - cue.gravity * span / 2,
      landingCorrection: landingSpeed - impact - ballisticImpact,
      takeoff: cue.fromRail ? new Quaternion() : takeoff.clone(),
      landing: cue.toRail ? new Quaternion() : landing.clone(),
    };
  }));

  function groundHeight(line, t) {
    ground(line, t, endpoint, tilt);
    return endpoint.y;
  }

  return (time, rider) => {
    const { line } = rider;
    const phase = runPhase(time - Math.round(time / voyagePeriod) * voyagePeriod);
    const manual = line === 0 ? weight(phase, 9.98, 11.39, 0.35) : 0;
    const yaw = ground(line, phase, point, state.board, manual);
    const speed = fore.distanceTo(aft) / (2 * dt);
    next.subVectors(skateLine(line, phase + 0.12, endpoint), point).setY(0).normalize();
    prev.subVectors(point, skateLine(line, phase - 0.12, endpoint)).setY(0).normalize();
    const steer = clamp((prev.z * next.x - prev.x * next.z) * speed / 2.1, -1, 1);
    const grind = line === 0 && phase >= railEntry && phase <= railExit;
    const schedule = schedules[line];
    const cue = schedule.find(({ start, end }) => phase >= start && phase <= end);
    const last = schedule.find(({ end }) => phase >= end && phase <= end + 0.45);
    const upcoming = schedule.find(({ start }) => phase < start && phase > start - 0.42);
    const load = upcoming ? weight(phase, upcoming.start - 0.42, upcoming.start, 0.19) : 0;
    const recovery = last ? (phase - last.end) / 0.16 : 0;
    let absorb = last ? last.impact * 0.16 / 3 *
      (1 - (1 - Math.min(1, recovery)) ** 3) * ease((0.45 - (phase - last.end)) / 0.29) : 0;
    let air = 0, flight = 0, spin = 0, tweak = 0, flick = 0, anticipation = load;
    let gather = 0, grab = 0, twist = 0;
    state.feet.copy(state.board);
    if (grind) {
      // The hanger skims the rail. The wheels straddle the round stock.
      point.y = top + 0.014;
      state.gradeX = state.gradeZ = 0;
      state.feet.identity();
      state.board.identity();
    }
    if (cue && !grind) {
      const u = (phase - cue.start) / cue.span;
      flight = Math.sin(Math.PI * u) ** 2;
      const arc = ease(u);
      state.feet.copy(cue.takeoff).slerp(cue.landing, arc);
      // The bank below a released board can change abruptly at the lip.
      // Carry the departure bank out and reintroduce the arrival bank before contact.
      const leaving = 1 - ease(u / 0.27), arriving = ease((u - 0.68) / 0.32);
      state.gradeX = leaving * cue.departureX + arriving * cue.arrivalX;
      state.gradeZ = leaving * cue.departureZ + arriving * cue.arrivalZ;
      if (cue.trick === 'spin') {
        spin = 2 * Math.PI * arc;
        gather = weight(u, 0.03, 0.84, 0.32);
        grab = weight(u, 0.11, 0.79, 0.255);
        twist = -0.38 * gather + 0.36 * Math.sin(2 * Math.PI * u) * flight;
      }
      if (cue.trick === 'shifty') {
        tweak = 0.56 * flight;
        twist = -0.63 * flight;
      }
      if (cue.trick === 'tuck') {
        tweak = -0.28 * flight;
        twist = 0.25 * flight + 0.30 * Math.sin(2 * Math.PI * u) * flight;
      }
      anticipation = -Math.sin(2 * Math.PI * u) * flight;
      state.feet.premultiply(tilt.setFromAxisAngle(up, tweak))
        .multiply(tilt.setFromAxisAngle(rightAxis, -0.25 * Math.sin(2 * Math.PI * u) * flight));
      state.feet.multiply(tilt.setFromAxisAngle(forwardAxis, -0.23 * gather));
      state.board.copy(state.feet);
      if (cue.trick === 'flip') {
        flick = weight(u, 0.03, 0.97, 0.25);
        state.board.multiply(tilt.setFromAxisAngle(forwardAxis, -2 * Math.PI * ease((u - 0.12) / 0.76)));
      }
      const lift = cue.gravity * cue.span ** 2 / 2 * u * (1 - u);
      const floor = point.y;
      const elapsed = phase - cue.start;
      const remaining = cue.end - phase;
      const takeoffBlend = 1 - clamp(elapsed / Math.min(0.27, cue.span * 0.58), 0, 1);
      const landingBlend = 1 - clamp(remaining / Math.min(0.29, cue.span * 0.56), 0, 1);
      point.y = lerp(cue.y0, cue.y1, u) + lift + cue.launchCorrection * elapsed * takeoffBlend ** 3 -
        cue.landingCorrection * remaining * landingBlend ** 3;
      air = Math.max(0, point.y - (cue.fromRail ? lerp(cue.y0, floor, ease(u)) : floor));
      // A low exit from the rail may land on the ascending end pocket.
      point.y = Math.max(point.y, support(point.x, point.z, yaw + spin, state.board));
      absorb = 0;
    }
    const pump = clamp((speed - 2.5) / 4, 0, 1);
    state.x = point.x;
    state.z = point.z;
    state.y = point.y;
    state.speed = speed;
    state.phase = phase;
    state.yaw = yaw + spin;
    state.air = air;
    state.flight = flight;
    state.trick = grind ? 'grind' : cue?.trick ?? (manual > 0 ? 'manual' : 'carve');
    state.steer = steer;
    state.tweak = tweak;
    state.gather = gather;
    state.grab = grab;
    state.twist = twist;
    state.flick = flick;
    state.manual = manual;
    state.anticipation = anticipation;
    state.lean = 0.32 * steer;
    state.cushion = 0.039 + 0.065 * pump + 0.04 * Math.abs(steer) + 0.14 * load +
      (cue?.trick === 'tuck' ? 0.31 : 0.205) * flight + absorb + 0.055 * manual + 0.139 * gather;
    state.fold = state.cushion + 0.025 * flight;
    state.wheel = wheelTravel(line, phase, wheelRadius);
    return state;
  };
}

const from = new Vector3(), to = new Vector3(), axis = new Vector3(), pole = new Vector3(), knee = new Vector3();
const spin = new Quaternion(), shoe = new Quaternion();
const ankle = new Vector3(), bodyTurn = new Quaternion();
const rotation = new Euler();
function rotate(matrix, parent, x, y, z, pitch, yaw, roll) {
  matrix.makeRotationFromEuler(rotation.set(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
  if (parent) matrix.premultiply(parent);
}

export function skatePose(rig, state, rider) {
  const { stance } = rider;
  const sway = Math.sin(2 * Math.PI * state.phase / 4 + rider.style);
  const turn = stance * (1.22 - 0.17 * state.steer) + state.tweak * 0.35 - state.anticipation * 0.19;
  bodyTurn.setFromAxisAngle(up, turn);
  const fall = MathUtils.smoothstep(Math.hypot(state.gradeX, state.gradeZ), 0.33, 1.52);
  // Sink the hips towards the basin as the board climbs a steep wall.
  const downhillX = -0.235 * fall * state.gradeX;
  const downhillZ = -0.19 * fall * state.gradeZ;
  const inward = state.lean + 0.08 * stance * state.manual;
  const h = grip + 0.797 - state.cushion;
  const z = 0.024 * sway - 0.15 * state.manual;
  const tuck = state.trick === 'tuck' ? state.flight : 0;
  const shifty = state.trick === 'shifty' ? state.flight : 0;
  const fold = 0.11 + state.fold * 1.48 + 0.19 * state.gather + 0.17 * tuck;
  const hipX = inward * 0.45 + downhillX + 0.295 * state.gather;
  const hipY = h + 0.073 * fall;
  const hipZ = z + downhillZ;
  const chestRoll = -0.68 * state.lean + 0.22 * shifty - 0.16 * tuck;
  rotate(rig[0], null, hipX, hipY, hipZ, 0, turn, 0);
  rotate(rig[1], null, hipX, hipY, hipZ, fold, turn - stance * 0.08 + state.twist, chestRoll);
  rotate(rig[2], rig[1], 0, 0.679, 0.02, -fold * 0.64, -stance * (0.49 + 0.1 * sway + stance * state.steer * 0.51) - 0.57 * state.twist, 0.07);
  rotate(rig[3], rig[2], 0, 0.085, -0.132, 0.02 * sway, 0, 0.08);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const j = 4 + 6 * i;
    const rear = side === stance;
    const footYaw = stance * (rear ? 1.39 : 0.88);
    shoe.setFromAxisAngle(up, footYaw).premultiply(state.feet);
    const lift = state.flick * (rear ? 0.34 : 0.31);
    to.set(side * (0.017 + 0.095 * state.flick), grip + lift, rear ? -0.192 : 0.176)
      .applyQuaternion(state.feet);
    // Offset from the centre of the trainer sole in the existing wardrobe.
    to.add(ankle.set(0, 0.085, -0.067).applyQuaternion(shoe));
    from.set(side * 0.102, 0, 0).applyMatrix4(rig[0]);
    axis.subVectors(to, from);
    const length = axis.length();
    axis.multiplyScalar(1 / length);
    const along = (length ** 2 + 0.448 ** 2 - 0.434 ** 2) / (2 * length);
    pole.set(side * 0.27, 0, 1).applyQuaternion(bodyTurn);
    // A steep bank can otherwise cancel the forward bend vector and flip the knee.
    const bankBend = 3.9 / Math.hypot(1, downhillX * 6, downhillZ * 6);
    pole.x += downhillX * bankBend;
    pole.z += downhillZ * bankBend + side * 1.05 * state.gather;
    pole.addScaledVector(axis, -pole.dot(axis)).normalize();
    knee.copy(from).addScaledVector(axis, along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, 0.448 ** 2 - along ** 2)));
    spin.setFromUnitVectors(down, pole.subVectors(knee, from).normalize());
    rig[j + 3].makeRotationFromQuaternion(spin).setPosition(from);
    spin.setFromUnitVectors(down, pole.subVectors(to, knee).normalize());
    rig[j + 4].makeRotationFromQuaternion(spin).setPosition(knee);
    rig[j + 5].makeRotationFromQuaternion(shoe).setPosition(to);
    const reach = 0.41 + 0.66 * state.flight + side * state.lean + 0.11 * side * sway +
      side * (0.68 * shifty - 0.55 * tuck) - (i ? 0.13 : 0.31) * state.gather;
    const sweep = side * (0.38 * shifty + 0.34 * tuck) - 0.25 * tuck;
    const bend = -0.38 - 0.34 * state.cushion - (i ? 0.10 * shifty : 0.36 * shifty) -
      (i ? 0.67 : 0.30) * tuck;
    rotate(rig[j], rig[1], side * (rider.style === 3 ? 0.178 : 0.212), 0.465, 0.008,
      -0.18 + side * 0.17 * sway + state.anticipation * side * 0.44 + sweep, -0.22 - side * stance * 0.19, side * reach);
    rotate(rig[j + 1], rig[j], 0, -0.32, 0, bend, -side * 0.17, 0);
    rotate(rig[j + 2], rig[j + 1], 0, -0.264, 0, -0.06 - 0.08 * sway, side * 0.08, 0.08 * side);
  }
  if (state.grab > 0) reachForEdge(rig, state.board, grip, state.grab);
}
