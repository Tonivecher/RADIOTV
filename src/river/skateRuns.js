import { MathUtils, Vector3 } from 'three';
import { parkHeight } from './skateTerrain.js';

export const runStart = 91;
const duration = 16;

// Time, position and velocity in ship coordinates. Shared tangents keep the
// board heading continuous on the pump, and ease it into the straight rail.
const lead = [
  [0, 38.9, -1.55, -4.7, 0.1],
  [0.87, 34.8, -1.2, -4.8, 0.15],
  [1.50, 32.92, -0.5, -0.9, 2.3],
  [2.08, 32.9, 1.06, 0.95, 2.9],
  [2.72, 34.0, 2.25, 2.85, 1.64],
  [3.16, 35.6, 3.03, 4.4, 1.75],
  [3.78, 38.14, 3.79, 3.9, -0.62],
  [4.39, 39.9, 2.05, 2.3, -3.72],
  [4.98, 40.3, -0.23, -1.0, -3.2],
  [5.50, 39.4, -0.78, -3.22, 0],
  [5.86, 38.12, -0.78, -4.5, 0],
  [6.57, 34.68, -0.78, -4.9, 0],
  [6.94, 33.25, -0.92, -2.4, -1.11],
  [7.62, 33.12, -1.88, 1.29, -1.2],
  [8.36, 35.14, -2.18, 4.26, 0.2],
  [9.07, 38.84, -1.78, 4.75, 0.75],
  [9.83, 40.84, -0.57, 0.78, 2.12],
  [10.63, 40.54, 1.13, -2.0, 1.43],
  [11.33, 38.02, 1.59, -4.88, -0.14],
  [12.13, 34.0, 0.68, -4.35, -1.43],
  [12.76, 33.08, -0.64, 0.66, -2.37],
  [13.45, 34.46, -2.05, 4.08, -0.9],
  [14.42, 39.62, -2.20, 3.3, 0.61],
  [15.19, 41.05, -1.22, -0.39, 1.2],
  [16, 38.9, -1.55, -4.7, 0.1],
];

const port = [
  [0, 33.907, 1.715, 2.419, 2.637],
  [0.97, 37.128, 3.207, 4.59, 0.515],
  [1.9, 40.452, 1.456, 3.284, -3.287],
  [2.63, 41.022, -1.429, -2.057, -3.344],
  [3.49, 37.368, -3.193, -4.957, 0.265],
  [4.44, 33.479, -2.336, -2.673, 1.162],
  [5.18, 32.569, -0.94, -0.596, 2.075],
  [6.02, 33.366, 1.433, 2.417, 2.555],
  [6.96, 37.098, 3.139, 4.424, 0.461],
  [7.88, 40.231, 1.984, 2.186, -3.136],
  [8.61, 39.403, 0.335, -1.971, -1.954],
  [9.56, 36.164, 0.522, -4.247, 1.589],
  [10.45, 33.151, 1.414, -1.707, 2.305],
  [11.17, 33.401, 2.673, 2.963, 1.105],
  [12.01, 37.166, 3.111, 4.411, -0.441],
  [12.97, 40.157, 2.276, 2.492, -2.372],
  [13.72, 40.963, 0.907, -2.545, -0.56],
  [14.84, 35.996, -1.965, -5.541, 0.622],
  [15.4, 33.824, -0.61, -0.715, 3.434],
  [16, 33.907, 1.715, 2.419, 2.637],
];

const stem = [
  [0, 39.253, 2.223, -2.656, -1.906],
  [0.88, 37.003, 1.068, -1.837, -4.34],
  [1.75, 37.202, -3.389, 1.62, -1.684],
  [2.46, 38.21, -2.53, 1.65, 2.29],
  // Inside the stem turn, the white rider leaves the landing bank to the lead.
  [3.16, 38.85, -1.319, 1.534, 1.54],
  [3.93, 40.067, -0.46, -1.273, 1.44],
  [4.7, 37.911, 0.081, -4.841, 0.175],
  [5.58, 35.405, 0.858, -2.069, -2.424],
  [6.38, 35.105, -3.158, 1.745, -3.299],
  [7.22, 38.552, -2.946, 5.447, 1.443],
  [7.97, 41.138, -1.22, 1.445, 2.331],
  [8.71, 41.301, 0.855, -1.597, 2.915],
  [9.59, 38.869, 2.727, -4.264, 0.593],
  [10.55, 35.41, 2.85, -2.899, -1.193],
  [11.21, 34.276, 0.923, -2.106, -2.497],
  [11.93, 33.166, -0.719, 1.631, -2.83],
  [12.78, 35.725, -3.016, 5.189, -0.998],
  [13.79, 40.113, -2.304, 2.752, 1.925],
  [14.43, 41.427, -0.345, 0.689, 3.924],
  [15.16, 40.735, 1.636, -1.672, 1.968],
  [16, 39.253, 2.223, -2.656, -1.906],
];

export const routes = [lead, port, stem];
export const cues = [
  [
    { start: 3.16, end: 4.39, trick: 'spin', gravity: 13.4 },
    { start: 5.50, end: 5.86, trick: 'transfer', gravity: 10, toRail: true },
    { start: 6.57, end: 6.94, trick: 'transfer', gravity: 7.5, fromRail: true },
    { start: 8.44, end: 9.18, trick: 'flip', gravity: 11.6 },
  ],
  [
    { start: 3.34, end: 4.12, trick: 'shifty', gravity: 10.4 },
    { start: 10.87, end: 11.53, trick: 'shifty', gravity: 12.1 },
  ],
  [
    { start: 0.96, end: 1.54, trick: 'tuck', gravity: 13.0 },
    { start: 5.76, end: 6.29, trick: 'tuck', gravity: 13.2 },
    { start: 12.26, end: 13.02, trick: 'tuck', gravity: 10.7 },
  ],
];

export const railEntry = 5.86;
export const railExit = 6.57;
export const runPhase = (time) => MathUtils.euclideanModulo(time - runStart, duration);

function hermite(x, y, vx, vy, u, span) {
  return x + u * (vx * span + u * (3 * (y - x) - (2 * vx + vy) * span +
    u * (2 * (x - y) + (vx + vy) * span)));
}

export function skateLine(index, phase, out) {
  const keys = routes[index], t = MathUtils.euclideanModulo(phase, duration);
  let i = 1;
  while (keys[i][0] <= t) i++;
  const [a, x, z, vx, vz] = keys[i - 1], [b, u, w, vu, vw] = keys[i];
  const span = b - a, f = (t - a) / span;
  return out.set(hermite(x, u, vx, vu, f, span), 0, hermite(z, w, vz, vw, f, span));
}

// Tabulate travelled distance once. A seek or dropped frame then gives the
// same wheel angle as uninterrupted playback, including at the loop seam.
const ticks = 120;
const odometers = routes.map((_, line) => {
  const values = new Float64Array(duration * ticks + 1);
  const a = skateLine(line, 0, new Vector3()), b = new Vector3();
  a.y = parkHeight(a.x, a.z);
  for (let i = 1; i < values.length; i++) {
    skateLine(line, i / ticks, b);
    b.y = parkHeight(b.x, b.z);
    values[i] = values[i - 1] + a.distanceTo(b);
    a.copy(b);
  }
  return values;
});

export function wheelTravel(line, phase, radius) {
  const tick = phase * ticks, i = Math.floor(tick), table = odometers[line];
  const perimeter = table.at(-1), turn = 2 * Math.PI;
  const radians = Math.round(perimeter / (radius * turn)) * turn;
  return MathUtils.lerp(table[i], table[i + 1], tick - i) * radians / perimeter;
}
