import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';
import { boardingLookout } from './passengerRoutes.js';
import { skateSample, skaters } from './skateMotion.js';
import { cues, runStart } from './skateRuns.js';
import { lane, scooterCourse, voyagePeriod } from './voyage.js';

const { clamp, lerp, smootherstep } = MathUtils;
const tau = 2 * Math.PI;
const up = new Vector3(0, 1, 0);
const angle = (theta) => Math.atan2(Math.sin(theta), Math.cos(theta));
const ease = (u) => smootherstep(u, 0, 1);
const envelope = (t, start, full, fade, end) => ease((t - start) / (full - start)) * ease((end - t) / (end - fade));
const localTime = (time) => time - voyagePeriod * Math.round(time / voyagePeriod);

const streetSide = { x: -39.89, z: 3.70 };
function scooterInShip(id, time, point) {
  scooterCourse.contact(id, time, 0, point);
  // Contact positions are relative to the moving liner in world axes.
  // Its model is turned through pi around Y.
  point.x = -point.x;
  point.z = lane - point.z;
  return point;
}

const passCue = scooterCourse.events.find(event => event.id === 0 && event.at > 74);
let closest = Infinity, flyby = passCue.land;
for (let t = passCue.land; t <= passCue.land + 2.2; t += 0.025) {
  const boat = scooterInShip(passCue.id, t, {});
  const range = Math.hypot(boat.x - streetSide.x, boat.z - streetSide.z);
  if (range < closest) {
    closest = range;
    flyby = t;
  }
}
const watchFrom = flyby - 2.18;
const depart = flyby + 3.46;

export function boardingPause(time) {
  return time >= watchFrom - 0.65 && time < flyby ? depart : -Infinity;
}

// Reassign one of the gallery walkers to the open teak around the stem.
// The two guests on the port rim can watch and leave independently.
export const foredeckGuest = { id: 4, style: 5, scale: 1.06, route: { y: 5 } };
const railHeading = 1.39;
const bowHeading = -0.85;
const points = [
  [42.52, -0.83], [42.24, -1.68], [41.46, -2.57], [40.3, -3.37],
];
const path = new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 5, z)));
path.arcLengthDivisions = 2048;
const length = path.getLength();
const flip = cues[0].find(cue => cue.trick === 'flip');
const takeoff = runStart + flip.start;
const landing = runStart + flip.end;
const pivotTime = 1.48;
const walkEnd = takeoff - 2.66;
const walkStart = walkEnd - 4.91;
const visitStart = walkStart - pivotTime;
const turnHome = landing + 2.06;
const returnStart = turnHome + pivotTime;
const returnEnd = returnStart + 5.08;
const steps = 2 * Math.round(length / 1.07);
const ramp = 1.15;
const point = new Vector3(), tangent = new Vector3(), behind = new Vector3();

function visitPoint(distance, inward, out) {
  const u = inward ? distance : 1 - distance;
  path.getPointAt(u, point);
  path.getPointAt(clamp(u + .0007, 0, 1), tangent);
  tangent.sub(path.getPointAt(clamp(u - .0007, 0, 1), behind));
  out.x = point.x;
  out.y = point.y;
  out.z = point.z;
  const direction = inward ? 1 : -1;
  out.yaw = Math.atan2(direction * tangent.x, direction * tangent.z);
  return out;
}

function walkProgress(t, duration) {
  // Integrate a cosine acceleration at either end of the walk. The
  // middle is at a steady pace even where the gallery curves.
  const norm = duration - ramp;
  if (t >= duration - ramp) return 1 - walkProgress(duration - t, duration);
  if (t >= ramp) return (t - ramp / 2) / norm;
  return (t - ramp * Math.sin(Math.PI * t / ramp) / Math.PI) / (2 * norm);
}

export const photoVisit = {
  contact(_person, phase, _time, out, state) {
    return visitPoint(clamp((phase - 2) / steps, 0, 1), state.visitingBow, out);
  },
};

export function passengerReactions() {
  const skate = skateSample();
  const boat = {};
  return {
    wave(person, time, state) {
      if (person.route !== boardingLookout) return;
      state.wave = state.waveLift = 0;
      const t = localTime(time);
      if (t <= watchFrom || t >= depart || !state.wait) return;
      const gaze = envelope(t, watchFrom, flyby - 1.13, flyby + 2.28, depart);
      scooterInShip(passCue.id, t - 0.18, boat);
      const azimuth = angle(Math.atan2(boat.x - state.x, boat.z - state.z) - state.yaw);
      state.look = lerp(state.look, 1.23 * Math.tanh(azimuth / 1.05), gaze);
      state.nod = 0.18 * gaze;
      const raised = envelope(t, flyby - 0.60, flyby + 0.34, flyby + 1.89, flyby + 2.91);
      state.waveLift = raised;
      state.wave = raised * Math.sin(tau * (t - flyby) / 0.67);
      state.hand = 1.06 * raised;
      state.open = 0.98 * raised;
    },
    visit(time, state) {
      const t = localTime(time);
      state.phone = state.phoneReady = state.phonePressure = 0;
      const outward = t < turnHome;
      const moving = (t > walkStart && t < walkEnd) || (t > returnStart && t < returnEnd);
      const walkingIn = t < returnStart;
      const a = walkingIn ? walkStart : returnStart, b = walkingIn ? walkEnd : returnEnd;
      const age = clamp(t - a, 0, b - a);
      const fraction = walkProgress(age, b - a);
      state.visitingBow = walkingIn;
      visitPoint(fraction, walkingIn, state);
      state.pace = moving ? 2 + fraction * steps : 2;
      state.footBlend = moving ? ease(Math.min(age, b - a - age) / 0.54) : 0;
      const acceleration = Math.min(1, Math.min(age, b - a - age) / ramp);
      state.speed = moving ? length * (1 - Math.cos(Math.PI * acceleration)) / (2 * (b - a - ramp)) : 0;
      state.footForward = 0.040;
      state.pivot = 0;
      state.progress = 1;
      state.activity = moving ? 'walk' : 'turn';
      if (!moving) {
        let from = state.yaw, to = state.yaw, pivotStart = walkEnd;
        if (t <= walkStart) {
          from = railHeading;
          pivotStart = visitStart;
        } else if (t < turnHome) {
          to = bowHeading;
        } else if (t <= returnStart) {
          visitPoint(0, false, state);
          from = bowHeading;
          to = state.yaw;
          pivotStart = turnHome;
        } else {
          to = railHeading;
          pivotStart = returnEnd;
        }
        state.pivot = angle(to - from);
        state.progress = clamp((t - pivotStart) / pivotTime, 0, 1);
        state.yaw = from + state.pivot * MathUtils.smoothstep(state.progress, 0, 1);
      }
      state.seat = state.lean = state.hipZ = state.hand = state.open = state.nod = 0;
      state.hipY = undefined;
      state.look = 0.083 * Math.sin(time * 1.45 + foredeckGuest.id);
      if (!outward || t < walkEnd) return state;
      // The photographer turns to the run-up before raising the already
      // held phone, then follows the roll-away while lowering it.
      const rider = skate(time - 0.045, skaters[0]);
      const gaze = envelope(t, walkEnd + 0.20, takeoff - 0.92, landing + 0.74, turnHome);
      const dx = rider.x - state.x, dz = rider.z - state.z;
      const facing = angle(Math.atan2(dx, dz) - state.yaw);
      state.look = lerp(state.look, 1.16 * Math.tanh(facing / 0.94), gaze);
      const shot = envelope(t, takeoff - 1.36, takeoff - 0.23, landing + 0.11, landing + 1.08);
      state.phone = shot;
      state.phoneReady = envelope(t, takeoff - 1.75, takeoff - 1.25, landing + 0.89, landing + 1.71);
      state.phonePressure = 0.28 * state.phoneReady + 0.60 * shot +
        0.12 * envelope(t, takeoff - 0.15, takeoff + 0.07, landing, landing + 0.33);
      state.phoneAim = 1.13 * Math.tanh(facing / 0.89);
      const target = state.phoneTarget ??= new Vector3();
      target.set(dx, rider.y + 0.90 - state.y, dz).applyAxisAngle(up, -state.yaw)
        .multiplyScalar(1 / foredeckGuest.scale);
      state.phoneTilt = Math.atan2(rider.y + 0.90 - 6.62, Math.hypot(dx, dz));
      const cheer = envelope(t, landing + 0.21, landing + 0.58, landing + 0.88, landing + 1.7);
      state.hand = -0.66 * cheer;
      state.open = 0.42 * cheer;
      state.nod = gaze * (0.11 - 0.49 * state.phoneTilt - 0.31 * cheer);
      state.lean = 0.04 * shot - 0.075 * cheer;
      state.activity = 'photo';
      return state;
    },
  };
}
