import { CatmullRomCurve3, Vector3 } from 'three';
import { uphillSoleReach } from './passengerSole.js';

export const stair = {
  firstX: -39.43, firstY: 1.175, run: 0.198, rise: 0.192, count: 20,
  sideZ: 5.53, bridgeStart: -35.625, bridgeEnd: -35.34, landingY: 1.141,
};

export function stairSurface(x) {
  if (x >= stair.bridgeStart) return 5;
  const n = Math.min(stair.count - 1, Math.floor((x - stair.firstX + 0.155) / stair.run));
  return n < 0 ? stair.landingY : stair.firstY + n * stair.rise + 0.026;
}

export function stairFooting(x, yaw, scale) {
  const edge = stair.firstX - 0.155;
  // On ascent the grade leads the uphill placement. Give each side of the
  // stance the same tread near a riser, then fit the shoe under the next tread.
  const supportX = x - 0.28 * stair.run * Math.max(0, Math.sin(yaw)) ** 4;
  if (supportX >= stair.bridgeStart) return x;
  const n = Math.floor((supportX - edge) / stair.run);
  const uphill = Math.min(stair.bridgeStart, edge + (n + 1) * stair.run);
  const fit = uphill - uphillSoleReach(yaw) * scale - (n < 0 ? 0.009 : 0.035);
  return n < 0 ? Math.min(x, fit) : Math.max(edge + n * stair.run + 0.003, fit);
}

export function stairGrade(x) {
  const a = stair.firstX - 0.22, b = stair.bridgeStart + 0.07;
  // Round the approach to the mean grade over roughly one tread.
  // The shoes still use the discrete surfaces and nosings.
  const rounding = 0.23;
  const ramp = (d) => d < -rounding ? 0 : d > rounding ? d : (d + rounding) ** 2 / (4 * rounding);
  return stair.landingY + (5 - stair.landingY) * (ramp(x - a) - ramp(x - b)) / (b - a);
}

function loop(side) {
  return [...side, ...side.slice(1, -1).reverse().map(([x, z]) => [x, -z])];
}

const decks = [
  { y: 12.13, count: 6, points: loop([
    [-9.6, 0], [-9.6, 5.75], [-9.08, 7.31], [-7.83, 8.19], [-6.31, 8.39],
    [-4.6, 8.39], [-1, 8.39], [4, 8.39], [9, 8.39], [14, 8.39], [19, 8.39],
    [21.4, 8.39], [23.06, 8.26], [24.9, 7.8], [26.65, 6.78], [28.07, 5.45],
    [28.99, 3.78], [29.48, 1.92], [29.7, 0],
  ]) },
  { y: 15.37, count: 6, branch: [6, 3.5], points: loop([
    [-5.16, 0], [-5.19, 3.9], [-5, 6.47], [-3.88, 7.54], [-1.9, 7.59],
    [1, 7.59], [4, 7.59], [7, 7.59], [11, 7.59], [15, 7.59], [19.9, 7.58],
    [21.65, 7.4], [23.39, 6.69], [24.92, 5.65], [26, 4.1], [27.03, 2.32], [27.25, 0],
  ]) },
  { y: 18.35, count: 4, branch: [15.8, 13], points: loop([
    [4.06, 0], [4.06, 4.08], [4.82, 5.75], [6.15, 6.26], [9.4, 6.28], [13, 6.28],
    [17, 6.28], [19.73, 6.28], [21.63, 5.72], [23.25, 4.68], [24.33, 3.28],
    [24.42, 1.64], [24.55, 0],
  ]) },
  ...[-1, 1].map((side) => ({
    y: 5, count: 1, stairs: true, points: [
      [-39.87, side * 5.53], [-39.51, side * 5.93], [-38.8, side * 5.94],
      [-36.23, side * 5.94], [-35.43, side * 5.94], [-34.6, side * 5.94],
      [-34.18, side * 5.53], [-34.6, side * 5.12], [-35.43, side * 5.12],
      [-36.23, side * 5.12], [-38.8, side * 5.12], [-39.51, side * 5.13],
    ],
  })),
];

function curve(points, closed = false) {
  return new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), closed);
}

function track(path) {
  const raw = path.getPoints(2400);
  const lengths = [0];
  for (let i = 1; i < raw.length; i++) lengths.push(lengths[i - 1] + raw[i].distanceTo(raw[i - 1]));
  const length = lengths.at(-1);
  const n = Math.ceil(length / 0.035);
  const pts = [];
  for (let i = 0, j = 1; i <= n; i++) {
    const distance = length * i / n;
    while (j < lengths.length - 1 && lengths[j] < distance) j++;
    const t = (distance - lengths[j - 1]) / (lengths[j] - lengths[j - 1]);
    pts.push(raw[j - 1].clone().lerp(raw[j], t));
  }
  return {
    length,
    sample(distance, out) {
      const t = Math.max(0, Math.min(n, distance / length * n));
      const i = Math.min(n - 1, Math.floor(t));
      return out.copy(pts[i]).lerp(pts[i + 1], t - i);
    },
  };
}

function nearest(path, x, side) {
  const p = new Vector3();
  let best = Infinity, at = 0;
  for (let d = 0; d < path.length; d += 0.035) {
    path.sample(d, p);
    const cost = Math.abs(p.x - x) + (p.z * side < 5 ? 100 : 0);
    if (cost < best) {
      best = cost;
      at = d;
    }
  }
  return at;
}

function network(deck) {
  const ring = track(curve(deck.points, true));
  const n = deck.stairs ? 2 : Math.max(6, Math.round(ring.length / 7));
  const marks = deck.landing ? [0, nearest(ring, -34.18, 1)] :
    Array.from({ length: n }, (_, i) => ring.length * i / n);
  if (deck.branch) {
    const [mouth, bend] = deck.branch;
    const enter = nearest(ring, mouth, -1), exit = nearest(ring, mouth, 1);
    // Keep the junction nodes distinct from the ordinary stopping points.
    for (let i = marks.length - 1; i >= 0; i--)
      if (Math.min(Math.abs(enter - marks[i]), Math.abs(exit - marks[i])) < 1.8) marks.splice(i, 1);
    marks.push(enter, exit);
    marks.sort((a, b) => a - b);
    const point = (d) => ring.sample(d, new Vector3()).toArray().filter((_, i) => i !== 1);
    const p = point(enter), q = point(exit);
    const branch = track(curve([p, point(enter + 0.65), [bend, p[1] + 1.4], [bend, 0],
      [bend, q[1] - 1.4], point(exit - 0.65), q]));
    deck = { ...deck, bypass: { branch, enter, exit } };
  }
  const nodes = marks.map((mark) => ({ edges: [], stop: !deck.bypass ||
    (mark !== deck.bypass.enter && mark !== deck.bypass.exit) }));
  const edges = [];
  function add(from, to, start, length, path) {
    nodes[from].edges.push(edges.length);
    edges.push({ to, start, length, path });
  }
  for (let i = 0; i < marks.length; i++) {
    const to = (i + 1) % marks.length;
    add(i, to, marks[i], (marks[to] || ring.length) - marks[i], ring);
  }
  if (deck.bypass) {
    const { branch, enter, exit } = deck.bypass;
    add(marks.indexOf(enter), marks.indexOf(exit), 0, branch.length, branch);
  }
  return { y: deck.y, stairs: deck.stairs, count: deck.count, ring, nodes, edges };
}

export const passengerRoutes = decks.map(network);

// The aft crossover runs between the cabin wall and the balcony dancers.
export const galleryRoute = network({ y: 8.79, count: 6, points: loop([
  [-10.36, 0], [-10.36, 5.85], [-10.22, 7.17], [-9.69, 8.23], [-8.84, 8.79],
  [-7.75, 8.87], [-7.1, 8.87], [-5.2, 8.87], [0, 8.87], [6, 8.87], [12, 8.87], [18, 8.87],
  [22.2, 8.87], [24.1, 8.87], [24.9, 8.83], [26.65, 8.53], [28.21, 7.77], [29.66, 6.42],
  [30.74, 4.81], [31.43, 3.04], [31.77, 1.48], [31.87, 0],
]) });

const boardingRoute = decks.at(-1);
// The small detour is entirely on the boarding platform, aft of the
// nosing. Leave the opposite staircase and both through lanes untouched.
export const boardingLookout = network({ ...boardingRoute, landing: true, points: [
  [-39.89, 3.70], [-39.96, 4.12], [-39.95, 4.96],
  ...boardingRoute.points.slice(1, -1), [-39.69, 4.78], [-39.73, 4.04], [-39.79, 3.66],
] });
