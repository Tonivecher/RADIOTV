import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Batch } from './coach.js';
import { stair } from './passengerRoutes.js';
import { parkRim } from './skateTerrain.js';
import { linerAtWater, linerBelowWater, linerPerimeter as perimeter } from './shipWater.js';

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
  mixer = 12,
  wetPaint = 13,
  hullGlass = 14,
  portGlass = 15,
  portMetal = 16,
  portSeal = 17;
const pi = Math.PI;
const bulb = new T.SphereGeometry(1, 8, 6);
const platter = new T.CylinderGeometry(1, 1, 1, 48);
const shoulder = new T.CylinderGeometry(0.42, 1, 1, 12);
const barrel = new T.CylinderGeometry(1, 1, 1, 12),
  globe = new T.SphereGeometry(1, 20, 12);
const portCircle = Array.from({ length: 64 }, (_, i) => {
  const angle = (2 * pi * i) / 64;
  return [Math.cos(angle), Math.sin(angle)];
});
const windowCorners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// Radial inset and depth of the rolled metal lip and its dark reveal and seal.
const portMetalProfile = [[0, 0], [0.012, 0.005], [0.042, 0.034], [0.051, 0.085]];
const portSealProfile = [[0.051, 0.085], [0.051, 0.12], [0.062, 0.136]];

function shipVertex(b, point, normal, color, kind, uv) {
  b.pos.push(...point);
  b.norm.push(...normal);
  b.rgb.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255);
  b.kind.push(kind);
  b.uv.push(...uv);
}

// Each pane carries its own UVs so the cabin behind it can shift with the view.
export function shipQuad(
  b,
  points,
  color,
  kind,
  uvs = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
) {
  const start = b.kind.length;
  const [a, u, v] = points;
  const e = u.map((value, i) => value - a[i]);
  const f = v.map((value, i) => value - a[i]);
  const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
  const length = Math.hypot(...n);
  const normal = n.map((value) => value / length);
  for (let i = 0; i < 4; i++) shipVertex(b, points[i], normal, color, kind, uvs[i]);
  b.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
}

export const deckGlazing = `
  vec3 deckGlass(vec2 pane,vec3 p,vec3 n,vec3 v,vec3 tint,float roomLight,float bridge){
    vec3 r=reflect(-v,n);
    float facing=clamp(dot(n,v),0.,1.);
    float edge=pow(1.-facing,3.);
    vec3 tangent=normalize(cross(vec3(0.,1.,0.),n));
    vec3 up=cross(n,tangent);
    vec2 shift=vec2(dot(tangent,v),dot(up,v))*.19/max(.28,facing);
    vec2 room=pane-shift;
    float inside=step(0.,room.x)*step(room.x,1.)*step(0.,room.y)*step(room.y,1.);
    float awning=smoothstep(.83,.99,room.y);
    float curtain=smoothstep(.66,.83,room.x)*step(.19,roomLight)*(1.-bridge);
    float gathering=.7+.3*cos(room.x*37.);
    float seats=(1.-smoothstep(.21,.30,room.y))*
      (smoothstep(.12,.19,room.x)*(1.-smoothstep(.38,.47,room.x))
       +smoothstep(.57,.64,room.x)*(1.-smoothstep(.82,.9,room.x)));
    float table=(1.-smoothstep(.036,.059,abs(room.y-.19)))*
      (1.-smoothstep(.105,.142,abs(room.x-.51)));
    float fixture=exp(-abs(room.y-.82)*31.)*smoothstep(.17,.28,room.x)*(1.-smoothstep(.72,.83,room.x));
    vec3 amber=vec3(1.,.68,.37);
    vec3 lit=mix(amber,vec3(.39,.66,.76),bridge);
    vec3 cabin=mix(tint*.55,lit*(.16+.42*roomLight),roomLight*(.42+.58*lamps));
    cabin*=.56+.44*smoothstep(.15,.43,room.y);
    cabin=mix(cabin,cabin*.54+lit*.046,curtain*gathering);
    cabin*=(1.-.62*seats)*(1.-.51*awning);
    cabin+=lit*table*.17*roomLight*(1.-bridge);
    cabin+=lit*fixture*roomLight*(.14+.72*lamps);
    cabin=mix(tint*.24,cabin,inside);
    vec3 sky=mix(haze,zenith,smoothstep(-.02,.52,r.y));
    float river=smoothstep(-.64,-.064,r.y);
    // Match the harbour's 3200-metre origin period.
    float wave=.5+.5*sin(p.z*1.14+p.x*(6.28318530718*92./3200.)+r.y*29.+time*.85);
    vec3 water=mix(vec3(.026,.061,.099)*(1.-.4*night),haze*.42,river*(.83+.17*wave));
    vec3 reflection=mix(water,sky,smoothstep(-.086,.072,r.y));
    reflection+=warm*.62*pow(max(0.,dot(r,sun)),50.);
    float gasket=smoothstep(.005,.028,min(min(pane.x,1.-pane.x),min(pane.y,1.-pane.y)));
    return (tint*.19+cabin*(.94-.59*edge)+reflection*(.31+.64*edge))*(.48+.52*gasket);
  }`;

function section(b, lower, upper, y, h, c, k = 0, cap = false, cutEdges = [], hole = []) {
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
    if (!cutEdges.includes(i)) b.index.push(j, j + 1, l, l, j + 1, l + 1);
  }
  if (cap) {
    const f = b.kind.length;
    for (const [x, z] of upper) push(x, y + h, z, 0, 1, 0);
    if (hole.length) {
      for (const [x, z] of hole) push(x, y + h, z, 0, 1, 0);
      const flatten = (loop) => loop.map(([x, z]) => new T.Vector2(x, z));
      const faces = T.ShapeUtils.triangulateShape(flatten(upper), [flatten(hole)]);
      for (const [a, u, v] of faces) b.index.push(f + a, f + v, f + u);
    } else {
      for (let i = 1; i < n - 1; i++) b.index.push(f, f + i + 1, f + i);
    }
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

function promenade(b, path, y, height = 1.03, closed = true) {
  for (let i = 0; i < path.length - Number(!closed); i++) {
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

// Cut the apertures into the side skin. The inner rim and glass are below
// the plane of the hull and share the same flare as the surrounding plate.
function hullWindows(b, lower, upper, cutEdges, panes) {
  const flare = 1.07 / 3.09;
  for (const start of cutEdges) {
    const end = (start + 1) % lower.length;
    const side = Math.sign(lower[start][1]);
    const [aft, fore] = side < 0 ? [start, end] : [end, start];
    const frac = (y) => (y - 1.01) / 3.09;
    const edge = (i, y) => T.MathUtils.lerp(lower[i][0], upper[i][0], frac(y));
    const point = ([x, y], inset = 0) => [
      x,
      y,
      side * (T.MathUtils.lerp(8.72, 9.79, frac(y)) - inset),
    ];
    const quad = (corners, c, k, depth = [0, 0, 0, 0]) => {
      const points = corners.map((corner, i) => point(corner, depth[i]));
      const outward = side > 0 ? points : [points[1], points[0], points[3], points[2]];
      shipQuad(b, outward, c, k);
    };
    const triangle = (a, u, v) => b.index.push(a, side > 0 ? u : v, side > 0 ? v : u);
    const skinNormal = [0, -flare, side].map((value) => value / Math.hypot(1, flare));
    const clampToSide = (x, y) => T.MathUtils.clamp(x, edge(aft, y) + 0.018, edge(fore, y) - 0.018);
    const gap = (l, r, bottom, top) => {
      const left = (y) => (l === null ? edge(aft, y) : clampToSide(l, y));
      const right = (y) => (r === null ? edge(fore, y) : clampToSide(r, y));
      quad(
        [
          [left(bottom), bottom],
          [right(bottom), bottom],
          [right(top), top],
          [left(top), top],
        ],
        navy,
        wetPaint
      );
    };
    const rim = (outer, inner, start, end, c, k) => {
      for (let i = 0; i < outer.length; i++) {
        const j = (i + 1) % outer.length;
        quad([outer[i], outer[j], inner[j], inner[i]], c, k, [start, start, end, end]);
      }
    };
    const roundPort = (x, y, rx, ry, cell, tint) => {
      const count = portCircle.length;
      const ring = (reduce, depth, color, kind, dr = 1, dz = 0, profileV = 0) => {
        const start = b.kind.length;
        for (const [u, v] of portCircle) {
          const a = rx - reduce, h = ry - reduce;
          // Cross the angular and profile tangents, including the flare of the plate.
          const n = [-h * u * dz, -a * v * dz, side * dr * (h * u * u + a * v * v)];
          n[1] -= side * flare * n[2];
          const length = Math.hypot(...n);
          const uv = kind === portGlass ? [0.5 + side * u * 0.5, 0.5 + v * 0.5] : [0, profileV];
          shipVertex(b, point([x + a * u, y + h * v], depth), n.map((axis) => axis / length), color, kind, uv);
        }
        return start;
      };
      const portEdge = ring(0, 0, navy, wetPaint);
      for (const corner of cell) shipVertex(b, point(corner), skinNormal, navy, wetPaint, [0, 0]);
      const contour = cell.map(([u, v]) => new T.Vector2(u, v));
      const aperture = portCircle.map(([u, v]) => new T.Vector2(x + rx * u, y + ry * v));
      const skinIndex = (i) => portEdge + (i < cell.length ? count + i : i - cell.length);
      for (const face of T.ShapeUtils.triangulateShape(contour, [aperture])) triangle(...face.map(skinIndex));
      for (const [profile, color, kind] of [[portMetalProfile, 0x7d7770, portMetal], [portSealProfile, black, portSeal]]) {
        let previous;
        for (let i = 0; i < profile.length; i++) {
          const [reduce, depth] = profile[i];
          const before = profile[Math.max(i - 1, 0)];
          const after = profile[Math.min(i + 1, profile.length - 1)];
          const current = ring(reduce, depth, color, kind, after[0] - before[0], after[1] - before[1], i / (profile.length - 1));
          if (previous !== undefined) {
            for (let k = 0; k < count; k++) {
              const j = (k + 1) % count;
              triangle(previous + k, previous + j, current + j);
              triangle(previous + k, current + j, current + k);
            }
          }
          previous = current;
        }
      }
      const [reduce, depth] = portSealProfile.at(-1);
      const pane = ring(reduce, depth, tint, portGlass);
      const centre = b.kind.length;
      shipVertex(b, point([x, y], depth), skinNormal, tint, portGlass, [0.5, 0.5]);
      for (let k = 0; k < count; k++) triangle(centre, pane + k, pane + ((k + 1) % count));
      return pane;
    };
    const deckRow = (bottom, top, start, step, count, radii, circular) => {
      let left = null;
      for (let i = 0; i < count; i++) {
        const x = start + step * i,
          y = (bottom + top) / 2;
        const [rx, ry] = radii;
        const halfCell = step * 0.5 - 0.018;
        gap(left, x - halfCell, bottom, top);
        const outer = windowCorners.map(([u, v]) => {
          const height = v > 0 ? top : bottom;
          return [clampToSide(x + halfCell * u, height), height];
        });
        const tint = i % 7 === 0 ? 0x102738 : i % 4 === 1 ? 0x526275 : 0x394c5d;
        let startVertex;
        if (circular) {
          startVertex = roundPort(x, y, rx, ry, outer, tint);
        } else {
          const bezel = windowCorners.map(([u, v]) => [x + rx * u, y + ry * v]);
          const glassEdge = windowCorners.map(([u, v]) => [x + (rx - 0.062) * u, y + (ry - 0.062) * v]);
          rim(outer, bezel, 0, 0, navy, wetPaint);
          rim(bezel, glassEdge, 0, 0.085, 0x5c6e78, metal);
          rim(glassEdge, glassEdge, 0.085, 0.21, black, 0);
          startVertex = b.kind.length;
          quad(glassEdge, tint, hullGlass, [0.21, 0.21, 0.21, 0.21]);
        }
        panes.push([startVertex, b.kind.length, panes.length + 1]);
        left = x + halfCell;
      }
      gap(left, null, bottom, top);
    };
    gap(null, null, 1.01, 1.12);
    deckRow(1.12, 1.91, -29, 3.06, 16, [0.281, 0.27], true);
    gap(null, null, 1.91, 2.22);
    deckRow(2.22, 3.48, -30.25, 2.105, 24, [0.797, 0.411], false);
    gap(null, null, 3.48, 4.1);
  }
}

function boardingPlatform(b) {
  // The cantilever is tied into the transom below the teak decking.
  b.bevel(-36.664, 0.78, 0, 7.792, 0.53, 14.2, 0.24, navy, wetPaint);
  b.bevel(-36.707, 1.086, 0, 7.707, 0.11, 14.08, 0.04, teak, wood);
  b.box(-40.5175, 0.92, 0, 0.12, 0.1, 13.23, steel, metal);
  b.box(-40.553, 0.807, 0, 0.027, 0.052, 12.98, ice, lamp);
  promenade(b, [[-39.27, -6.94], [-40.39, -6.73], [-40.39, 6.73], [-39.27, 6.94]],
    stair.landingY, 0.95, false);
  b.bevel(-34.75, 2.98, 0, 1.23, 2.28, 8.45, 0.17, navy, enamel);
  b.box(-35.37, 2.04, 0, 0.036, 0.034, 8.39, brass, metal);
  for (const z of [-5.65, -2.35, 2.35, 5.65]) {
    join(b, [-33.41, -0.43, z], [-38.57, 0.575, z], 0.36, navy, wetPaint);
  }
  for (const side of [-1, 1]) {
    const z = stair.sideZ * side;
    const lastX = stair.firstX + (stair.count - 1) * stair.run;
    const bridgeWidth = stair.bridgeEnd - stair.bridgeStart;
    b.box(stair.bridgeStart + bridgeWidth / 2, 4.938, z, bridgeWidth, 0.124, 2.19, teak, wood);
    for (const offset of [-0.98, 0.98]) {
      join(b, [stair.firstX - 0.10, 1.08, z + offset], [lastX + 0.02, 4.83, z + offset], 0.235, navy, enamel);
    }
    for (let j = 0; j < stair.count; j++) {
      const x = stair.firstX + j * stair.run,
        y = stair.firstY + j * stair.rise;
      b.box(x, y - 0.11, z, 0.27, 0.21, 2.15, ivory);
      b.box(x - 0.025, y, z, 0.26, 0.052, 2.18, teak, wood);
      b.box(x - 0.151, y - 0.034, z, 0.021, 0.034, 1.89, amber, lamp);
      if (j % 4 === 0 || j === stair.count - 1)
        for (const rail of [-1.05, 1.05])
          b.box(x, y + 0.42, z + rail, 0.047, 0.89, 0.05, steel, metal);
    }
    for (const rail of [-1.05, 1.05]) {
      join(b, [stair.firstX, 2.04, z + rail], [lastX, 5.688, z + rail], 0.072, brass);
      join(b, [lastX, 5.688, z + rail], [-35.31, 6.03, z + rail], 0.072, brass);
    }
  }
}

function hull(b, panes) {
  const ribs = [
    [...linerBelowWater, 0x293740],
    [...linerAtWater, navy],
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
    if (last) {
      // Only the two long straight edges receive a perforated side panel.
      const cutEdges =
        i === 4
          ? last.flatMap(([x, z], j) => {
              const [u, w] = last[(j + 1) % last.length];
              return Math.abs(x - u) > 10 && Math.abs(z - w) < 1e-8 ? [j] : [];
            })
          : [];
      section(
        b,
        last,
        edge,
        ribs[i - 1][0],
        y - ribs[i - 1][0],
        col,
        i === 5 ? metal : i < 5 ? wetPaint : 0,
        false,
        cutEdges
      );
      if (cutEdges.length) hullWindows(b, last, edge, cutEdges, panes);
    }
    last = edge;
  }
  section(b, last, last, 4.92, 0.08, teak, wood, true, [], parkRim);
  const rail = perimeter(-35.31, 43.45, 9.81, 2.85, 22.94);
  promenade(b, rail, floor, 1.03, false);
  // Keep the transom rail between and outside the two gangways.
  const [stern, port] = rail[0];
  for (const [a, end] of [[-port, 6.62], [4.44, -4.44], [-6.62, port]])
    promenade(b, [[stern, a], [stern, end]], floor, 1.03, false);
  boardingPlatform(b);
  for (const side of [-1, 1]) {
    for (let j = 0; j < 5; j++) {
      const x = 21 + 3.05 * j,
        rake = (3.05 - 1.01) / 3.09;
      const bow = T.MathUtils.lerp(22, 23, rake);
      const stem = T.MathUtils.lerp(40.5, 43.2, rake);
      const beam = T.MathUtils.lerp(8.72, 9.79, rake);
      const u = (x - (stem - bow)) / bow;
      const radial = Math.sqrt(1 - u * u);
      const z = side * beam * radial;
      const yaw = -side * Math.atan((beam * u) / (bow * radial));
      const rot = [pi / 2, 0, yaw];
      b.add(barrel, x, 3.05, z - side * 0.06, 0.38, 0.32, 0.38, navy, metal, rot);
      b.add(
        barrel,
        x - side * yaw * 0.09,
        3.05,
        z + side * 0.085,
        0.29,
        0.083,
        0.29,
        glass,
        portGlass,
        rot
      );
    }
  }
  // Move both windlasses outboard, clear of the skating surface and rail.
  for (const side of [-1, 1]) {
    const x = 33.25, z = 5.24 * side;
    b.add(barrel, x, 5.36, z, 1.21, 0.69, 1.21, ivory);
    b.add(barrel, x, 5.799, z, 0.92, 0.19, 0.92, navy, metal);
    for (const dx of [-1.68, 1.68]) b.add(barrel, x + dx, 5.28, z, 0.19, 0.56, 0.19, brass, metal);
  }
}

// The straight galleries and radiused corners share the same pane spacing.
function gallery(b, body, y, h) {
  for (let i = 0; i < body.length; i++) {
    const [x, z] = body[i],
      [u, w] = body[(i + 1) % body.length];
    const length = Math.hypot(u - x, w - z);
    const count = Math.ceil(length / 2.22);
    const margin = Math.min(0.13, (length * 0.31) / count) / length;
    const point = (t, height, recess) => [
      T.MathUtils.lerp(x, u, t) - (recess * (w - z)) / length,
      height,
      T.MathUtils.lerp(z, w, t) + (recess * (u - x)) / length,
    ];
    const pane = (l, r, bottom, top, d, c, k) =>
      shipQuad(
        b,
        [point(r, bottom, d), point(l, bottom, d), point(l, top, d), point(r, top, d)],
        c,
        k
      );
    const sill = y + 0.51,
      header = y + h - 0.49;
    for (let j = 0; j < count; j++) {
      const l = j / count,
        r = (j + 1) / count;
      const left = l + margin,
        right = r - margin;
      const light = (i * 13 + j * 19 + Math.round(y * 10)) % 17;
      const tint = light < 4 ? 0x173049 : light < 10 ? 0x3e5668 : 0x617b89;
      const recess = light < 5 ? 0.27 : 0.16;
      pane(l, left, sill, header, 0, ivory, 0);
      pane(right, r, sill, header, 0, ivory, 0);
      pane(left, right, sill + 0.065, header - 0.057, recess, tint, windows);
      shipQuad(
        b,
        [
          point(left, sill, 0),
          point(right, sill, 0),
          point(right, sill + 0.065, recess),
          point(left, sill + 0.065, recess),
        ].reverse(),
        steel,
        metal
      );
      shipQuad(
        b,
        [
          point(right, header, 0),
          point(left, header, 0),
          point(left, header - 0.057, recess),
          point(right, header - 0.057, recess),
        ].reverse(),
        navy,
        0
      );
      shipQuad(
        b,
        [
          point(left, sill, 0),
          point(left, sill + 0.065, recess),
          point(left, header - 0.057, recess),
          point(left, header, 0),
        ].reverse(),
        navy,
        0
      );
      shipQuad(
        b,
        [
          point(right, sill + 0.065, recess),
          point(right, sill, 0),
          point(right, header, 0),
          point(right, header - 0.057, recess),
        ].reverse(),
        steel,
        metal
      );
    }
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
    gallery(b, body, y, h);
    section(b, body, body, y + h - 0.49, 0.21, navy);
    section(b, over, rim, y + h - 0.47, 0.17, navy);
    section(b, rim, rim, y + h - 0.3, 0.235, ivory);
    section(b, rim, rim, y + h - 0.065, 0.065, teak, wood, true);
    section(b, over, over, y + h - 0.53, 0.055, amber, lamp);
    promenade(b, over, y + h, y === 15.37 ? 0.76 : 1.04);
    for (const side of [-1, 1]) {
      for (let x = a + 2.32; x < f - 7.05; x += 2.05) {
        b.box(x, y + h - 0.565, (r + 0.19) * side, 1.45, 0.06, 0.12, amber, lamp);
        if (y < 15) {
          // Keep the inner ends in place while opening the passage at the rail.
          const trim = y === 8.79 ? 0.21 : 0;
          b.box(x, y + 0.65, side * (w - 0.61 - trim / 2), 0.051, 1.3, 0.83 - trim, glass, metal);
        }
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

function serviceMat() {
  const mat = new RoundedBoxGeometry(0.42, 0.018, 1.34, 1, 0.009);
  const indices = [];
  // The bevels meet at half-height. Omit the middle row of the four side
  // grids, where the three quads collapse. Keep both caps and their bevels.
  for (const { start, count, materialIndex } of mat.groups) {
    const side = materialIndex !== 2 && materialIndex !== 3;
    const row = count / 3;
    for (let i = 0; i < count; i++) {
      if (side && i >= row && i < 2 * row) continue;
      indices.push(start + i);
    }
  }
  mat.clearGroups();
  return mat.setIndex(indices);
}

function lounges(b) {
  const mat = serviceMat();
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
    b.add(mat, -15.82, 6.204, barZ, 1, 1, 1, black);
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
  const panes = [];
  hull(outer, panes);
  terraces(outer);
  lounges(detail);
  soundStage(detail);
  aftTerrace(detail);
  const shell = outer.geometry();
  // Zero keeps the bow portholes and all other surfaces on their existing materials.
  const cabins = new Float32Array(shell.attributes.position.count);
  for (const [first, end, id] of panes) cabins.fill(id, first, end);
  shell.setAttribute('cabinId', new T.BufferAttribute(cabins, 1));
  return [shell, detail.geometry()];
}
