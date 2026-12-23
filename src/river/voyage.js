import { MathUtils, Vector3 } from 'three';
import { cues, runPhase, runStart, skateLine } from './skateRuns.js';
import { createScooterCourse, easeScooter, scooterShots } from './scooterMotion.js';
import { LAP, STRIDE, operator, trackingTime } from './travelling.js';

export const lane = 84;
const dolphinDeparture = 70;
export const departure = 121;
const approach = 10;
const transfer = 12;
export const voyagePeriod = LAP + approach + departure;
const opening = trackingTime(7.24);
// Dolphin crossings use this same signed liner velocity to recover the
// world position of a breach when opening the panorama mid-flight.
export const shipSpeed = 2.41;
export const scooterCourse = createScooterCourse(voyagePeriod, shipSpeed, lane);

export function shipMotion(t) {
  return {
    heave: 0.068 * Math.sin(t * 0.78),
    pitch: 0.0065 * Math.sin(0.53 * t),
    roll: 0.0028 * Math.sin(0.72 * t + 0.4),
  };
}
const mix = (a, b, f) => a + (b - a) * f;
const { smootherstep } = MathUtils;
const smooth = (x) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};
// Round off acceleration at the joins without steepening the middle of
// the blend, where the train and ship cameras are farthest apart.
const handoff = (x) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x) + 3 * (x * (1 - x)) ** 2 * (2 * x - 1) ** 5;
};

// Metres in the ship's frame, measured aft, above the water and to starboard.
// Time, camera XYZ, target XYZ, vertical field. The positive
// side of the dance floor in model space is starboard-negative here.
const sternKeys = [
  [-10, 86, 17, -71, 3, 7, 0, 45],
  [-5, 89, 29, -18, 8, 7.8, 0, 43],
  [0, 56, 20.5, 65, 3, 8.35, 0, 43],
  [5, 51, 17, 42, 13, 6.6, 0, 43],
  [10, 42, 13.7, 16, 21, 5.75, 0, 45],
  [15, 34, 9, 3.8, 22.4, 5.8, 0, 47],
  [20, 31.1, 7.29, -1.52, 22.54, 5.75, -1.75, 48],
  [24, 30.46, 6.94, -5.91, 24.36, 5.47, -4.98, 49],
  // Drop behind the toast and enter between the two lines of dancers.
  [27, 29.14, 6.74, -3.68, 23.41, 5.94, -1.24, 55],
  [30, 26.95, 6.58, -1.37, 21.68, 6.01, -0.54, 60],
  [33, 24.71, 6.54, -0.72, 19.94, 6.08, -0.89, 62],
  [36, 22.45, 6.57, -0.58, 18.13, 6.09, -2.05, 63],
  [39, 20.86, 6.62, -1.95, 17.58, 6.14, -5.21, 64],
  // Skim the bar and turn in front of the loudspeaker.
  [42, 19.89, 6.58, -3.8, 16.23, 6.18, -6.62, 62],
  [45, 18.62, 6.64, -4.69, 15.03, 6.31, -5.84, 56],
  [47, 17.82, 6.85, -4.38, 15.28, 6.43, -4.15, 50],
  [49, 18.06, 7.15, -3.34, 15.8, 6.67, -1.82, 43.5],
  // Hold the face and the working surface together through the mix.
  [51, 18.19, 7.38, -2.2, 15.89, 6.74, -0.1, 37],
  [54, 17.85, 7.51, -0.64, 15.9, 6.73, 0.02, 31],
  [56, 17.78, 7.45, 0.42, 15.93, 6.75, 0.04, 31],
  [58.5, 18.37, 7.473, 1.54, 15.93, 6.83, 0.01, 36],
  [61, 19.98, 8.82, 1.83, 16.15, 6.54, -0.05, 44],
  [64, 24.77, 10.37, -0.19, 18.53, 5.95, -0.22, 50],
  [68, 32.7, 10.77, -9.85, 22.1, 5.74, -2.63, 46],
  [73, 52, 18, -28, 12, 7, 0, 44],
  [78, 83, 23, -42, 3, 8, 0, 41],
  [82, 110, 24, -48, 0, 8, 0, 40],
];
// Match position, speed and acceleration at the ends of the rail hold.
function ramp(t) {
  if (t <= 0) return 0;
  if (t >= 1) return t;
  return t * t * t * (6 + t * (-8 + 3 * t));
}
function course(t, keys) {
  let i = 1;
  while (i < keys.length - 1 && t > keys[i][0]) i++;
  const a = keys[i - 1],
    b = keys[i],
    p = keys[Math.max(0, i - 2)],
    n = keys[Math.min(i + 1, keys.length - 1)];
  const span = b[0] - a[0],
    k = (t - a[0]) / span;
  return a.slice(1).map((v, j) => {
    const m = j + 1,
      d = b[m] - v,
      u = (span * (b[m] - p[m])) / (b[0] - p[0]),
      w = (span * (n[m] - a[m])) / (n[0] - a[0]);
    return v + k * (u + k * (3 * d - 2 * u - w + k * (u + w - 2 * d)));
  });
}

const bowFocus = new Vector3();
const scooterFocus = {};
const scooterViews = [
  { dollyIn: 80.2, dollyOut: 84.9, lensIn: 81.45, lensOut: 83.8,
    panIn: 79.45, panOut: 83.65, panEnd: 89.25, ahead: 7.1, side: 7.3, eye: 5.05, turnRoom: 6.9 },
  { dollyIn: 111.05, dollyOut: 113.8, panIn: 109.75, panOut: 116.72, portraitHold: .48,
    ahead: 8.7, side: 6.85, eye: 5.35, turnRoom: 1.6 },
];
const scooterSamples = [[-.44, 1], [-.22, 4], [0, 6], [.22, 4], [.44, 1]];
const [spin, railIn, railOut, flip] = cues[0];
const skateAccents = [spin, { start: railIn.start, end: railOut.end }, flip];
const scooterLandings = scooterShots.map(({ id, at }) =>
  scooterCourse.events.find(cue => cue.id === id && cue.at === at).land);

function accent(time, start, end) {
  return smootherstep(time, start - 0.75, start + 0.12) *
    (1 - smootherstep(time, end, end + 0.95));
}

function portLimit(z) {
  const limit = -16.9;
  const margin = 3;
  const u = (limit - z + margin) / (2 * margin);
  if (u <= 0) return limit;
  if (u >= 1) return z;
  // Integrate smoothstep so that velocity eases monotonically to zero.
  return limit - margin * u ** 3 * (2 - u);
}

function scooterView(shot, a, portrait) {
  const view = scooterViews[shot.id];
  const weight = easeScooter((a - shot.inStart) / (view.dollyIn - shot.inStart)) *
    (1 - easeScooter((a - view.dollyOut) / (shot.outEnd - view.dollyOut)));
  // The first pass has less time to enter and leave. Ease its lens separately.
  const lens = view.lensIn === undefined ? weight :
    easeScooter((a - shot.inStart) / (view.lensIn - shot.inStart)) *
    (1 - easeScooter((a - view.lensOut) / (shot.outEnd - view.lensOut)));
  const panOut = view.panOut + (view.portraitHold ?? 0) * portrait;
  const panEnd = view.panEnd ?? shot.outEnd;
  const follow = handoff((a - shot.inStart) / (view.panIn - shot.inStart)) *
    (1 - easeScooter((a - panOut) / (panEnd - panOut)));

  // Sample the contact trajectory, including the straight line in the air.
  // The symmetric filter smooths the dolly through changes in track curvature
  // and gives the same answer when paused or when a frame is reached by seeking.
  let x = 0, z = 0, leadX = 0, leadZ = 0;
  for (const [offset, share] of scooterSamples) {
    const boat = scooterCourse.contact(shot.id, a + offset, 0, scooterFocus);
    x += share * boat.x / 16;
    z += share * (boat.z - lane) / 16;
    leadX += share * boat.vx / 16;
    leadZ += share * boat.vz / 16;
  }
  const turnRoom = view.turnRoom * easeScooter((a - shot.at - 1.1) / 2.45);
  const attention = accent(a, shot.at, scooterLandings[shot.id]);
  const lookX = x + leadX * .065;
  const lookZ = z + leadZ * .065;
  const lookY = 1.35 + .34 * portrait + .22 * attention;
  const reach = 2 * (1 - .022 * attention);
  return {
    weight, follow, lens,
    x: mix(lookX, x + view.ahead + 1.65 * portrait, reach),
    y: mix(lookY, view.eye + .84 * portrait, reach),
    z: portLimit(mix(lookZ, z - view.side - 1.05 * portrait - turnRoom, reach)),
    lookX,
    lookZ,
    lookY,
  };
}

// Loop around the port side, then hold a diagonal over the forward skating
// lane before clearing the liner. All coordinates remain in the ship frame.
const bowKeys = [
  [70, 48, 14, -25, 16, 5.5, 0, 46],
  [75, 65, 17.8, -35, 18, 5, 1, 45],
  [79, 45, 18.3, -37, 17, 7, 0, 45],
  [84, 5, 18.2, -35, -13, 7.8, 0, 44],
  [89, -25.6, 16.8, -24, -33.2, 5.2, 0, 42],
  [93, -34.3, 14.5, -12.9, -36.1, 4.65, 0, 42],
  [97, -36.1, 13.9, -9.1, -36.4, 4.55, 0.1, 43],
  [101, -37.3, 13.2, -9.9, -37.1, 4.56, 0.1, 43],
  [104, -38.2, 14.2, -13.1, -36.8, 4.65, 0, 42],
  [108, -26, 16.3, -23, -29, 6.4, 0, 44],
  [112, 11, 18.5, -31, -15.5, 7.6, 0, 45],
  [116, 66, 21, -37, -2, 8, 0, 45],
  [121, 171, 23, -41, 3, 8, 0, 43],
  [127, 333, 24, -44, 3, 8, 0, 41],
  [133, 515, 24, -48, 0, 8, 0, 40],
];

function shipView(s, a, end, lap, aspect, pan, ambient, water, shipX, foredeck) {
  const hand = operator(ambient);
  const portrait = 1 - smooth((aspect - 0.5) / 0.83);
  let [x, y, z, lookX, lookY, lookZ, fov] = course(a, foredeck ? bowKeys : sternKeys);
  const along = handoff((a - end) / transfer);
  const reveal = handoff((a + approach) / 9) * (1 - along);
  const aboard = smooth((a - 24) / 5) * (1 - smooth((a - 60) / 7));
  const bowClose = foredeck ? smooth((a - 86) / 8) * (1 - smooth((a - 104) / 8)) : 0;
  // Changing aspect must never push a handheld camera into the next guest.
  // Widen the lens instead and let nearby shoulders pass the near plane.
  const aerial = portrait * (1 - aboard) * (1 - bowClose);
  x += (x - lookX) * aerial * (0.78 - 0.48 * smooth((a - 2) / 11));
  z += (z - lookZ) * (0.11 * aerial + 0.03 * portrait * bowClose);
  y += aerial * (1.9 - 0.94 * smooth((a - 5) / 10)) + 0.055 * portrait * aboard;
  if (bowClose > 0) {
    const chase = smooth((a - 90) / 2.8) * (1 - smooth((a - 103.5) / 3.2));
    const time = runPhase(a + 0.16);
    skateLine(0, time - 0.41, bowFocus);
    const x0 = bowFocus.x, z0 = bowFocus.z;
    skateLine(0, time + 0.41, bowFocus);
    const targetX = -(x0 + bowFocus.x) / 2, targetZ = -(z0 + bowFocus.z) / 2;
    const phase = a - runStart;
    let attention = 0;
    for (const { start, end } of skateAccents) attention += accent(phase, start, end);
    const follow = chase * (0.22 + 0.33 * portrait + .045 * attention);
    const stemAir = smooth((a - 93.25) / 1.35) * (1 - smooth((a - 95.3) / 1.75));
    lookX = mix(lookX, targetX, follow) - 0.83 * portrait * stemAir;
    lookZ = mix(lookZ, targetZ, follow * 0.75);
    y -= 0.38 * portrait * bowClose;
    z += 1.5 * portrait * chase;
    fov += 2.6 * portrait * bowClose;

    // Truck aft during the run-up to fit the filmer and rider.
    // Hold the diagonal through the roll-away.
    const filming = portrait * smootherstep(a, 96.2, 99.2) * (1 - smootherstep(a, 102.6, 105));
    x += 5.5 * filming;
    y -= 0.35 * filming;
    z -= 0.5 * filming;
    lookX += 0.25 * filming;

    // Pull back along the sightline and open the lens while the bowl is the subject.
    const wide = smootherstep(a, 89.25, 96) * (1 - smootherstep(a, 104, 110.2));
    const distance = 1.29 * wide - .054 * attention;
    lookY += .15 * attention;
    x += (x - lookX) * distance;
    y += (y - lookY) * distance + 4.5 * wide;
    z += (z - lookZ) * distance;
    fov += 6 * wide;
  }
  let formLift = bowClose * (0.025 + 0.15 * portrait);
  if (!foredeck) {
    const booth = smootherstep(a, 45, 51) * (1 - smootherstep(a, 58, 65));
    formLift += booth * (0.073 + 0.087 * portrait);
  }
  const sway = shipMotion(ambient);
  const ride = Math.max(aboard, bowClose);
  const rise = ride * (sway.heave - x * sway.roll + z * sway.pitch);
  const drift = 1 - 0.56 * ride;
  let bearing = Math.atan2(x - lookX, z - lookZ);
  if (foredeck && bearing < 0) bearing += 2 * Math.PI;
  let pitch = Math.atan2(lookY - y, Math.hypot(x - lookX, z - lookZ)) + hand.tilt;
  if (foredeck) {
    const shot = scooterShots.find(({ inStart, outEnd }) => a > inStart && a < outEnd);
    if (shot) {
      const scooterFrame = scooterView(shot, a, portrait);
      const { weight, follow, lens } = scooterFrame;
      formLift = Math.max(formLift, (0.015 + 0.025 * portrait) * weight);
      x = mix(x, scooterFrame.x, weight);
      y = mix(y, scooterFrame.y, weight);
      z = mix(z, scooterFrame.z, weight);
      // On the first dive use the approaching dolly for part of the sightline.
      // On the second, pick up the rider at the bow and settle onto the hull
      // once it has rounded the bow. At the stern the pan follows the wake.
      const anticipate = shot.id === 0 ? .68 * (1 - easeScooter((a - 78.9) / 1.3)) : 0;
      const dx = mix(x, scooterFrame.x, anticipate) - scooterFrame.lookX;
      const dz = mix(z, scooterFrame.z, anticipate) - scooterFrame.lookZ;
      const settle = shot.id === 1 ? easeScooter((a - 109.45) / 1.7) : 1;
      const aim = mix((126 - 2 * portrait) * Math.PI / 180, Math.atan2(dx, dz), settle);
      const stairs = shot.id === 0
        ? .13 * portrait * easeScooter((a - 83.45) / 1.4) * (1 - easeScooter((a - 86) / 3.6))
        : 0;
      const offset = aim - stairs - bearing;
      bearing += follow * Math.atan2(Math.sin(offset), Math.cos(offset));
      const aimY = mix(y, scooterFrame.y, anticipate);
      pitch = mix(pitch, Math.atan2(scooterFrame.lookY - aimY, Math.hypot(dx, dz)) + hand.tilt, follow);
      fov = mix(fov, 55 + .65 * portrait, lens);
    }
  }
  const yaw = bearing - lap * 6 * Math.PI + hand.yaw;

  // On departure catch the train with a single accelerating dolly.
  // Interpolating directly to the moving train adds its speed twice.
  const coasting = s.cameraX + 69 * Math.sin(Math.PI * along);
  return {
    reveal,
    formLift: formLift * reveal,
    near: mix(0.95, 0.085, ride),
    cameraX: mix(coasting, shipX + x + hand.x * drift + ride * y * sway.roll, reveal),
    cameraZ: mix(s.cameraZ, lane + z + hand.z * drift - ride * y * sway.pitch, reveal),
    eye: mix(s.eye, water + y + hand.y * drift + rise, reveal),
    angle: mix(s.angle, yaw + pan * aspect * 0.18, reveal),
    pitch: mix(s.pitch, pitch, reveal),
    fov: mix(s.fov, fov + portrait * (7 + aboard * 4 - 1.5 * bowClose), reveal),
    roll: mix(
      s.roll,
      hand.roll + 0.006 * Math.sin(a * 0.51) + aboard * 0.009 * Math.sin(a * 0.84),
      reveal
    ),
    horizon: mix(
      s.horizon,
      mix(0.447 + 0.047 * portrait + 0.028 * aboard * (1 - portrait), 0.416, bowClose),
      reveal
    ),
    cameraSpeed: mix(s.cameraSpeed, -shipSpeed, reveal),
  };
}

// Hold the rail clock until the end of the foredeck shot. The liner keeps
// its original velocity, including through the two dolphin breaches.
export function voyage(run, t, aspect, pan, ambient, water) {
  const lap = Math.floor(t / voyagePeriod + 0.5);
  const a = t - lap * voyagePeriod;
  const railStart = lap * LAP - opening - ramp(-a - approach);
  const s = run(railStart + ramp(a - departure), aspect, pan, ambient);
  const shipX = lap * STRIDE - 109.8 - shipSpeed * (a + approach);
  s.shipX = shipX;
  s.voyageTime = a;
  s.skateTime = t;
  if (a <= -approach || a >= departure + transfer) return s;

  // Follow the original dolphin framing through the second landing, then
  // peel off the rail hand-off and fly forward along the ship instead.
  const turn = handoff((a - 72.55) / 4.8);
  const foredeck = turn > 0
    ? shipView(s, a, departure, lap, aspect, pan, ambient, water, shipX, true)
    : null;
  if (turn < 1) {
    const dolphinRail = a > dolphinDeparture
      ? run(railStart + ramp(a - dolphinDeparture), aspect, pan, ambient)
      : s;
    const tail = shipView(dolphinRail, a, dolphinDeparture, lap, aspect, pan, ambient, water, shipX, false);
    for (const key of Object.keys(tail)) s[key] = foredeck ? mix(tail[key], foredeck[key], turn) : tail[key];
    if (a > dolphinDeparture) s.reveal = 1;
  } else Object.assign(s, foredeck);

  // Follow the water on either side of the stern with an eased pan and tilt.
  // The dolly and lens keep their course, and drag remains additive.
  const portrait = 1 - smooth((aspect - 0.5) / 0.83);
  const starboard = smootherstep(a, 4.1, 8.15) * (1 - smootherstep(a, 9.55, 13));
  const landing = smootherstep(a, 8.12, 9.38);
  const port = smootherstep(a, 65.85, 69.85) * (1 - smootherstep(a, 70.7, 72.4));
  const portTilt = smootherstep(a, 66.3, 70.2) * (1 - smootherstep(a, 73.45, 76.4));
  // Hold enough water in frame for the next breach during the foredeck turn.
  const turnTilt = smootherstep(a, 69.65, 71.82) * (1 - smootherstep(a, 71.78, 74.9));
  s.angle += (mix(0.21, 0.34, portrait) + mix(0.025, 0.12, portrait) * landing) * starboard -
    mix(0.25, 0.36, portrait) * port;
  s.pitch -= (mix(0.17, 0.09, portrait) + 0.025 * landing) * starboard +
    mix(0.16, 0.12, portrait) * portTilt + mix(0.17, 0.055, portrait) * turnTilt;
  return s;
}
