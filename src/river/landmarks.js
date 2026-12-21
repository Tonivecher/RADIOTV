// Coordinates in one period of the moving waterfront. Leave space behind the
// smaller monuments as well as a clear view of their bases from the river.
const sites = [
  { x: -686, z: -215, radius: 32, build: spasskaya },
  { x: 8, z: -295, radius: 35, build: empireState },
  { x: 461, z: -388, radius: 34, build: burjKhalifa },
  { x: 124, z: 248, radius: 54, build: tajMahal },
  { x: -392, z: 205, radius: 28, garden: true, tilt: 0.098, build: pisa },
  { x: -710, z: 244, radius: 33, garden: true, build: eiffel },
];

export function skylineHeight(x, z, width, height, depth) {
  for (const site of sites) {
    if (site.z * z < 0) continue;
    const dx = Math.abs(x - site.x) % 1664;
    const gap = Math.min(dx, 1664 - dx) - site.radius - width / 2;
    const behind = Math.abs(z) - Math.abs(site.z);
    if (gap < 0 && Math.abs(behind) < depth / 2 + site.radius) return 0;
    // Keep side streets and recede in steps toward the back of each block.
    const limit = 6 + Math.max(0, gap) * 0.32 + Math.max(0, behind) * 0.095;
    height = Math.min(height, limit);
  }
  return height;
}

const tau = Math.PI * 2;
// Linear tint, twilight floodlight intensity and optional glass reflectance.
const stone = [0.96, 0.84, 0.67, 0.43];
const recess = [0.095, 0.077, 0.065, 0.07];
const gold = [1, 0.63, 0.18, 1.15];
const steel = [0.62, 0.73, 0.84, 0.32, -4];
const silver = [0.95, 0.93, 0.86, 0.83, -4];
const beacon = [1, 0.12, 0.035];

// Work in local metres. A positive sweep runs from +Z to +X, so the same
// winding works for towers, cornices and sloping roofs on either bank.
function radial(angle, r, y) {
  return [r * Math.sin(angle), y, r * Math.cos(angle)];
}

function masonry(face) {
  function drum(y, h, r, color, sides = 16, top = r, x = 0, z = 0, cap = false) {
    const point = (i, radius, dy) => {
      const a = (i * tau) / sides;
      return [x + radius * Math.sin(a), y + dy, z + radius * Math.cos(a)];
    };
    for (let i = 0; i < sides; i++) {
      face(color, point(i, r, 0), point(i + 1, r, 0), point(i + 1, top, h), point(i, top, h));
      if (cap) face(color, [x, y + h, z], point(i, top, h), point(i + 1, top, h));
    }
  }
  function box(y, h, w, d, color, x = 0, z = 0) {
    const l = x - w / 2,
      r = x + w / 2,
      back = z - d / 2,
      front = z + d / 2;
    const ring = [
      [l, front],
      [r, front],
      [r, back],
      [l, back],
    ];
    for (let i = 0; i < 4; i++) {
      const [a, b] = ring[i],
        [c, e] = ring[(i + 1) % 4];
      face(color, [a, y, b], [c, y, e], [c, y + h, e], [a, y + h, b]);
    }
    face(color, ...ring.map(([a, b]) => [a, y + h, b]));
  }
  // An inset drum is visible through the gaps between the columns. Each
  // opening has a curved intrados instead of a painted rectangle.
  function arcade(y, h, r, bays, color, depth = 0) {
    const half = Math.PI / bays;
    const w = r * Math.tan(half),
      span = w * 0.71;
    for (let i = 0; i < bays; i++) {
      const a = 2 * i * half;
      const p = (u, v, inset = 0) => [
        (r - inset) * Math.sin(a) + u * Math.cos(a), y + v,
        (r - inset) * Math.cos(a) - u * Math.sin(a),
      ];
      // Merge the halves of adjacent columns, leaving the spandrels above.
      const next = a + 2 * half;
      const column = (v) => [
        r * Math.sin(next) - span * Math.cos(next),
        y + v,
        r * Math.cos(next) + span * Math.sin(next),
      ];
      face(color, p(span, 0), column(0), column(h), p(span, h));
      const spring = h - span - 0.38;
      const reveal = [color[0] * 0.79, color[1] * 0.78, color[2] * 0.75, color[3] * 0.77];
      if (depth > 0) {
        face(reveal, p(-span, 0, depth), p(-span, 0), p(-span, spring), p(-span, spring, depth));
        face(reveal, p(span, 0), p(span, 0, depth), p(span, spring, depth), p(span, spring));
      }
      for (let j = 0; j < 5; j++) {
        const a0 = (Math.PI * j) / 5,
          a1 = (Math.PI * (j + 1)) / 5;
        const u = -span * Math.cos(a0),
          v = -span * Math.cos(a1);
        const low = spring + span * Math.sin(a0), high = spring + span * Math.sin(a1);
        face(color, p(u, low), p(v, high), p(v, h), p(u, h));
        if (depth > 0) face(reveal, p(v, high), p(u, low), p(u, low, depth), p(v, high, depth));
      }
    }
  }
  return { face, drum, box, arcade };
}

export function plantTree(face, x, y, z, h, r, variant) {
  const greens = [[.26, .38, .20], [.36, .44, .23], [.20, .33, .24], [.32, .36, .17]];
  const leaf = [...greens[variant % 4], 0, 0, 2];
  const bark = [.32, .25, .17, .03];
  const { drum } = masonry(face);
  const drift = variant % 2 ? 0.31 : -0.37;
  drum(y - .06, h * .59, h * .037, bark, 5, h * .024, x, z);
  for (const [dx, dz, lift, width, tall] of [
    [0, 0, .34, 1, .61],
    [drift, .28, .39, .69, .43],
  ]) {
    const tx = x + dx * r, tz = z + dz * r;
    const ring = (i, radius, elevation) => {
      const a = i * tau / 7 + variant * .38;
      const radiusScale = 1 + .14 * Math.sin(i * tau * 2 / 7 + variant * 1.4);
      return [tx + Math.sin(a) * r * width * radius * radiusScale + elevation * drift * r,
        y + h * (lift + elevation * tall), tz + Math.cos(a) * r * width * radius * radiusScale];
    };
    for (let i = 0; i < 7; i++) {
      face(leaf, ring(i, .34, 0), ring(i + 1, .34, 0), ring(i + 1, 1, .43), ring(i, 1, .43));
      face(leaf, ring(i, 1, .43), ring(i + 1, 1, .43), ring(i + 1, .67, .78), ring(i, .67, .78));
      face(leaf, ring(i, .67, .78), ring(i + 1, .67, .78), ring(0, 0, 1));
    }
  }
}

const limestonePaving = [.63, .55, .44, .13, 0, 5];
const gravel = [.53, .47, .37, .08, 0, 5];
const turf = [.28, .365, .205, .02];
function court({ face }, y, x, z, w, d, material) {
  face(material, [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2],
    [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]);
}
function contact(ground, x, z, w, d, material = limestonePaving) {
  court(ground, .091, x, z, w, d, [...material.slice(0, 5), 6]);
}

function garden(ground, radius, tilted) {
  const { box, face, lamp } = ground;
  const paving = tilted ? limestonePaving : gravel;
  const sideDepth = tilted ? radius * 1.53 : radius * 1.37;
  const edge = radius - 7;
  court(ground, .037, 0, 0, radius * 2, radius * 2, paving);
  court(ground, .044, 0, -radius - 2, tilted ? 10 : 14, 4, paving);
  if (tilted) contact(ground, .8, .25, 30, 30, paving);
  for (const sign of [-1, 1]) {
    const x = sign * edge;
    for (const row of [-1, 1]) {
      const z = row * (sideDepth / 4 + 2.1);
      const w = tilted ? 9.8 : 10.1;
      box(.025, .28, w, sideDepth / 2, [.52, .47, .38, .05], x, z);
      box(.29, .10, w - .43, sideDepth / 2 - .43, turf, x, z);
      for (let j = 0; j < 2; j++) {
        const variant = j + (sign > 0 ? 1 : 0) + (row > 0 ? 2 : 0);
        const tx = x + sign * (1.3 + .3 * j);
        const tz = z + (j ? 3 : -3.2);
        plantTree(face, tx, .39, tz, 4.5 + variant * .62, 1.78 + variant * .23, variant);
      }
      lamp(x - sign * (w * .5 + .55), .94, z + .6, 2.59, [1, .69, .36]);
    }
  }
  if (!tilted) {
    for (const x of [-14, 14]) for (const z of [-14, 14]) contact(ground, x - Math.sign(x), z, 9.4, 10.3, paving);
  }
}

function pisa({ drum, arcade }) {
  const marble = [1.12, 1.04, 0.87, 0.48, -6];
  const travertine = [0.76, 0.65, 0.49, 0.28];
  drum(-0.9, 2, 9.5, travertine, 24, 8.6);
  const passage = [0.57, 0.48, 0.365, 0.16];
  drum(1, 9, 6.24, passage, 24);
  arcade(1, 9, 8.05, 14, marble, .48);
  drum(10, 38.4, 6.3, passage, 24);
  for (let i = 0; i < 6; i++) {
    const y = 10 + i * 6.4;
    drum(y - 0.27, 0.27, 7.9, travertine, 24, 8.7);
    drum(y, 0.48, 8.7, travertine, 24);
    drum(y + 0.48, 0.62, 8.72, marble, 24, 8.18, 0, 0, true);
    arcade(y + 1.1, 5.3, 8.04, 24, marble, .49);
  }
  drum(48.4, 1.25, 8.7, marble, 24, 8.47);
  drum(49.65, 0.72, 8.45, travertine, 24, 5.9);
  drum(50.37, 5.08, 4.40, passage);
  arcade(50.37, 5.08, 5.72, 9, marble, .44);
  drum(55.45, 0.84, 6.23, marble, 18, 5.78);
  drum(56.29, 0.35, 5.78, travertine, 18, 0.1);
}

function spasskaya({ face, box, drum, arcade, lamp }) {
  const brick = [0.86, 0.235, 0.13, 0.31, -1],
    trim = [1.09, 0.96, 0.76, 0.62];
  const tile = [0.075, 0.41, 0.28, 0.31],
    ruby = [1, 0.045, 0.014, 1.35];
  box(0, 9, 63, 4.8, brick);
  for (let i = -10; i <= 10; i++) {
    if (Math.abs(i) > 3) box(9, 1.85, 1.94, 4.8, brick, i * 3);
  }
  box(0, 28, 20, 20, brick);
  box(0, 1.7, 21, 21, stone);
  box(18.25, 0.75, 20.48, 20.48, brick);
  box(19, 0.79, 20.6, 20.6, trim);
  box(27, 1.45, 21.3, 21.3, trim);
  box(28.45, 13, 14.2, 14.2, brick);
  box(29.05, 0.58, 14.6, 14.6, trim);
  box(40.53, 0.55, 14.8, 14.8, trim);
  box(41.45, 1.35, 15.8, 15.8, trim);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const p = (u, v, r) => [u * Math.cos(a) + r * Math.sin(a), v, r * Math.cos(a) - u * Math.sin(a)];
    const rect = (u, y, w, h, r, color) =>
      face(color, p(u, y, r), p(u + w, y, r), p(u + w, y + h, r), p(u, y + h, r));
    for (const [radius, depth, color] of [
      [4.33, 10.14, trim],
      [3.65, 10.22, recess],
    ]) {
      rect(-radius, 0, 2 * radius, 8.3, depth, color);
      const arch = (n) =>
        p(radius * Math.cos((n * Math.PI) / 10), 8.3 + radius * Math.sin((n * Math.PI) / 10), depth);
      for (let j = 0; j < 10; j++) face(color, p(0, 8.3, depth), arch(j), arch(j + 1));
    }
    for (const sign of [-1, 1]) {
      rect(sign * 8.7 - 0.46, 1.7, 0.92, 16.6, 10.09, stone);
      rect(sign * 6.4 - 0.36, 29.45, 0.72, 11.06, 7.19, trim);
      rect(sign * 6.6 - 0.68, 11.4, 1.36, 3.8, 10.14, recess);
    }
    rect(-2.24, 13.42, 4.48, 3.81, 10.1, trim);
    rect(-1.85, 13.8, 3.7, 3.05, 10.18, recess);
    for (let k = -3; k <= 3; k++) {
      rect(2.65 * k - 0.65, 21, 1.3, 4.8, 10.07, recess);
      rect(2.65 * k - 1, 25.8, 2, 0.5, 10.07, trim);
    }
    const dial = (angle, radius, d) => p(radius * Math.sin(angle), 35 + radius * Math.cos(angle), d);
    for (let j = 0; j < 24; j++) {
      const b = (j * tau) / 24,
        c = ((j + 1) * tau) / 24;
      face(gold, dial(c, 5.94, 7.15), dial(b, 5.94, 7.15), dial(b, 5.25, 7.15), dial(c, 5.25, 7.15));
      face(recess, dial(c, 5.25, 7.15), dial(b, 5.25, 7.15), p(0, 35, 7.15));
      if (j % 2 === 0)
        face(
          gold,
          dial(b + 0.052, 4.94, 7.23),
          dial(b - 0.052, 4.94, 7.23),
          dial(b - 0.052, 3.96, 7.23),
          dial(b + 0.052, 3.96, 7.23)
        );
    }
    for (const [b, length] of [
      [-1.08, 3.17],
      [0.94, 4.45],
    ]) {
      face(gold, dial(b + 1.57, 0.35, 7.3), dial(b, length, 7.3), dial(b - 1.57, 0.35, 7.3));
    }
    const [x, , z] = p(8.48, 0, 8.48);
    drum(28.45, 4.7, 1.49, trim, 8, 1.18, x, z);
    drum(33.15, 5.45, 1.54, tile, 8, 0.09, x, z);
    drum(42.8, 5.37, 1.28, trim, 6, 0.41, x * 0.78, z * 0.78);
    drum(48.17, 1.85, 0.47, gold, 6, 0.08, x * 0.78, z * 0.78);
  }
  drum(42.8, 6.9, 5.54, recess, 8);
  arcade(42.8, 6.9, 6.31, 8, trim);
  drum(49.7, 1.1, 7.34, trim, 8);
  drum(50.8, 17.7, 7.49, tile, 8, 0.58);
  for (let i = 0; i < 8; i++) {
    const a = (i * tau) / 8;
    face(gold, radial(a - 0.019, 7.56, 50.8), radial(a + 0.019, 7.56, 50.8), radial(a, 0.65, 68.5));
  }
  drum(68.5, 2.6, 0.73, gold, 8, 0.29);
  for (let i = 0; i < 5; i++) {
    const a = (i * tau) / 5;
    const tip = (angle, r) => [r * Math.sin(angle), 72.7 + r * Math.cos(angle), 0];
    face(ruby, tip(a + Math.PI / 5, 1.16), tip(a, 2.92), tip(a - Math.PI / 5, 1.16), [0, 72.7, 0.6]);
  }
  lamp(0, 72.7, 0, 5, beacon);
}

function empireState({ box, drum, lamp }) {
  const limestone = [0.79, 0.72, 0.61, 0.30, 0.36];
  const pier = [0.92, 0.84, 0.71, 0.31];
  box(0.03, .86, 42, 29, [.59, .53, .43, .14]);
  box(.89, 3.64, 10.7, 1.12, [.31, .285, .23, .26, .34], 0, 14.15);
  box(4.53, .43, 11.84, 1.7, silver, 0, 14.15);
  // Broad terraced base, long ribbed shaft, illuminated crown and mooring mast.
  for (const [y, h, w, d] of [
    [0, 9, 41, 28],
    [9, 11, 34, 24],
    [20, 6, 28, 21],
    [26, 34, 21, 17],
    [60, 9, 18, 14],
    [69, 7, 15, 12],
    [76, 5, 11, 9],
  ]) {
    box(y, h, w, d, limestone);
    box(y + h - 0.67, 0.68, w + 0.42, d + 0.42, y >= 69 ? silver : pier);
    for (const side of [-1, 1]) {
      for (let i = -3; i <= 3; i++) {
        box(y, h - 0.66, 0.62, 0.49, pier, (i * (w - 1)) / 6, (side * d) / 2);
      }
      for (let i = -2; i <= 2; i++) {
        box(y, h - 0.66, 0.49, 0.62, pier, (side * w) / 2, (i * (d - 1)) / 4);
      }
    }
  }
  box(81, 2.4, 8.19, 7.1, silver);
  drum(83.4, 4.5, 3.34, steel, 8, 1.77);
  drum(87.9, 4.04, 1.84, silver, 8);
  drum(91.94, 1.13, 2.22, steel, 8, 1.04);
  drum(93.07, 10.1, 0.81, steel, 6, 0.31);
  lamp(0, 103.17, 0, 4.7, beacon);
}

function burjKhalifa({ drum, lamp }) {
  const glass = [0.48, 0.72, 0.94, 0.14, 0.98];
  const podium = [.61, .64, .62, .18];
  drum(0.025, .48, 18.8, podium, 20, 19.3, 0, 0, true);
  drum(.50, 1.34, 16.8, glass, 20, 16.7, 0, 0, true);
  // Three rounded wings step back in a spiral around a single silver core.
  drum(0, 103, 6.82, glass, 12, 2.18);
  for (let i = 0; i < 3; i++) {
    const a = (i * tau) / 3 + 0.41;
    for (let j = 0; j < 5; j++) {
      const [x, , z] = radial(a, 13.5 - j * 2.72, 0);
      const h = 18 + j * 15 + i * 5,
        r = 5.24 - j * 0.58;
      drum(0, h, r, glass, 10, r, x, z);
      drum(h, 0.91, r + 0.07, silver, 10, r, x, z);
      drum(h + 0.91, 0.6, r, steel, 10, 0.12, x, z);
    }
  }
  drum(103, 5, 2.32, steel, 10, 1.73);
  drum(108, 6, 1.51, glass, 8, 1.25);
  drum(114, 6, 1.03, silver, 8, 0.68);
  drum(120, 11, 0.58, steel, 6, 0.17);
  lamp(0, 131, 0, 4.3, beacon);
}

function eiffel({ face, box, drum, lamp }) {
  const iron = [0.36, 0.27, 0.19, 0.80, -4],
    edge = [0.59, 0.43, 0.28, 0.92, -4];
  // Four elevations share the same curved leg profile. The openings between
  // the legs and the diagonal braces show the skyline and sky behind them.
  for (const x of [-14, 14]) {
    for (const z of [-14, 14]) {
      box(.018, .41, 7.3, 7.3, [.59, .53, .43, .12], x, z);
      box(0.41, 1.73, 6.83, 6.83, stone, x, z);
      box(2.14, 0.37, 6.96, 6.96, iron, x, z);
    }
  }
  const profile = [
    [0, 16.5, 4.35],
    [7, 13.45, 3.91],
    [15, 10.2, 3.03],
    [22, 7.64, 2.39],
    [30, 5.57, 2.15],
    [40, 3.78, 1.84],
    [54, 2.28, 1.48],
    [72, 1.33, 1.13],
  ];
  // Back faces are visible through the open ironwork.
  const brace = (color, ...corners) => {
    face(color, ...corners);
    face(color, ...corners.reverse());
  };
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const p = (x, y, z) => [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)];
    for (let j = 1; j < profile.length; j++) {
      const [y, lo, w] = profile[j - 1],
        [top, hi, d] = profile[j];
      for (const sign of [-1, 1]) {
        const l = sign * (lo - w / 2),
          r = sign * (hi - d / 2);
        const b = (k) => p(l + w * k, y, lo),
          t = (k) => p(r + d * k, top, hi);
        brace(iron, b(-0.5), b(-0.28), t(-0.28), t(-0.5));
        brace(iron, b(0.28), b(0.5), t(0.5), t(0.28));
        brace(iron, b(-0.42), b(0.42), p(l + w * 0.42, y + 0.28, lo), p(l - w * 0.42, y + 0.28, lo));
        brace(edge, b(-0.3), b(-0.15), t(0.3), t(0.15));
        brace(edge, b(0.15), b(0.3), t(-0.15), t(-0.3));
      }
      if (j >= 3) {
        brace(
          iron,
          p(-lo + w, y, lo),
          p(-lo + w + 0.43, y, lo),
          p(hi - d, top, hi),
          p(hi - d - 0.43, top, hi)
        );
        brace(
          iron,
          p(lo - w - 0.43, y, lo),
          p(lo - w, y, lo),
          p(-hi + d + 0.43, top, hi),
          p(-hi + d, top, hi)
        );
      }
    }
    const arch = (j, dy) => {
      const a = (j * Math.PI) / 16;
      const y = 3.7 + 9.18 * Math.sin(a) + dy;
      return p(-11.1 * Math.cos(a), y, 16.5 - y * 0.43);
    };
    for (let j = 0; j < 16; j++) {
      brace(iron, arch(j, 0), arch(j + 1, 0), arch(j + 1, 1.08), arch(j, 1.08));
    }
  }
  for (const [y, size] of [
    [14, 21.72],
    [29, 12.63],
    [71.8, 4.2],
  ]) {
    box(y, 1.53, size, size, iron);
    box(y + 1.53, 0.39, size, size, edge);
  }
  drum(73.72, 2.1, 1.94, iron, 8, 0.69);
  drum(75.82, 7.18, 0.5, edge, 6, 0.14);
  lamp(0, 83, 0, 4.1, beacon);
}

function tajMahal({ face, box, drum }) {
  const marble = [0.98, 0.9, 0.78, 0.38],
    inlay = [0.42, 0.34, 0.29, 0.25];
  box(0, 3.2, 102, 93, inlay);
  box(3.2, 1.15, 103, 94, marble);
  box(4.35, 18, 53, 53, marble);
  box(12.81, 0.44, 53.42, 53.42, inlay);
  box(21.86, 0.49, 53.55, 53.55, inlay);
  box(22.35, 0.75, 54, 54, stone);
  box(23.1, 0.66, 54.41, 54.41, marble);
  // Bulbous central dome with a narrow neck and a gilded lotus finial.
  const profile = [
    [23.1, 10.1],
    [29, 10.1],
    [32, 11.6],
    [36, 12.1],
    [40, 11.2],
    [44, 8.52],
    [47, 5.2],
    [49.4, 1.5],
    [50, 0.73],
  ];
  for (let i = 1; i < profile.length; i++) {
    const [y, r] = profile[i - 1],
      [top, radius] = profile[i];
    drum(y, top - y, r, marble, 18, radius);
  }
  drum(28, 1, 10.37, inlay, 18);
  drum(50, 4.52, 0.73, gold, 8, 0.1);
  function cupola(x, y, z, r) {
    drum(y, r, r * 0.69, inlay, 8, r * 0.69, x, z);
    drum(y + r, r * 0.55, r, marble, 8, r * 0.84, x, z);
    drum(y + r * 1.55, r * 0.7, r * 0.84, marble, 8, 0.12, x, z);
  }
  for (const sign of [-1, 1]) {
    for (const side of [-1, 1]) {
      const x = 44 * sign,
        z = 40 * side;
      drum(4.35, 30, 2.12, marble, 8, 1.17, x, z);
      for (let i = 1; i <= 3; i++) {
        drum(3.6 + i * 10, 0.77, 2.39 - i * 0.18, inlay, 8, 2.45 - i * 0.18, x, z);
      }
      cupola(x, 34.37, z, 1.79);
      cupola(17 * sign, 23.1, 17 * side, 4.45);
    }
    box(4.35, 23, 19, 3.4, stone, 0, 26.65 * sign);
    box(4.35, 23, 3.4, 19, stone, 26.65 * sign);
    for (const x of [-25.8, -9.45, 9.45, 25.8]) {
      const h = Math.abs(x) < 10 ? 25 : 21;
      drum(4.35, h, 0.64, marble, 6, 0.59, x, 26.66 * sign);
      drum(4.35 + h, 1.73, 0.68, gold, 6, 0.12, x, 26.66 * sign);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const arch = (x, y, w, h, z, tint) => {
      const at = (u, v) => [
        Math.cos(a) * (x + u * w) + Math.sin(a) * z,
        y + v * h,
        Math.cos(a) * z - Math.sin(a) * (x + u * w),
      ];
      face(tint, at(-1, 0), at(1, 0), at(1, 0.69), at(-1, 0.69));
      face(tint, at(-1, 0.69), at(1, 0.69), at(0.75, 0.86), at(-0.75, 0.86));
      face(tint, at(-0.75, 0.86), at(0.75, 0.86), at(0, 1));
    };
    arch(0, 4.35, 7.35, 20.6, 28.41, inlay);
    arch(0, 4.35, 6.63, 19.56, 28.48, [0.62, 0.54, 0.41, 0.29]);
    arch(0, 4.35, 3.68, 11.62, 28.54, recess);
    for (const x of [-22, -14, 14, 22]) {
      for (const y of [4.35, 13.4]) {
        arch(x, y, 2.61, 7.56, 26.58, inlay);
        arch(x, y, 1.63, 5.79, 26.65, recess);
      }
    }
  }
}

export function buildLandmarks({ base, face, lamp, anchor }) {
  for (const site of sites) {
    function local(tilt = 0) {
      const cos = Math.cos(tilt),
        sin = Math.sin(tilt);
      const world = ([x, y, z]) => [site.x + cos * x - sin * y, base + sin * x + cos * y, site.z + z];
      return {
        ...masonry((material, ...points) => face(material, ...points.map(world))),
        lamp: (x, y, z, size, color) => lamp(...world([x, y, z]), size, color),
      };
    }
    const ground = local();
    if (site.garden) {
      garden(ground, site.radius - 3, !!site.tilt);
    } else {
      const { radius } = site;
      court(ground, .037, 0, 0, radius * 2, radius * 1.87, limestonePaving);
      const [w, d] = site.build === tajMahal ? [107, 99] :
        site.build === spasskaya ? [64, 27] : site.build === empireState ? [47, 34] : [46, 46];
      contact(ground, 0, 0, w, d);
    }
    if (site.tilt) {
      ground.drum(.025, .29, 12.5, [.62, .54, .42, .24], 24, 12.3, 0, 0, true);
      ground.drum(.315, .34, 11.85, stone, 24, 11.5, 0, 0, true);
      ground.drum(.655, .35, 10.9, stone, 24, 10.62, 0, 0, true);
    }
    site.build(site.tilt ? local(site.tilt) : ground);
    anchor(site.x);
  }
}
