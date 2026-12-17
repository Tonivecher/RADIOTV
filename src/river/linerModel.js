import * as T from 'three';
import { Batch } from './coach.js';

export const floor = 5;
const ivory = 0xf4eee1,
  navy = 0x102536,
  brass = 0xe2ae67,
  steel = 0xa9bbc0,
  glass = 0x193449,
  teak = 0xb98258,
  black = 0x101622,
  leather = 0xad563b,
  amber = 0xffbd73,
  ice = 0x6fdad8;
const metal = 1,
  lamp = 2,
  windows = 3,
  wood = 4,
  enamel = 5,
  led = 6,
  fabric = 7,
  video = 8,
  vinyl = 10,
  bottle = 11,
  mixer = 12;
const pi = Math.PI;
const bulb = new T.SphereGeometry(1, 8, 6);
const platter = new T.CylinderGeometry(1, 1, 1, 48);
const shoulder = new T.CylinderGeometry(0.42, 1, 1, 12);
const barrel = new T.CylinderGeometry(1, 1, 1, 12),
  globe = new T.SphereGeometry(1, 20, 12);

// Clockwise in plan, from the port quarter around the stem. The stern is
// almost square, while the foredeck runs to a fine, raked cutwater.
function perimeter(a, b, r, corner, bow) {
  const p = [];
  function arc(x, z, rx, rz, start, n) {
    for (let j = 0; j <= n; j++) {
      const u = start + (j * pi) / (2 * n);
      p.push([x + rx * Math.cos(u), z + rz * Math.sin(u)]);
    }
  }
  arc(a + corner, -r + corner, corner, corner, pi, 7);
  arc(b - bow, 0, bow, r, -pi / 2, 18);
  arc(b - bow, 0, bow, r, 0, 18);
  arc(a + corner, r - corner, corner, corner, pi / 2, 7);
  p.splice(27, 1);
  return p;
}

function section(b, lower, upper, y, h, c, k = 0, cap = false) {
  const start = b.kind.length,
    n = lower.length;
  const push = (x, y, z, nx, ny, nz) => {
    b.pos.push(x, y, z);
    b.norm.push(nx, ny, nz);
    b.rgb.push((c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    b.kind.push(k);
    b.uv.push(0, 0);
  };
  for (let i = 0; i < n; i++) {
    const prev = lower[(i + n - 1) % n],
      next = lower[(i + 1) % n],
      [x, z] = lower[i],
      [u, v] = upper[i];
    const r = Math.hypot(x - prev[0], z - prev[1]),
      s = Math.hypot(next[0] - x, next[1] - z);
    const nx = (z - prev[1]) / r + (next[1] - z) / s,
      nz = (prev[0] - x) / r + (x - next[0]) / s;
    const ny = -((u - x) * nx + (v - z) * nz) / h;
    const d = Math.hypot(nx, ny, nz);
    push(x, y, z, nx / d, ny / d, nz / d);
    push(u, y + h, v, nx / d, ny / d, nz / d);
    const j = start + 2 * i,
      l = start + 2 * ((i + 1) % n);
    b.index.push(j, j + 1, l, l, j + 1, l + 1);
  }
  if (cap) {
    const f = b.kind.length;
    for (const [x, z] of upper) push(x, y + h, z, 0, 1, 0);
    for (let i = 1; i < n - 1; i++) b.index.push(f, f + i + 1, f + i);
  }
}

function join(b, [x, y, z], [u, v, w], thick, c, k = metal) {
  const dx = u - x,
    dy = v - y,
    dz = w - z;
  const span = Math.hypot(dx, dz);
  b.box((x + u) / 2, (y + v) / 2, (z + w) / 2, Math.hypot(span, dy) + 0.01, thick, thick, c, k, [
    0,
    -Math.atan2(dz, dx),
    Math.atan2(dy, span),
  ]);
}

function promenade(b, path, y, height = 1.03) {
  for (let i = 0; i < path.length; i++) {
    const [x, z] = path[i],
      [u, w] = path[(i + 1) % path.length];
    const d = Math.hypot(x - u, z - w);
    const n = Math.ceil(d / 1.82);
    for (let j = 0; j < n; j++) {
      if (d < 0.68 && i % 3 !== 0 && j === 0) continue;
      b.box(
        x + ((u - x) * j) / n,
        y + height / 2,
        z + ((w - z) * j) / n,
        0.045,
        height,
        0.045,
        steel,
        metal
      );
    }
    for (const k of [0.33, 0.64, 1]) {
      const h = y + height * k;
      join(b, [x, h, z], [u, h, w], k === 1 ? 0.066 : 0.025, k === 1 ? brass : steel);
    }
  }
}

function hull(b) {
  const ribs = [
    [-1.4, -32.8, 37.5, 7.53, 3.8, 21, 0x293740],
    [0.17, -33.5, 39.6, 8.35, 3.5, 22, navy],
    [0.31, -33.57, 39.8, 8.39, 3.5, 22, 0xc5854a],
    [1.01, -33.9, 40.5, 8.72, 3.3, 22, navy],
    [4.1, -35.1, 43.2, 9.79, 2.95, 23, navy],
    [4.27, -35.21, 43.31, 9.88, 2.95, 23, brass],
    [4.67, -35.46, 43.7, 9.99, 2.93, 23, navy],
    [4.92, -35.5, 43.81, 10, 2.92, 23, ivory],
  ];
  let last;
  for (let i = 0; i < ribs.length; i++) {
    const [y, a, f, r, c, bow, col] = ribs[i],
      edge = perimeter(a, f, r, c, bow);
    if (last)
      section(
        b,
        last,
        edge,
        ribs[i - 1][0],
        y - ribs[i - 1][0],
        col,
        i === 4 ? enamel : i === 5 ? metal : 0
      );
    last = edge;
  }
  section(b, last, last, 4.92, 0.08, teak, wood, true);
  promenade(b, perimeter(-35.31, 43.45, 9.81, 2.85, 22.94), floor);
  // A split boarding stair frames the teak bathing platform.
  b.bevel(-35.65, 0.83, 0, 5.9, 0.47, 14.2, 0.22, ivory);
  b.bevel(-35.68, 1.103, 0, 5.81, 0.1, 14.08, 0.04, teak, wood);
  b.box(-38.607, 0.812, 0, 0.026, 0.067, 13.42, ice, lamp);
  b.bevel(-34.75, 2.98, 0, 1.23, 2.28, 8.45, 0.17, navy, enamel);
  b.box(-35.37, 2.04, 0, 0.036, 0.034, 8.39, brass, metal);
  for (const side of [-1, 1]) {
    const z = 5.53 * side;
    for (let j = 0; j < 20; j++) {
      const x = -39.08 + j * 0.222,
        y = 1.175 + j * 0.192;
      b.box(x, y - 0.11, z, 0.34, 0.235, 2.15, ivory);
      b.box(x - 0.04, y, z, 0.31, 0.053, 2.18, teak, wood);
      b.box(x - 0.188, y - 0.033, z, 0.02, 0.036, 1.89, amber, lamp);
      if (j % 4 === 0) b.box(x, y + 0.43, z + side * 1.05, 0.047, 0.89, 0.05, steel, metal);
    }
    join(b, [-39.19, 1.97, z + 1.05 * side], [-34.82, 5.77, z + 1.05 * side], 0.072, brass);
    // Windows follow the tumblehome, recessed behind a thin metal surround.
    for (let i = 0; i < 24; i++) {
      const x = -30.25 + 2.17 * i;
      const rot = [0.327 * side, 0, 0];
      b.bevel(x, 2.856, side * 9.39, 1.68, 1.01, 0.22, 0.105, navy, metal, rot);
      b.box(x, 2.85, side * 9.519, 1.51, 0.85, 0.073, glass, windows, rot);
    }
    for (let i = 0; i < 16; i++) {
      const x = -29 + 3.1 * i;
      b.wheel(x, 1.49, side * 8.915, 0.243, 0.24, brass, metal);
      b.wheel(x, 1.49, side * 9.065, 0.181, 0.072, glass, windows);
    }
    for (let j = 0; j < 5; j++) {
      const x = 21 + 3.05 * j,
        z = side * 9.47 * Math.sqrt(1 - ((x - 19.85) / 22.3) ** 2);
      b.wheel(x, 3.05, z, 0.39, 0.45, steel, metal);
      b.wheel(x, 3.05, z + side * 0.21, 0.308, 0.21, glass, windows);
    }
  }
  for (const x of [33.3, 37.55]) {
    b.add(barrel, x, 5.36, 0, 1.21, 0.69, 1.21, ivory);
    b.add(barrel, x, 5.799, 0, 0.92, 0.19, 0.92, navy, metal);
    for (const z of [-1.93, 1.93]) b.add(barrel, x, 5.28, z, 0.19, 0.56, 0.19, brass, metal);
  }
}

// Recess each row of suites under a projecting, rounded balcony. Windows
// run continuously around the corners instead of ending at a flat box.
function terraces(b) {
  const levels = [
    [-14, 31, 8.51, 5, 3.79, -15.58, 32.6, 9.47],
    [-9.3, 29, 7.91, 8.79, 3.34, -10.65, 30.43, 8.91],
    [-4.3, 26.8, 7.17, 12.13, 3.24, -6, 28, 8.29],
    [4.72, 24.8, 6.32, 15.37, 2.98, 3.11, 26.27, 7.14],
  ];
  for (const [a, f, r, y, h, back, bow, w] of levels) {
    const body = perimeter(a, f, r, 2.14, 7.04),
      rim = perimeter(back, bow, w, 2.62, 7.45);
    const over = perimeter(back + 0.27, bow - 0.27, w - 0.21, 2.62, 7.45);
    section(b, body, body, y, 0.51, ivory);
    section(b, body, body, y + 0.51, h - 1, glass, windows);
    section(b, body, body, y + h - 0.49, 0.21, navy);
    section(b, over, rim, y + h - 0.47, 0.17, navy);
    section(b, rim, rim, y + h - 0.3, 0.235, ivory);
    section(b, rim, rim, y + h - 0.065, 0.065, teak, wood, true);
    section(b, over, over, y + h - 0.53, 0.055, amber, lamp);
    promenade(b, over, y + h, y === 15.37 ? 0.76 : 1.04);
    for (const side of [-1, 1]) {
      for (let x = a + 2.32; x < f - 7.05; x += 2.05) {
        b.box(x, y + h * 0.455, r * side, 0.093, h - 0.4, 0.17, ivory);
        b.box(x, y + h - 0.565, (r + 0.19) * side, 1.45, 0.06, 0.12, amber, lamp);
        if (y < 15) b.box(x, y + 0.65, side * (w - 0.61), 0.051, 1.3, 0.83, glass, metal);
      }
      for (const i of [1, 3, 5, 7, 9, 11, 13, 15, 17]) {
        const u = (i * pi) / 36;
        b.box(
          f - 7.04 + 7.04 * Math.cos(u),
          y + h * 0.5,
          side * r * Math.sin(u),
          0.14,
          h - 0.5,
          0.14,
          ivory
        );
      }
      for (const x of [a + 1.32, f - 6.64]) {
        join(
          b,
          [x, y, side * (r + 0.18)],
          [x + 1.23, y + h - 0.26, side * (r + 0.37)],
          0.46,
          ivory,
          0
        );
      }
    }
    for (let z = -r + 2.2; z <= r - 2.2; z += 1.51)
      b.box(a - 0.02, y + h * 0.5, z, 0.12, h - 0.41, 0.11, ivory);
    // Teak soffit above the outer galleries.
    for (const side of [-1, 1])
      b.box(
        (a + f - 4.9) * 0.5,
        y + h - 0.435,
        side * (r + 0.25),
        f - a - 7,
        0.12,
        0.89,
        teak,
        wood
      );
  }
  // Skylounge, two raked exhausts and paired radomes around a signal mast.
  for (const side of [-1, 1]) {
    const z = side * 3.1;
    b.bevel(9, 20.11, z, 5.52, 4.05, 2.86, 0.51, ivory, 0, [0, 0, 0.24]);
    b.bevel(8.63, 21.86, z, 5.63, 1.05, 2.94, 0.39, navy, enamel, [0, 0, 0.24]);
    for (let i = 0; i < 5; i++)
      b.box(8.9, 19.27 + i * 0.32, z + side * 1.43, 3.45, 0.12, 0.068, navy, 0, [0, 0, 0.24]);
    b.add(barrel, 17, 18.86, z * 1.31, 0.82, 1.17, 0.82, navy);
    b.add(globe, 17, 20.15, z * 1.31, 1.31, 1.41, 1.31, ivory);
    b.add(globe, 25, 18.66, side * 2.15, 0.22, 0.19, 0.22, side < 0 ? 0xff441f : 0x5dffc5, lamp);
    for (let j = 0; j < 3; j++) {
      const x = 4 + j * 3.72;
      b.bevel(x, 6.15, side * 9.11, 3.29, 1.34, 1.49, 0.62, ivory);
      b.bevel(x, 6.28, side * 9.12, 3.36, 0.51, 1.57, 0.25, 0xe8692d);
      for (const dx of [-1, 1]) b.box(x + dx, 6.24, side * 9.1, 0.075, 1.32, 1.62, steel, metal);
    }
  }
  for (const [y, w] of [
    [21.1, 7.4],
    [23.6, 5.8],
    [25.56, 3.3],
  ]) {
    b.box(14, y, 0, 0.21, 0.19, w, ivory);
    for (const s of [-1, 1]) {
      b.add(barrel, 14, y + 0.57, s * w * 0.476, 0.043, 1.26, 0.043, steel, metal);
      join(b, [14, y - 1.6, 0], [14, y, s * w * 0.47], 0.09, ivory, 0);
    }
  }
  b.add(barrel, 14, 22.68, 0, 0.147, 8.84, 0.147, ivory);
  b.add(globe, 14, 27.15, 0, 0.135, 0.16, 0.135, amber, lamp);
}

function lounges(b) {
  for (const side of [-1, 1]) {
    const z = 8.29 * side;
    // Upholstered booths with a brass kickplate and individual cushions.
    for (const x of [-30, -25.15, -20.3]) {
      b.bevel(x, 5.23, z, 4.31, 0.45, 1.31, 0.14, navy);
      b.box(x, 5.13, z - side * 0.656, 4.07, 0.043, 0.053, amber, lamp);
      b.bevel(x, 5.72, z + side * 0.51, 4.26, 0.91, 0.38, 0.16, leather, fabric);
      for (const i of [-1, 0, 1]) {
        b.bevel(x + 1.36 * i, 5.52, z - side * 0.14, 1.33, 0.22, 1.06, 0.1, ivory, fabric);
        b.bevel(x + 1.36 * i, 5.86, z + side * 0.26, 1.33, 0.71, 0.29, 0.12, ivory, fabric, [
          side * 0.19,
          0,
          0,
        ]);
      }
      for (const i of [-1, 1]) {
        b.bevel(x + i * 1.98, 5.68, z, 0.27, 0.54, 1.38, 0.114, leather, fabric);
        b.bevel(
          x + i * 1.46,
          5.89,
          z - side * 0.19,
          0.55,
          0.57,
          0.235,
          0.105,
          i === side ? 0x387478 : leather,
          fabric,
          [0.26 * side, i * 0.41, i * 0.18]
        );
        const px = x + i * 1.05,
          pz = z - side * 1.48;
        b.add(barrel, px, 5.33, pz, 0.064, 0.66, 0.064, brass, metal);
        b.add(barrel, px, 5.685, pz, 0.44, 0.07, 0.44, ivory);
        b.add(barrel, px, 5.793, pz, 0.065, 0.16, 0.065, amber, lamp);
        for (const d of [-1, 1]) {
          b.add(barrel, px + 0.21 * d, 5.79, pz + 0.06, 0.04, 0.144, 0.04, steel, metal);
          b.add(barrel, px + 0.21 * d, 5.825, pz + 0.06, 0.043, 0.04, 0.043, 0xe68c47);
        }
      }
    }
    for (const x of [-32.64, -27.58, -22.72, -17.84]) {
      b.add(barrel, x, 5.39, z, 0.36, 0.78, 0.36, brass, metal);
      for (let j = 0; j < 13; j++) {
        const a = j * 2.4,
          h = 0.5 + 0.46 * Math.cos(j * 2.14);
        const dx = Math.cos(a),
          dz = Math.sin(a);
        join(b, [x, 5.74, z], [x + 0.34 * dx, 6.12 + h, z + 0.34 * dz], 0.066, 0x346245, 0);
        b.add(
          globe,
          x + 0.35 * dx,
          6.12 + h,
          z + 0.35 * dz,
          0.106,
          0.42,
          0.064,
          j % 2 ? 0x456349 : 0x22584d,
          0,
          [0.84 * dz, 0, -0.84 * dx]
        );
      }
    }
    const barZ = side * 5.88;
    b.bevel(-15.53, 5.56, barZ, 1.11, 1.12, 3.98, 0.13, navy, enamel);
    b.bevel(-15.55, 6.145, barZ, 1.27, 0.1, 4.15, 0.048, teak, wood);
    b.box(-16.12, 6.048, barZ, 0.035, 0.038, 3.85, amber, lamp);
    b.box(-14.4, 6.42, barZ, 0.11, 2.77, 3.72, navy);
    for (let j = 0; j < 3; j++) {
      const y = 5.84 + j * 0.61;
      b.box(-14.64, y, barZ, 0.55, 0.072, 3.78, brass, metal);
      b.box(-14.87, y - 0.041, barZ, 0.043, 0.047, 3.72, amber, lamp);
      for (let i = 0; i < 15; i++) {
        const z = barZ + (i - 7) * 0.239,
          h = 0.213 + 0.088 * Math.cos(i * 13.47 + j);
        const tint = [0x1e775b, 0xb6753f, 0x48a29d, 0x913a35][(j + i) % 4];
        const radius = 0.061 + 0.009 * Math.sin(1.38 * i + j);
        const base = y + 0.036;
        b.add(barrel, -14.64, base + h / 2, z, radius, h, radius, tint, bottle);
        b.add(shoulder, -14.64, base + h + 0.024, z, radius, 0.048, radius, tint, bottle);
        b.add(
          barrel,
          -14.64,
          base + h + 0.078,
          z,
          radius * 0.42,
          0.067,
          radius * 0.42,
          tint,
          bottle
        );
        b.add(
          barrel,
          -14.64,
          base + h + 0.121,
          z,
          0.031,
          0.027,
          0.031,
          i % 3 ? brass : black,
          metal
        );
        b.add(
          barrel,
          -14.64,
          base + h * 0.48,
          z,
          radius + 0.002,
          h * 0.41,
          radius + 0.002,
          i % 3 ? ivory : navy
        );
      }
    }
    // Foot rail, upholstered stools, and drinks waiting on the service mat.
    b.add(barrel, -16.22, 5.25, barZ, 0.027, 3.8, 0.027, brass, metal, [pi / 2, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const z = barZ + i - 1.5;
      for (const [y, r, h, c, k] of [
        [5.031, 0.235, 0.055, brass, metal],
        [5.38, 0.043, 0.76, brass, metal],
        [5.719, 0.292, 0.034, brass, metal],
        [5.79, 0.295, 0.12, leather, fabric],
      ])
        b.add(platter, -16.71, y, z, r, h, r, c, k);
    }
    b.bevel(-15.82, 6.204, barZ, 0.42, 0.018, 1.34, 0.009, black);
    for (let i = 0; i < 4; i++) {
      const z = barZ + side * (i - 1.5) * 0.303,
        x = -15.82 + 0.084 * Math.sin(i * 4.8);
      b.add(barrel, x, 6.224, z, 0.084, 0.022, 0.084, steel, metal);
      b.add(
        barrel,
        x,
        6.319,
        z,
        0.074,
        0.17,
        0.074,
        [0xe45741, 0xe89c43, 0x8bc253, 0xd54769][i],
        bottle
      );
      b.add(barrel, x, 6.407, z, 0.077, 0.009, 0.077, ivory, metal);
      for (let j = 0; j < 3; j++) {
        const a = i + 2.09 * j;
        b.box(
          x + 0.039 * Math.cos(a),
          6.412,
          z + 0.039 * Math.sin(a),
          0.04,
          0.024,
          0.036,
          0xe5f9fb,
          enamel,
          [0.12, a, 0.41]
        );
      }
      join(
        b,
        [x, 6.37, z],
        [x + 0.043 * Math.sin(i + 1), 6.524, z + 0.052 * Math.cos(i)],
        0.009,
        ivory,
        0
      );
      b.add(barrel, x, 6.419, z - 0.061, 0.044, 0.014, 0.044, i % 2 ? amber : 0xbada46, 0, [
        0,
        0,
        pi / 2,
      ]);
    }
  }
}

// Keep the sight line from the bar open between floor subs and suspended tops.
function speakers(b, side) {
  const z = side * 3.16;
  b.bevel(-16.59, 5.823, z, 1.21, 1.01, 1.09, 0.076, black);
  b.bevel(-15.75, 8.04, z, 0.83, 1.27, 0.85, 0.063, black);
  for (const dz of [-0.31, 0.31]) b.box(-15.75, 8.89, z + dz, 0.052, 0.44, 0.052, steel, metal);
  for (const [x, h, r] of [
    [-17.2, 5.83, 0.41],
    [-16.17, 7.84, 0.337],
    [-16.17, 8.411, 0.153],
  ]) {
    for (const [depth, ratio, col, k] of [
      [0, 1, steel, metal],
      [0.018, 0.935, 0x191d27, 0],
      [0.032, 0.81, black, 0],
      [0.04, 0.36, navy, enamel],
    ]) {
      b.add(platter, x - depth, h, z, r * ratio, 0.023, r * ratio, col, k, [0, 0, pi / 2]);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * pi) / 4;
      b.add(
        barrel,
        x - 0.013,
        h + r * 0.962 * Math.cos(a),
        z + r * 0.962 * Math.sin(a),
        0.009,
        0.008,
        0.009,
        black,
        0,
        [0, 0, pi / 2]
      );
    }
  }
}

function decks(b, side) {
  const x = -16.51,
    z = side * 1.25;
  b.bevel(x, 6.507, z, 0.834, 0.092, 0.929, 0.027, black);
  b.add(platter, x, 6.563, z, 0.338, 0.039, 0.338, steel, metal);
  b.add(platter, x, 6.59, z, 0.316, 0.017, 0.316, black, vinyl);
  b.add(barrel, x, 6.609, z, 0.009, 0.024, 0.009, steel, metal);
  // Tonearm, cartridge and transport controls on either side of the mixer.
  const pivot = z + side * 0.36;
  b.add(barrel, x - 0.26, 6.598, pivot, 0.053, 0.092, 0.053, steel, metal);
  join(b, [x - 0.26, 6.636, pivot], [x + 0.064, 6.636, z + side * 0.25], 0.019, steel);
  b.box(x + 0.088, 6.62, z + side * 0.242, 0.068, 0.04, 0.03, brass, metal);
  for (let i = 0; i < 3; i++) {
    b.add(
      barrel,
      x + 0.31,
      6.559,
      z + side * (0.357 - i * 0.081),
      0.033,
      0.017,
      0.033,
      i === 0 ? amber : ice,
      lamp
    );
  }
  for (let j = 0; j < 5; j++) {
    const channel = side * (0.076 + j * 0.136);
    b.box(x + 0.11, 6.515, channel, 0.373, 0.006, 0.014, 0x040608);
    const value = x + 0.105 + 0.127 * Math.sin(j + side);
    b.bevel(value, 6.534, channel, 0.046, 0.039, 0.079, 0.008, 0x434a5d, enamel);
    b.box(value, 6.555, channel, 0.006, 0.005, 0.073, ivory);
    for (let k = 0; k < 3; k++) {
      const at = x - 0.15 - 0.095 * k;
      b.add(barrel, at, 6.518, channel, 0.036, 0.012, 0.036, 0x696b77);
      b.add(barrel, at, 6.54, channel, 0.027, 0.049, 0.027, black, enamel);
      const angle = 0.94 * Math.sin(16 * channel + 2 * k);
      b.box(
        at + 0.012 * Math.cos(angle),
        6.566,
        channel - 0.012 * Math.sin(angle),
        0.024,
        0.004,
        0.006,
        k === 0 ? amber : ice,
        lamp,
        [0, angle, 0]
      );
    }
    b.box(x + 0.344, 6.52, channel, 0.044, 0.023, 0.064, (j + side) % 3 ? ice : amber, lamp);
  }
}

function soundStage(b) {
  b.bevel(-15.64, 5.159, 0, 3.33, 0.318, 7.37, 0.137, navy);
  b.bevel(-16.58, 5.824, 0, 0.941, 1.07, 5.12, 0.11, black);
  b.bevel(-16.58, 6.396, 0, 1.04, 0.132, 5.24, 0.065, teak, wood);
  b.box(-17.058, 5.881, 0, 0.038, 0.771, 4.836, black, led);
  b.bevel(-16.51, 6.483, 0, 0.834, 0.058, 1.45, 0.02, black, mixer);
  for (const side of [-1, 1]) {
    speakers(b, side);
    decks(b, side);
    b.box(-15.74, 7.08, side * 3.86, 0.19, 4.18, 0.19, brass, metal);
  }
  b.box(-14.34, 7.58, 0, 0.39, 3.36, 7.97, navy, metal);
  b.box(-14.555, 7.6, 0, 0.07, 3.11, 7.73, black, video);
  b.box(-15.74, 9.17, 0, 0.224, 0.205, 7.99, steel, metal);
  for (let i = -5; i <= 5; i++) {
    const z = 0.72 * i;
    b.bevel(-15.84, 8.94, z, 0.42, 0.37, 0.407, 0.085, black);
    b.add(barrel, -16.043, 8.889, z, 0.126, 0.05, 0.126, i % 2 ? amber : ice, lamp, [
      0,
      0,
      pi / 2 + 0.29,
    ]);
  }
  // A half-height bulwark outside the dance area keeps the view aft clear.
  for (const side of [-1, 1]) {
    for (let j = 0; j < 9; j++) {
      const x = -32.7 + j * 2.18;
      b.add(barrel, x, 5.48, side * 9.62, 0.077, 0.96, 0.077, steel, metal);
      b.add(barrel, x, 5.943, side * 9.62, 0.098, 0.12, 0.098, amber, lamp);
    }
  }
}

// A shallow plunge pool on the last terrace. The coping encloses a
// separate animated water surface just above the timber deck.
function aftTerrace(b) {
  const ring = new T.TorusGeometry(1, 0.042, 10, 64);
  const basin = new T.CylinderGeometry(1, 1, 1, 64);
  const x = -31.69;
  for (const [y, r, d, h, col, k] of [
    [5.09, 2.38, 4.52, 0.16, navy, enamel],
    [5.173, 2.37, 4.51, 0.045, ice, lamp],
    [5.28, 2.36, 4.5, 0.18, ivory, 0],
    [5.391, 2.22, 4.29, 0.061, ice, 9],
  ]) {
    b.add(basin, x, y, 0, r, h, d, col, k);
  }
  b.add(ring, x, 5.435, 0, 2.331, 4.417, 2.1, teak, wood, [pi / 2, 0, 0]);
  for (const side of [-1, 1]) {
    const z = side * 0.37;
    b.add(barrel, x - 2.51, 5.525, z, 0.043, 1.05, 0.043, steel, metal);
    b.add(barrel, x - 2.02, 5.731, z, 0.043, 0.6, 0.043, steel, metal);
    b.box(x - 2.265, 6.05, z, 0.543, 0.081, 0.081, steel, metal);
    for (const a of [-33.06, -24.12, -15.73])
      b.add(barrel, a, 7.088, side * 9.39, 0.06, 4.176, 0.06, brass, metal);
    // Catenary light strings along the side rails.
    for (const [a, end] of [
      [-33.06, -24.12],
      [-24.12, -15.73],
    ]) {
      let prev;
      for (let j = 0; j <= 13; j++) {
        const t = j / 13,
          x = a + t * (end - a),
          y = 9.14 - 3.57 * t * (1 - t),
          z = side * 9.39;
        if (j > 0) join(b, prev, [x, y, z], 0.027, navy, 0);
        prev = [x, y, z];
        b.add(bulb, x, y - 0.088, z, 0.066, 0.094, 0.066, amber, lamp);
        b.box(x, y - 0.025, z, 0.057, 0.091, 0.057, black);
      }
    }
    for (let j = 0; j < 3; j++) {
      const px = -3.9 + j * 2.85;
      b.bevel(px, 15.61, side * 3.93, 2.11, 0.25, 0.89, 0.11, teak, wood);
      b.bevel(px - 0.14, 15.787, side * 3.93, 1.69, 0.13, 0.86, 0.06, ivory, fabric);
      b.bevel(px + 0.77, 15.965, side * 3.93, 0.77, 0.13, 0.86, 0.06, ivory, fabric, [0, 0, 0.62]);
    }
  }
  ring.dispose();
  basin.dispose();
}

export function buildLiner() {
  const outer = new Batch(),
    detail = new Batch();
  hull(outer);
  terraces(outer);
  lounges(detail);
  soundStage(detail);
  aftTerrace(detail);
  return [outer.geometry(), detail.geometry()];
}
