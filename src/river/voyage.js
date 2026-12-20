import { LAP, STRIDE, operator, trackingTime } from './travelling.js';

export const lane = 84;
// Hold the rail clock between takes. Keep both hand-off positions on the
// river, even with the extra time spent down on the dance floor.
export const departure = 70;
const approach = 10;
const transfer = 12;
export const voyagePeriod = LAP + approach + departure;
const opening = trackingTime(7.24);
const shipSpeed = 192.8 / (approach + departure);

export function shipMotion(t) {
  return {
    heave: 0.068 * Math.sin(t * 0.78),
    pitch: 0.0065 * Math.sin(0.53 * t),
    roll: 0.0028 * Math.sin(0.72 * t + 0.4),
  };
}
const mix = (a, b, f) => a + (b - a) * f;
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
const keys = [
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
  [42, 19.89, 6.58, -3.8, 16.23, 6.18, -6.62, 64],
  [45, 18.62, 6.61, -4.69, 15.03, 6.31, -5.84, 62],
  [47, 17.82, 6.76, -4.38, 15.28, 6.39, -4.15, 62],
  [49, 18.06, 6.92, -3.34, 15.8, 6.48, -1.82, 64],
  // Cross the booth from one turntable to the other, then crane out.
  [51, 18.19, 6.96, -2.2, 15.89, 6.49, -0.1, 63],
  [54, 18.12, 7.07, -0.64, 15.9, 6.55, 0.02, 57],
  [56, 17.98, 7.17, 0.42, 15.93, 6.57, 0.04, 55],
  [58.5, 18.37, 7.42, 1.54, 15.93, 6.56, 0.01, 55],
  [61, 19.98, 8.82, 1.83, 16.15, 6.26, -0.05, 55],
  [64, 24.77, 10.37, -0.19, 18.53, 5.95, -0.22, 52],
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
function course(t) {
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

// Stretch the empty interval just after the underpass. Carriage shots and
// their sound cues still use the original rail clock. No wall-clock timers.
export function voyage(run, t, aspect, pan, ambient, water) {
  const lap = Math.floor(t / voyagePeriod + 0.5);
  const a = t - lap * voyagePeriod;
  // End the insert exactly at the start of the next take. The first
  // itinerary must never request a negative train index on initial load.
  const rail = lap * LAP - opening - ramp(-a - approach) + ramp(a - departure);
  const s = run(rail, aspect, pan, ambient);
  s.shipX = lap * STRIDE - 109.8 - shipSpeed * (a + approach);

  if (a <= -approach || a >= departure + transfer) return s;
  const hand = operator(ambient);
  const portrait = 1 - smooth((aspect - 0.5) / 0.83);
  let [x, y, z, lookX, lookY, lookZ, fov] = course(a);
  const along = handoff((a - departure) / transfer);
  const reveal = handoff((a + approach) / 9) * (1 - along);
  s.reveal = reveal;
  const aboard = smooth((a - 24) / 5) * (1 - smooth((a - 60) / 7));
  // Changing aspect must never push a handheld camera into the next guest.
  // Widen the lens instead and let nearby shoulders pass the near plane.
  const aerial = portrait * (1 - aboard);
  x += (x - lookX) * aerial * (0.78 - 0.48 * smooth((a - 2) / 11));
  z += (z - lookZ) * 0.11 * aerial;
  y += aerial * (1.9 - 0.94 * smooth((a - 5) / 10)) + 0.055 * portrait * aboard;
  s.near = mix(0.95, 0.085, aboard);
  const sway = shipMotion(ambient);
  const rise = aboard * (sway.heave - x * sway.roll + z * sway.pitch);
  const drift = 1 - 0.56 * aboard;
  const yaw = Math.atan2(x - lookX, z - lookZ) - lap * 6 * Math.PI + hand.yaw;
  const pitch = Math.atan2(lookY - y, Math.hypot(x - lookX, z - lookZ)) + hand.tilt;

  // On departure catch the train with a single accelerating dolly.
  // Interpolating directly to the moving train adds its speed twice.
  const coasting = s.cameraX + 69 * Math.sin(Math.PI * along);
  s.cameraX = mix(coasting, s.shipX + x + hand.x * drift + aboard * y * sway.roll, reveal);
  s.cameraZ = mix(s.cameraZ, lane + z + hand.z * drift - aboard * y * sway.pitch, reveal);
  s.eye = mix(s.eye, water + y + hand.y * drift + rise, reveal);
  s.angle = mix(s.angle, yaw + pan * aspect * 0.18, reveal);
  s.pitch = mix(s.pitch, pitch, reveal);
  s.fov = mix(s.fov, fov + portrait * (7 + aboard * 4), reveal);
  s.roll = mix(
    s.roll,
    hand.roll + 0.006 * Math.sin(a * 0.51) + aboard * 0.009 * Math.sin(a * 0.84),
    reveal
  );
  s.horizon = mix(s.horizon, 0.447 + 0.047 * portrait + 0.028 * aboard * (1 - portrait), reveal);
  s.cameraSpeed = mix(s.cameraSpeed, -shipSpeed, reveal);
  return s;
}
