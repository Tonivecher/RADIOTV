import { LAP, STRIDE, operator, trackingTime } from './travelling.js';

export const lane = 84;
export const voyagePeriod = LAP + 40;
const opening = trackingTime(7.24);
const shipSpeed = 4.82;
const mix = (a, b, f) => a + (b - a) * f;
const smooth = (x) => {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
};

// Metres in the ship's frame, measured aft, above the water and to starboard.
// Time, camera XYZ, target XYZ, vertical field. Keep the lens over the open
// stern and out of the side bars even at the tightest point in the arc.
const keys = [
  [-10, 86, 17, -71, 3, 7, 0, 45],
  [-5, 89, 29, -18, 8, 7.8, 0, 43],
  [0, 56, 20.5, 65, 3, 8.35, 0, 43],
  [5, 51, 17, 42, 13, 6.6, 0, 43],
  [10, 42, 13.7, 16, 21, 5.75, 0, 45],
  [15, 34, 9, 3.8, 22.4, 5.8, 0, 47],
  [20, 31.1, 7.29, -1.52, 22.54, 5.75, -1.75, 48],
  [24, 30.46, 6.94, -5.91, 24.36, 5.47, -4.98, 49],
  [28, 32.7, 10.77, -9.85, 22.1, 5.74, -2.63, 46],
  [33, 52, 18, -28, 12, 7, 0, 44],
  [38, 83, 23, -42, 3, 8, 0, 41],
  [42, 110, 24, -48, 0, 8, 0, 40],
];
// Match both position and speed at the ends of the rail hold.
function ramp(t) {
  if (t <= 0) return 0;
  if (t >= 1) return t;
  return t * t * (2 - t);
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
  const rail = lap * LAP - opening - ramp(-a - 10) + ramp(a - 30);
  const s = run(rail, aspect, pan, ambient);
  s.shipX = lap * STRIDE - 158 - shipSpeed * a;

  if (a <= -10 || a >= 42) return s;
  const hand = operator(ambient);
  const portrait = 1 - smooth((aspect - 0.5) / 0.83);
  let [x, y, z, lookX, lookY, lookZ, fov] = course(a);
  const reveal = smooth((a + 10) / 9) * (1 - smooth((a - 30) / 12));
  s.reveal = reveal;
  const wide = 1 + portrait * (0.78 - 0.48 * smooth((a - 2) / 11));
  x = lookX + (x - lookX) * wide;
  z = lookZ + (z - lookZ) * (1 + 0.11 * portrait);
  y += portrait * (1.9 - 0.94 * smooth((a - 5) / 10));
  const yaw = Math.atan2(x - lookX, z - lookZ) - lap * 6 * Math.PI + hand.yaw;
  const pitch = Math.atan2(lookY - y, Math.hypot(x - lookX, z - lookZ)) + hand.tilt;

  // On departure catch the train with a single accelerating dolly.
  // Interpolating directly to the moving train adds its speed twice.
  const along = a > 30 ? smooth((a - 30) / 12) : 0;
  const coasting = s.cameraX + 69 * Math.sin(Math.PI * along);
  s.cameraX = mix(coasting, s.shipX + x + hand.x, reveal);
  s.cameraZ = mix(s.cameraZ, lane + z + hand.z, reveal);
  s.eye = mix(s.eye, water + y + hand.y, reveal);
  s.angle = mix(s.angle, yaw + pan * aspect * 0.18, reveal);
  s.pitch = mix(s.pitch, pitch, reveal);
  s.fov = mix(s.fov, fov + portrait * 7, reveal);
  s.roll = mix(s.roll, hand.roll + 0.006 * Math.sin(a * 0.51), reveal);
  s.horizon = mix(s.horizon, 0.447 + 0.047 * portrait, reveal);
  s.cameraSpeed = mix(s.cameraSpeed, -shipSpeed, reveal);
  return s;
}
