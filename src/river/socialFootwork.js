import { MathUtils } from 'three';
import { smooth } from './socialPromenade.js';

const { clamp, lerp } = MathUtils;
export const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const timeAtDistance = (u) => 0.5 - Math.sin(Math.asin(1 - 2 * clamp(u, 0, 1)) / 3);

export function socialPassage(segment, seconds, out) {
  const { from, to, yaw, duration, rotation, turnDuration } = segment;
  const u = smooth(seconds / duration);
  out.x = segment.length ? lerp(from[0], to[0], u) : from[0];
  out.y = 5;
  out.z = segment.length ? lerp(from[1], to[1], u) : from[1];
  const anticipation = segment.anticipation || 0;
  out.yaw = yaw + rotation * smooth((seconds + anticipation) / (turnDuration + anticipation));
  const next = segment.nextTurn;
  if (next) out.yaw += next.rotation * smooth((seconds - duration + next.anticipation) /
    (next.turnDuration + next.anticipation));
  return out;
}

function stance(person, root, side) {
  const width = side * 0.119 * person.scale;
  const forward = ((person.id === 20 ? 0.097 : 0.026) + 0.022 * side) * person.scale;
  const c = Math.cos(root.yaw), s = Math.sin(root.yaw);
  // Keep the sole clear of the stool's brass base and the booth's kickplate.
  // The root and the seat transfer still hit the itinerary marks on time.
  const stoolRoom = person.id === 20 ? 0.21 * smooth((root.x + 17.68) / 0.57) : 0;
  const boothRoom = person.id === 18 ? 0.075 * smooth((root.z - 7.12) / 0.35) : 0;
  return { x: root.x + width * c + forward * s - stoolRoom,
    z: root.z - width * s + forward * c - boothRoom, yaw: root.yaw + side * 0.075 };
}

const soleAxes = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)]);

function shoeGap(a, b, scale, correction, side = 0) {
  const ax = Math.sin(a.yaw), az = Math.cos(a.yaw), bx = Math.sin(b.yaw), bz = Math.cos(b.yaw);
  const x = b.x - a.x, z = b.z - a.z;
  let gap = -Infinity;
  for (const [nx, nz] of soleAxes) {
    const fa = nx * ax + nz * az, fb = nx * bx + nz * bz;
    const span = (f) => Math.sqrt(0.074 ** 2 + (0.155 ** 2 - 0.074 ** 2) * f ** 2) * scale;
    const separation = x * nx + z * nz + 0.003 * scale * (fb - fa);
    const clearance = span(fa) + span(fb);
    gap = Math.max(gap, Math.abs(separation) - clearance);
    if (correction) {
      // Prefer an outward adjustment along the nearest separating axis.
      // A diagonal can leave room with much less travel than a lateral shuffle.
      const outward = side * (nx * bz - nz * bx);
      if (Math.abs(outward) < 0.12) continue;
      const sign = Math.sign(outward);
      const distance = clearance + 0.012 - sign * separation;
      if (distance < correction.distance) {
        correction.distance = distance;
        correction.x = sign * nx;
        correction.z = sign * nz;
      }
    }
  }
  return gap;
}

// Ease in and out of the swivel without concentrating yaw in mid-swing.
function swingYaw(u) {
  const edge = 0.26;
  if (u > 0.5) return 1 - swingYaw(1 - u);
  if (u >= edge) return (u - edge / 2) / (1 - edge);
  const x = u / edge;
  return edge * x ** 3 * (1 - x / 2) / (1 - edge);
}

const swingRamp = 0.075;
const halfSwing = (x) => x ** 3 - Math.max(0, x - swingRamp) ** 3 - Math.max(0, x - 0.5 + swingRamp) ** 3;
const halfSwingDistance = halfSwing(0.5);

// Ramp acceleration at liftoff and landing. A broad middle section
// avoids the knee snapping forward as the shoe clears the deck.
function swingTravel(u) {
  const position = 0.5 * halfSwing(Math.min(u, 1 - u)) / halfSwingDistance;
  return u <= 0.5 ? position : 1 - position;
}

function swingMark(from, to, side, swing, bow, out) {
  const travel = swingTravel(swing);
  out.yaw = from.yaw + angle(to.yaw - from.yaw) * swingYaw(swing);
  const arc = side * bow * (4 * swing * (1 - swing)) ** 2;
  out.x = lerp(from.x, to.x, travel) + arc * Math.cos(out.yaw);
  out.z = lerp(from.z, to.z, travel) - arc * Math.sin(out.yaw);
  return out;
}

function clearSwing(mark, next, support, side, scale) {
  const correction = { distance: Infinity, x: 0, z: 0 };
  if (shoeGap(support, next, scale, correction, side) < 0.012) {
    next.x += correction.distance * correction.x;
    next.z += correction.distance * correction.z;
  }
  const bow = scale * (0.012 + 0.021 * Math.abs(angle(next.yaw - mark.yaw)));
  const probe = {};
  for (let extra = 0; extra < 0.16; extra += 0.012) {
    let clear = true;
    for (let i = 1; i < 16; i++) {
      if (shoeGap(support, swingMark(mark, next, side, i / 16, bow + extra, probe), scale) < 0.004) {
        clear = false;
        break;
      }
    }
    if (clear) return bow + extra;
  }
  return bow + 0.16;
}

function buildSteps(person, initial) {
  const marks = [...initial];
  let side = person.id % 2 ? 1 : -1;
  for (const segment of person.segments) {
    if (segment.anticipation) continue;
    const { length, duration, rotation, turnDuration, nextTurn } = segment;
    segment.marks = [...marks];
    const steps = segment.footsteps = [];
    function step(from, to, root, roll, turning = false) {
      const index = side < 0 ? 0 : 1;
      const previous = marks[index];
      const next = stance(person, root, side);
      const bow = clearSwing(previous, next, marks[1 - index], side, person.scale);
      const reach = Math.hypot(next.x - previous.x, next.z - previous.z);
      steps.push({ from, to, index, next, bow, roll: Math.min(roll, 0.45 * (to - from)),
        lift: turning ? Math.min(0.034, 0.018 + reach * 0.045) : Math.min(0.035, 0.014 + reach * 0.034) });
      marks[index] = next;
      side *= -1;
    }

    // Large changes in heading use short alternating placements. The leading
    // shoe opens each new angle and the trailing shoe closes the stance.
    function turnSteps(turn, from, until, position) {
      // Lead with the outside shoe while advancing, leaving the inside
      // shoe to carry the turn until the new stance is in reach.
      side = Math.sign(turn.rotation) * (turn.length ? -1 : 1);
      const count = 1 + Math.ceil(Math.abs(turn.rotation) / 0.90);
      for (let i = 0; i < count; i++) {
        const to = lerp(from, until, (i + 1) / count);
        const root = position(to, i >= count - 2);
        root.yaw = turn.yaw + turn.rotation * Math.min(1, (i + 1) / (count - 1));
        step(lerp(from, until, i / count), to, root, 0.048, true);
      }
    }

    let turnEnd = 0;
    if (Math.abs(rotation) > (length ? 0.74 : 0.28)) {
      turnEnd = turnDuration;
      turnSteps(segment, 0, turnEnd, (time, closing) =>
        socialPassage(segment, time + (length && closing ? 0.16 : 0), {}));
    }
    if (!length) continue;

    const walkEnd = duration - (nextTurn?.anticipation || 0);
    const first = smooth(turnEnd / duration), last = smooth(walkEnd / duration);
    const stride = (person.id === 20 ? 0.37 : person.id === 19 ? 0.43 : 0.44) * person.scale;
    const count = Math.max(3, 1 + Math.ceil(length * (last - first) / stride));
    for (let i = 0; i < count; i++) {
      const from = duration * timeAtDistance(lerp(first, last, i / count));
      const to = duration * timeAtDistance(lerp(first, last, (i + 1) / count));
      const lead = i >= count - 2 ? 1 : (i + 1.52) / count;
      const target = duration * timeAtDistance(lerp(first, last, lead));
      step(from, to, socialPassage(segment, target, {}), i === count - 1 ? 0.07 : 0.13);
    }
    if (nextTurn) {
      turnSteps(nextTurn, walkEnd, duration + nextTurn.turnDuration, time =>
        time < duration ? socialPassage(segment, time, {}) : socialPassage(nextTurn, time - duration, {}));
      nextTurn.marks = segment.marks;
      nextTurn.footsteps = steps;
      nextTurn.stepOffset = duration;
    }
  }
  return marks;
}

export function planSocialSteps(person) {
  const start = socialPassage(person.segments[0], 0, {});
  const initial = [stance(person, start, -1), stance(person, start, 1)];
  // Carry the actual settling stance through the loop. Its last placement can
  // be wider than the default stance if the preceding shoe is still turning.
  const final = buildSteps(person, initial);
  buildSteps(person, final);
}

const swingPoint = {};

export function socialFoot(state, person, side, out) {
  const { segment } = state;
  const age = state.age + (segment.stepOffset || 0);
  const index = side < 0 ? 0 : 1;
  let mark = segment.marks[index], yaw = mark.yaw;
  let x = mark.x, z = mark.z, lift = 0, pitch = 0;
  let planted = true;
  for (const step of segment.footsteps) {
    if (age < step.from) break;
    if (step.index !== index) continue;
    if (age >= step.to) {
      mark = step.next;
      ({ x, z, yaw } = mark);
      continue;
    }
    const u = (age - step.from) / (step.to - step.from);
    const toe = step.roll, heel = -0.62 * toe;
    // Leave room for weight transfer before liftoff and after heel strike.
    const doubleSupport = 0.043;
    const swing = clamp((u - doubleSupport) / (1 - 2 * doubleSupport), 0, 1);
    const arch = swingTravel(2 * Math.min(swing, 1 - swing));
    ({ x, z, yaw } = swingMark(mark, step.next, side, swing, step.bow, swingPoint));
    pitch = toe * smooth(u / 0.20) * smooth((0.58 - u) / 0.33) +
      heel * smooth((u - 0.47) / 0.32) * smooth((1 - u) / 0.23);
    planted = swing === 0 || swing === 1;
    lift = step.lift * arch;
    break;
  }
  out.planted = planted;
  out.shadow = 1 - smooth(lift / 0.042);
  out.shoeYaw = angle(yaw - state.yaw);
  const c = Math.cos(state.yaw), s = Math.sin(state.yaw), scale = person.scale;
  out.sole.set((c * (x - state.x) - s * (z - state.z)) / scale, lift,
    (s * (x - state.x) + c * (z - state.z)) / scale);
  return pitch;
}

export function socialWeight(state) {
  const { segment } = state;
  const age = state.age + (segment.stepOffset || 0);
  const steps = segment.footsteps;
  if (!steps.length || age >= steps.at(-1).to) return 0;
  let previousTime = 0, previousSide = 0;
  for (const { from, to, index } of steps) {
    const mid = (from + to) / 2;
    const side = index === 0 ? 1 : -1;
    if (age <= mid) return lerp(previousSide, side, smooth((age - previousTime) / (mid - previousTime)));
    previousTime = mid;
    previousSide = side;
  }
  return previousSide * smooth((steps.at(-1).to - age) / (steps.at(-1).to - previousTime));
}
