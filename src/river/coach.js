import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BatchBuffer } from './batchBuffer.js';

// Four columns. Rows 0–1 hold six seating bays and two vestibules, row 2
// holds their back walls, and row 3 is reserved for signs and paint stencils.
export function makeAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const g = canvas.getContext('2d');
  let seed = 44392;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function rect(c, x, y, w, h) {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  }
  function shade(y, h, top, mid, bottom) {
    const f = g.createLinearGradient(0, y, 0, y + h);
    f.addColorStop(0, top);
    f.addColorStop(0.48, mid);
    f.addColorStop(1, bottom);
    return f;
  }
  function roundedPath(x, y, w, h, r) {
    g.beginPath();
    if (typeof g.roundRect === 'function') {
      g.roundRect(x, y, w, h, r);
      return;
    }
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function rounded(c, x, y, w, h, r) {
    g.fillStyle = c;
    roundedPath(x, y, w, h, r);
    g.fill();
  }
  // Opposite wall, with a darker view through the far windows. The light
  // trough stays on this plane as the nearer handrails move across it.
  function wall(k) {
    const doors = k === 3;
    rect(shade(34, 196, '#be956c', '#f3d9aa', '#423737'), 0, 0, 512, 256);
    for (let x = doors ? 52 : 70 + 54 * k; x < 512; x += doors ? 211 : 352) {
      const w = doors ? 184 : 302;
      rounded('#4a3931', x, 98, w, 101, 12);
      rounded(shade(100, 92, '#735952', '#b4906a', '#394452'), x + 5, 102, w - 10, 92, 9);
      rect('#fce0a753', x + 5, 116, w - 10, 3);
      rect('#211e26b0', x + 6, 125, w - 12, 4);
      if (doors) rect('#453635', x - 8, 87, 5, 169);
      else rect('#332d30', x + w * 0.6, 100, 5, 97);
    }
    rect(shade(18, 75, '#3a302f', '#dcac76', '#f3d29f'), 0, 0, 512, 89);
    rect('#836049', 0, 88, 512, 4);
    rect('#ffdea0', 0, 92, 512, 2);
    const start = 12 + k * 71;
    for (let x = start - 353; x < 512; x += 353) {
      g.shadowColor = '#ffcb79';
      g.shadowBlur = 20;
      rounded('#fff9dc', x, 68, 332, 9, 4);
      g.shadowBlur = 0;
      rect('#ffe5aa', x, 76, 332, 2);
    }
  }
  // Passenger profiles, seat shells and grab poles occupy a second, premultiplied layer.
  function interior(k) {
    const doors = k >= 6;
    const riders = [1, 2, 0, 2, 1, 3, 0, 1][k];
    for (let j = 0; j < riders; j++) {
      const x = 256 + (j - (riders - 1) / 2) * 112 + (random() - 0.5) * 74;
      const y = doors ? 128 : 141 + random() * 16;
      g.save();
      g.translate(x, y);
      g.scale(random() < 0.5 ? -1 : 1, 0.76);
      g.rotate(random() * 0.38 - 0.18);
      g.fillStyle = shade(-23, 86, '#674638', '#31272a', ['#303542', '#493335', '#2c292b'][j]);
      g.beginPath();
      g.moveTo(-44, 149);
      g.bezierCurveTo(-40, 42, -39, 38, -14, 30);
      g.quadraticCurveTo(-8, 24, -16, 11);
      g.bezierCurveTo(-36, -36, 15, -33, 17, -10);
      g.lineTo(22, 1);
      g.lineTo(18, 3);
      g.quadraticCurveTo(18, 14, 10, 14);
      g.lineTo(11, 24);
      g.bezierCurveTo(36, 36, 39, 39, 46, 149);
      g.fill();
      if ((j + k) % 3 === 0) {
        g.beginPath();
        g.moveTo(-22, 21);
        g.bezierCurveTo(-30, -36, 1, -35, 14, -17);
        g.quadraticCurveTo(-6, -18, 1, 21);
        g.fill();
      }
      g.restore();
    }
    if (!doors) {
      for (let x = 24 + random() * 64; x < 512; x += 132) {
        rounded('#a58463', x, 182, 116, 95, 14);
        rounded(shade(182, 53, '#76615b', '#35303a', '#191f2a'), x + 2, 184, 112, 90, 13);
        rounded('#dfb07757', x + 20, 188, 76, 3, 1.5);
      }
    }
    const pole = doors ? 146 : 128 + random() * 243;
    rect('#473533', pole, 83, 8, 173);
    rect('#f5d399', pole + 1, 83, 2, 173);
    rect('#ae8055', pole + 3, 83, 2, 173);
    rect('#533e32', 0, 82, 512, 5);
    rect('#f7d8a2', 0, 82, 512, 2);
    for (let x = 40 + (k % 3) * 34; x < 512; x += 98) {
      rect('#573f32', x - 1.5, 85, 3, 17);
      roundedPath(x - 8, 102, 16, 10, 4);
      g.strokeStyle = '#594134';
      g.lineWidth = 2.5;
      g.stroke();
    }
  }
  for (let k = 0; k < 12; k++) {
    g.save();
    g.translate((k % 4) * 512, Math.floor(k / 4) * 256);
    g.beginPath();
    g.rect(0, 0, 512, 256);
    g.clip();
    if (k < 8) interior(k);
    else wall(k - 8);
    g.restore();
  }
  g.save();
  g.translate(0, 768);
  rect('#151a19', 0, 0, 512, 256);
  g.textAlign = 'center';
  g.fillStyle = '#ffbc52';
  g.font = '800 95px monospace';
  for (let i = 0; i < 3; i++) {
    g.save();
    g.translate(0, (i * 256) / 3);
    g.scale(1, 1 / 3);
    g.fillText('0' + (i + 1) + '  TVR', 256, 158);
    g.restore();
  }
  for (let i = 0; i < 514; i += 10) rect('#33301f77', i, 0, 3, 256);
  for (let i = 0; i < 257; i += 14) rect('#302a1677', 0, i, 512, 3);
  rect('#ede4d4', 512, 0, 512, 256);
  g.fillStyle = '#20262b';
  g.font = 'italic 1000 182px Arial';
  g.fillText('TVR', 768, 178);
  rect('#282b2e', 1024, 0, 512, 256);
  g.fillStyle = '#c8c0aa';
  g.font = '600 74px monospace';
  g.fillText('МВ  0420', 1280, 148);
  rect('#b73219', 1536, 0, 512, 256);
  g.fillStyle = '#f8edd6';
  g.font = '700 146px Arial';
  g.fillText('II', 1792, 180);
  g.restore();
  const tex = new T.CanvasTexture(canvas);
  tex.premultiplyAlpha = true;
  tex.anisotropy = 4;
  return tex;
}
const roundCache = new Map(),
  unit = new T.BoxGeometry(),
  cylinder = new T.CylinderGeometry(1, 1, 1, 16),
  panel = new T.PlaneGeometry();
const railBlack = 0x161927,
  steel = 0x787e85,
  black = 0x171b21,
  iron = 0x41444a,
  white = 0xe9e0ca,
  paint = 0xede9dc,
  red = 0xe53917,
  blue = 0x172736;
const p = new T.Vector3(),
  q = new T.Quaternion(),
  m = new T.Matrix4(),
  v = new T.Vector3(),
  n = new T.Vector3(),
  normalMat = new T.Matrix3(),
  tempScale = new T.Vector3();
const euler = new T.Euler();
export class Batch {
  constructor() {
    // Window projection reads these coordinates before they are rounded for WebGL.
    this.pos = new BatchBuffer(Float64Array);
    this.norm = new BatchBuffer(Float32Array);
    this.rgb = new BatchBuffer(Float32Array);
    this.kind = new BatchBuffer(Float32Array);
    this.uv = new BatchBuffer(Float32Array);
    this.index = new BatchBuffer(Uint32Array);
  }
  // Reflect just the side fittings. Reverse the winding for back-face culling.
  mark() {
    return [this.kind.length, this.index.length];
  }
  opposite([first, element]) {
    const end = this.kind.length,
      last = this.index.length;
    const offset = end - first;
    const pos = this.pos.reserve(offset * 3);
    const norm = this.norm.reserve(offset * 3);
    const rgb = this.rgb.reserve(offset * 3);
    const kind = this.kind.reserve(offset);
    const uv = this.uv.reserve(offset * 2);
    const index = this.index.reserve(last - element);
    pos.copyWithin(end * 3, first * 3, end * 3);
    norm.copyWithin(end * 3, first * 3, end * 3);
    rgb.copyWithin(end * 3, first * 3, end * 3);
    kind.copyWithin(end, first, end);
    uv.copyWithin(end * 2, first * 2, end * 2);
    for (let i = end * 3 + 2; i < (end + offset) * 3; i += 3) {
      pos[i] = -pos[i];
      norm[i] = -norm[i];
    }
    for (let i = element, j = last; i < last; i += 3, j += 3) {
      index[j] = index[i] + offset;
      index[j + 1] = index[i + 2] + offset;
      index[j + 2] = index[i + 1] + offset;
    }
  }
  add(geo, x, y, z, w, h, d, c, mat = 0, rot = null, tile = -1) {
    const { position, normal, uv: sourceUV } = geo.attributes;
    const count = position.count;
    const base = this.pos.length / 3,
      firstIndex = this.index.length;
    const sourceIndex = geo.index?.array;
    const indexCount = sourceIndex?.length ?? count;
    const pos = this.pos.reserve(count * 3);
    const norm = this.norm.reserve(count * 3);
    const rgb = this.rgb.reserve(count * 3);
    const kind = this.kind.reserve(count);
    const uv = this.uv.reserve(count * 2);
    const index = this.index.reserve(indexCount);
    const red = (c >> 16) / 255,
      green = ((c >> 8) & 255) / 255,
      blue = (c & 255) / 255;
    const tileX = (tile % 4) + 0.018,
      tileY = Math.floor(tile / 4) + 0.02;
    q.setFromEuler(euler.set(rot?.[0] || 0, rot?.[1] || 0, rot?.[2] || 0));
    m.compose(p.set(x, y, z), q, tempScale.set(w, h, d));
    normalMat.getNormalMatrix(m);
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(m);
      n.fromBufferAttribute(normal, i).applyMatrix3(normalMat).normalize();
      const vertex = base + i,
        j = vertex * 3,
        k = vertex * 2;
      pos[j] = v.x;
      pos[j + 1] = v.y;
      pos[j + 2] = v.z;
      norm[j] = n.x;
      norm[j + 1] = n.y;
      norm[j + 2] = n.z;
      rgb[j] = red;
      rgb[j + 1] = green;
      rgb[j + 2] = blue;
      kind[vertex] = mat;
      uv[k] = (tileX + 0.964 * sourceUV.getX(i)) / 4;
      uv[k + 1] = 1 - (tileY + 0.96 * (1 - sourceUV.getY(i))) / 4;
    }
    if (sourceIndex) {
      for (let i = 0; i < indexCount; i++) index[firstIndex + i] = base + sourceIndex[i];
    } else {
      for (let i = 0; i < indexCount; i++) index[firstIndex + i] = base + i;
    }
  }
  box(x, y, z, w, h, d, c, k = 0, rot) {
    this.add(unit, x, y, z, w, h, d, c, k, rot);
  }
  bevel(x, y, z, w, h, d, rad, c, k = 0, rot) {
    let id = [w, h, d, rad].join('/');
    if (!roundCache.has(id)) roundCache.set(id, new RoundedBoxGeometry(w, h, d, 1, rad));
    this.add(roundCache.get(id), x, y, z, 1, 1, 1, c, k, rot);
  }
  wheel(x, y, z, r, d, c, k = 0) {
    this.add(cylinder, x, y, z, r, d, r, c, k, [Math.PI / 2, 0, 0]);
  }
  image(x, y, z, w, h, tile, k, rot) {
    this.add(panel, x, y, z, w, h, 1, 0xffffff, k, rot, tile);
  }
  geometry() {
    const geo = new T.BufferGeometry();
    for (const [key, data, size] of [
      ['position', this.pos, 3],
      ['normal', this.norm, 3],
      ['base', this.rgb, 3],
      ['kind', this.kind, 1],
      ['uv', this.uv, 2],
    ])
      geo.setAttribute(key, new T.BufferAttribute(data.finish(Float32Array), size));
    // 65535 is reserved for primitive restart in WebGL.
    const indices = this.index.written();
    let IndexArray = Uint16Array;
    for (let i = indices.length - 1; i >= 0; i--) {
      if (indices[i] < 65535) continue;
      IndexArray = Uint32Array;
      break;
    }
    geo.setIndex(new T.BufferAttribute(new IndexArray(indices), 1));
    geo.computeBoundingSphere();
    return geo;
  }
}
function bogie(b, x, near) {
  b.box(x, 0.57, 0, 3.54, 0.48, 2.1, black);
  const side = b.mark();
  for (let s of [-1, 1]) {
    const xx = x + s * axleOffset;
    b.wheel(xx, 0.43, 0.78, 0.43, 0.18, 0x53545c, 1);
    b.wheel(xx, 0.43, 0.89, 0.357, 0.076, 0x23252b);
    b.wheel(xx, 0.43, 0.94, 0.18, 0.18, steel);
    b.wheel(xx, 0.43, 1.13, 0.1, 0.07, railBlack);
    b.box(xx, 0.49, 1.09, 0.52, 0.33, 0.23, iron, 1);
    b.wheel(xx, 0.49, 1.24, 0.119, 0.09, 0x929192);
    if (near) {
      b.box(xx, 0.85, 1.1, 0.64, 0.12, 0.33, black);
      for (let i = 0; i < 4; i++) b.box(xx, 0.675 + i * 0.054, 1.15, 0.42, 0.032, 0.24, steel);
      b.box(xx, 0.6, 1.29, 0.08, 0.51, 0.08, 0x967743, 1, [0, 0, s * 0.18]);
    }
  }
  b.box(x, 0.86, 1.277, 2.919, 0.089, 0.056, 0x736b65, 1);
  for (let d of [-1, 1]) {
    b.box(x + d * 0.891, 0.59, 1.289, 0.071, 0.478, 0.071, 0x85694d, 1, [0, 0, d * 0.354]);
    b.wheel(x + d * axleOffset, 0.493, 1.301, 0.075, 0.035, 0x5e5c52, 1);
    b.box(x + d * 0.53, 0.473, 1.26, 0.241, 0.386, 0.092, 0x252b37, 1);
    for (let j = 0; j < 4; j++)
      b.box(x + d * 0.53, 0.362 + 0.075 * j, 1.31, 0.252, 0.024, 0.049, 0x676875, 1);
  }
  b.box(x, 0.65, 1.15, 1.83, 0.21, 0.23, 0x383c46);
  b.box(x, 0.79, 1.18, 2, 0.073, 0.22, 0x737576, 1);
  b.box(x, 0.39, 1.1, 1.51, 0.22, 0.21, black);
  b.box(x, 0.61, 1.25, 0.84, 0.42, 0.12, iron);
  b.opposite(side);
}

// Longitudinal loft. The windshield, seals, wipers and lamp clusters follow
// the same surface so the specular highlight continues around both shoulders.
const W = 1.54;
const widthAt = (y) => W - 0.095 * Math.max(0, 1.28 - y) ** 2 - 0.765 * Math.max(0, y - 3.54) ** 2;
function point(y, a, shell = 0) {
  const a0 = Math.min(1, Math.abs(a)) * Math.PI * 0.5;
  const x =
    -0.038 -
    0.22 * (y - 1.42) ** 2 -
    0.36 * Math.max(0, y - 2.5) ** 2 -
    0.36 * Math.max(0, 1.1 - y) ** 2;
  const rx = 1.36 - 0.282 * Math.max(0, y - 2);
  return [
    x + shell - (rx + shell) * (1 - Math.cos(a0)) - Math.max(0, Math.abs(a) - 1) * 1.75,
    y,
    Math.sign(a) * Math.sin(a0) * (widthAt(y) + shell),
  ];
}
export const headlights = [-1, 1].map((side) => point(1.658, side * 0.456, 0.063));
function patch(b, nu, nv, fn, color, kind, tile = -1, reverse = false) {
  const base = b.pos.length / 3,
    step = nu + 1;
  const a = new T.Vector3(),
    v = new T.Vector3(),
    u = new T.Vector3();
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const s = i / nu,
        t = j / nv,
        eps = 0.0005;
      a.fromArray(fn(s, t));
      u.fromArray(fn(s + eps, t)).sub(a);
      v.fromArray(fn(s, t + eps)).sub(a);
      v.cross(u)
        .normalize()
        .multiplyScalar(reverse ? -1 : 1);
      b.pos.push(a.x, a.y, a.z);
      b.norm.push(v.x, v.y, v.z);
      b.rgb.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255);
      b.kind.push(kind);
      b.uv.push(
        ((tile % 4) + 0.018 + 0.964 * s) / 4,
        1 - (Math.floor(tile / 4) + 0.02 + 0.96 * (1 - t)) / 4
      );
      if (i < nu && j < nv) {
        const n = base + i + step * j;
        if (reverse) b.index.push(n, n + 1, n + step, n + step, n + 1, n + step + 1);
        else b.index.push(n, n + step, n + 1, n + step, n + step + 1, n + 1);
      }
    }
}
function shell(b, cab) {
  const bands = [
    [0.49, 0.62, iron, 1],
    [0.62, 1.01, 0x262d38, 1],
    [1.01, 1.086, 0xd3cdbc, 1],
    [1.086, 2.185, red, 2],
    [2.185, 2.24, white, 6],
    [2.24, 3.44, blue, 8],
    [3.44, 3.505, white, 6],
    [3.505, 3.808, red, 2],
    [3.808, 3.852, 0x302d33, 0],
    [3.852, 4.075, 0xb6b8b9, 1],
  ];
  for (const [lo, hi, c, k] of bands) {
    const H = hi - lo,
      N = Math.max(1, Math.ceil(H / 0.115));
    if (cab) patch(b, 42, N, (s, t) => point(lo + t * H, s * 2 - 1), c, k);
    if (hi <= 1.01 && !cab) continue;
    const last = hi <= 1.01 ? 1.968 : 20.05;
    for (const side of [-1, 1])
      patch(
        b,
        1,
        N,
        (s, t) => {
          const y = lo + t * H,
            x = cab ? point(y, 1)[0] : -0.2;
          return [x - (last + x) * s, y, side * widthAt(y)];
        },
        c,
        k,
        -1,
        side < 0
      );
  }
  // Tucked skirts leave bogies and the underside in shadow.
  b.box(cab ? -11.46 : -10.125, 0.912, 0, cab ? 17.1 : 19.79, 0.396, 2.924, black);
  b.box(cab ? -11.58 : -10.125, 4.032, 0, cab ? 16.89 : 19.806, 0.086, 2.65, 0x9ea0a2, 1);
  b.box(-20.018, 2.5, 0, 0.065, 2.89, 2.975, 0x32353a);
  if (!cab) b.box(-0.227, 2.46, 0, 0.059, 3.02, 2.958, 0x3e4148);
  if (cab) {
    patch(
      b,
      42,
      1,
      (s, t) => {
        const p = point(4.075, s * 2 - 1);
        return [p[0] - (3.26 + p[0]) * t, p[1], p[2]];
      },
      0xa5a5a2,
      1
    );
    patch(
      b,
      42,
      1,
      (s, t) => {
        const p = point(0.49, s * 2 - 1);
        return [p[0] - (2.94 + p[0]) * t, p[1], p[2]];
      },
      black,
      0,
      -1,
      true
    );
  }
}
function glass(b, x, w, tile, center = 2.826, h = 1.015, z = 1.573, offset = 0) {
  // Rounded panes have an embedded graphite gasket and an anodized sill.
  function pane(dw, dh, dz, rad, c, k) {
    const width = w + dw,
      H = h + dh;
    patch(
      b,
      1,
      16,
      (a, o) => {
        // Concentrate the existing rows at the rounded corners of the seal.
        const t = o * 2 - 1;
        const y = t * (0.5 + 0.23 * (1 - t * t)) * H;
        const r = Math.max(0, Math.abs(y) + rad - H * 0.5);
        const f = width * 0.5 - rad + Math.sqrt(Math.max(0, rad * rad - r * r));
        return [x + (a * 2 - 1) * f, center + y, z + dz];
      },
      c,
      k,
      -1,
      true
    );
  }
  pane(0.094, 0.082, 0, 0.112, 0x707078, 1);
  pane(0.065, 0.064, 0.009, 0.106, 0x11151c, 0);
  // Project a 2.6 x 1.8 m slice onto the actual pane, including the curved
  // corners. Both leaves look into the same vestibule at the same scale.
  const first = b.kind.length;
  const cell = offset ? 6 + (Math.floor(tile / 4) % 2) : tile % 6;
  pane(0, 0, 0.018, 0.088, white, 4);
  const pos = b.pos.array, uv = b.uv.array;
  for (let i = first; i < b.kind.length; i++) {
    uv[2 * i] = ((cell % 4) + 0.5 + (pos[3 * i] - x + offset) / 2.6) / 4;
    uv[2 * i + 1] = (3.5 - Math.floor(cell / 4) + (pos[3 * i + 1] - 2.826) / 1.8) / 4;
  }
  b.box(x, center - h * 0.5 - 0.041, z + 0.006, w - 0.18, 0.022, 0.035, 0x968d83, 1);
}
function door(b, x, tile) {
  b.box(x, 2.282, 1.549, 1.624, 2.557, 0.046, black);
  for (let d of [-1, 1]) {
    const offset = d * 0.386,
      u = x + offset;
    b.box(u, 2.277, 1.58, 0.746, 2.47, 0.038, 0xdad7cd, 6);
    glass(b, u, 0.518, tile, 2.782, 1.076, 1.609, offset);
    b.box(u, 1.165, 1.608, 0.738, 0.16, 0.026, steel, 1);
    b.box(u, 1.38, 1.604, 0.737, 0.188, 0.021, red, 2);
    b.wheel(u - d * 0.24, 1.946, 1.613, 0.069, 0.026, 0x36393d);
    b.wheel(u - d * 0.24, 1.946, 1.63, 0.042, 0.022, 0xd4eabd, 3);
  }
  b.box(x, 1.015, 1.523, 1.68, 0.083, 0.237, steel, 1);
  b.box(x, 0.88, 1.534, 1.546, 0.072, 0.118, 0x5b6065, 1);
  b.box(x, 3.635, 1.53, 0.252, 0.051, 0.056, 0xffcb76, 3);
}
function gangway(b, x, dir) {
  b.box(x + dir * 0.081, 2.46, 0, 0.238, 2.82, 2.64, black);
  for (let j = 0; j < 3; j++)
    b.box(x + dir * (j * 0.073 + 0.017), 2.505, 1.344, 0.042, 2.82, 0.108, 0x4c4a4b, 1);
  b.box(x + dir * 0.091, 0.934, 0, 0.206, 0.28, 1.26, black);
  b.box(x, 2.39, 1.474, 0.031, 2.958, 0.157, 0x776b66, 1);
}
function coach(cab, separate) {
  const b = new Batch();
  shell(b, cab);
  const side = b.mark();
  // An unbroken bright reveal along the waist catches the last grazing light.
  const end = cab ? -2.684 : -0.252,
    x = (-20.01 + end) / 2,
    len = 20.01 + end;
  b.box(x, 1.249, 1.542, len, 0.026, 0.045, 0x782313, 2);
  b.box(x, 1.185, 1.54, len, 0.037, 0.028, 0xdfd7ca, 6);
  b.box(x, 2.183, 1.546, len, 0.023, 0.021, 0xbcbab0, 1);
  b.box(x, 3.738, 1.513, len, 0.038, 0.03, 0x6a6b69, 1);
  for (let i = 0; i < 11; i++) {
    const u = -19.08 + i * 1.798;
    if (cab && i >= 9) continue;
    if (i === 1 || i === 5 || i === 9) {
      door(b, u, i);
      continue;
    }
    glass(b, u, 1.548, (i + (cab ? 1 : 0)) % 12);
    b.box(u, 3.077, 1.602, 1.52, 0.033, 0.026, 0x151d27);
    if (i % 3 === 0) b.box(u - 0.399, 2.831, 1.604, 0.027, 0.967, 0.026, black);
    b.box(u + 0.887, 1.626, 1.549, 0.018, 1.087, 0.015, 0x772312, 2);
    b.box(u + 0.887, 1.658, 1.554, 0.011, 0.926, 0.011, black);
    if (i === 7) b.image(u, 1.764, 1.563, 1.318, 0.458, 13, 6);
  }
  b.image(-13.61, 1.378, 1.562, 0.749, 0.174, 14, 6);
  if (!cab) b.image(-0.59, 1.832, 1.559, 0.395, 0.426, 15, 6);
  b.opposite(side);
  for (const v of [-16.3, -4.71]) {
    b.bevel(v, 4.135, 0, 3.49, 0.329, 2.18, 0.114, 0x8e8f91, 1);
    b.box(v, 4.116, 1.11, 3.11, 0.146, 0.067, black);
    for (let k = -8; k <= 8; k++) b.box(v + k * 0.178, 4.129, 1.143, 0.039, 0.159, 0.033, steel, 1);
    b.box(v, 4.286, 0.17, 2.48, 0.065, 1.83, 0x4b4b4a);
    b.box(v, 4.036, 1.312, 3.92, 0.109, 0.131, 0x353c44);
  }
  for (let d of [-1, 1]) b.box(-11.29, 4.091, d * 0.924, 5.28, 0.092, 0.203, 0x636773, 1);
  const equipment = b.mark();
  for (let i = 0; i < 4; i++)
    b.box(-11.94 + i * 1.13, 0.592, 0.89, 1.03, 0.582, 0.78, i % 2 ? 0x474850 : 0x303743);
  for (let n = 0; n < 27; n++) b.box(-12.4 + n * 0.077, 0.69, 1.291, 0.026, 0.37, 0.056, 0x191b21);
  b.box(-10.23, 0.53, 1.16, 4.63, 0.036, 0.044, steel);
  b.box(-10.23, 0.81, 1.27, 5.94, 0.04, 0.055, iron);
  b.opposite(equipment);
  gangway(b, -20.05, -1);
  if (!cab) gangway(b, -0.2, 1);
  if (!separate) {
    bogie(b, -16.97, cab);
    bogie(b, -3.22, cab);
  }
  if (cab) {
    cabFront(b);
    if (!separate) collector(b, 0, 1);
  }
  const geo = b.geometry();
  geo.computeBoundingBox();
  return geo;
}

function cabFront(b) {
  function wrap(a0, a1, y0, y1, d, c, k, nu = 20, nv = 10, curve = null, tile = -1) {
    patch(
      b,
      nu,
      nv,
      (s, t) => {
        const x = a0 + (a1 - a0) * s,
          y = y0 + (y1 - y0) * t;
        return point(y + (curve ? curve(x, t) : 0), x, d);
      },
      c,
      k,
      tile,
      a1 < a0
    );
  }
  // Single swept screen and its double seal.
  const bow = (a, t) => a * a * (0.24 - 0.37 * t);
  wrap(-0.733, 0.733, 2.117, 3.813, 0.023, 0x141920, 0, 40, 18, bow);
  wrap(-0.692, 0.692, 2.222, 3.72, 0.046, 0x264664, 5, 40, 18, bow);
  for (const side of [-1, 1]) {
    const d = side;
    // Screen wiper arms, parking hinge and blades.
    patch(
      b,
      9,
      1,
      (s, t) => point(2.262 + s * 0.289 + t * 0.03, d * (0.398 - 0.202 * s), 0.079),
      black,
      0,
      -1,
      d > 0
    );
    patch(
      b,
      10,
      1,
      (s, t) => point(2.404 + s * 0.279 + t * 0.029, d * (0.011 + 0.38 * s), 0.086),
      black,
      0,
      -1,
      d < 0
    );
    wrap(0.786 * d, 1.416 * d, 2.243, 3.449, 0.013, 0x10141b, 0, 18, 14);
    wrap(0.835 * d, 1.357 * d, 2.294, 3.386, 0.029, 0x2d3f51, 5, 18, 14);
    // Sculpted light pockets raised just above the convex pressure shell.
    const wing = (x, t) => (Math.abs(x) - 0.38) * (0.43 + 0.15 * t);
    wrap(0.289 * d, 0.715 * d, 1.434, 1.85, 0.022, 0x3e454d, 1, 14, 7, wing);
    wrap(0.304 * d, 0.701 * d, 1.462, 1.821, 0.033, 0x13181f, 0, 14, 7, wing);
    wrap(0.32 * d, 0.634 * d, 1.726, 1.767, 0.052, 0xf5edce, 9, 11, 2, wing);
    for (const x of [0.371, 0.456, 0.534]) {
      wrap((x - 0.033) * d, (x + 0.032) * d, 1.56, 1.677, 0.063, 0xfffcdd, 9, 5, 3, wing);
    }
    wrap(0.65 * d, 0.734 * d, 1.68, 1.761, 0.046, 0xfab767, 3, 6, 2, wing);
    wrap(0.74 * d, 0.976 * d, 0.746, 0.923, 0.021, 0x161b22, 0, 10, 3);
    for (let i = 0; i < 5; i++) {
      const p = 0.77 + i * 0.041;
      wrap(p * d, (p + 0.014) * d, 0.757, 0.902, 0.033, 0x51545b, 1, 2, 2);
    }
    // The cab camera housings carry tiny rear-facing position lenses.
    b.box(-2.298, 3.305, d * 1.595, 0.154, 0.092, 0.225, iron, 1);
    b.bevel(-2.233, 3.264, d * 1.727, 0.314, 0.232, 0.196, 0.083, 0x30363c, 1);
    b.box(-2.245, 3.219, d * 1.825, 0.164, 0.036, 0.03, 0xffc48f, 3);
  }
  // LED destination display set behind the glass. Texture winds right to left on the front face.
  patch(b, 18, 4, (s, t) => point(3.247 + t * 0.329, 0.296 - s * 0.592, 0.062), white, 7, 12, true);
  wrap(-0.291, 0.291, 1.184, 1.408, 0.023, 0x262b30, 0, 24, 4);
  for (let i = 0; i < 3; i++)
    wrap(-0.269, 0.269, 1.213 + i * 0.065, 1.228 + i * 0.065, 0.036, 0x9e9d8b, 1, 16, 1);
  wrap(-0.208, 0.208, 0.56, 1.045, 0.032, 0x10181e, 0, 16, 5);
  b.bevel(-0.255, 0.854, 0, 0.444, 0.261, 0.493, 0.05, iron, 1);
  b.box(-0.062, 0.845, 0, 0.081, 0.345, 0.419, 0x5d6164, 1);
  b.box(-0.028, 0.854, 0, 0.056, 0.145, 0.287, 0x19191c);
  // Detachable skirt and anti-climber under the coupler.
  for (let d of [-1, 1]) {
    wrap(0.24 * d, 0.593 * d, 0.587, 0.629, 0.052, 0xb0a794, 1, 6, 2);
    wrap(0.247 * d, 0.558 * d, 0.665, 0.728, 0.043, 0x0e1218, 0, 6, 2);
    wrap(0.239 * d, 0.587 * d, 0.79, 0.819, 0.045, 0x393d43, 1, 6, 2);
    wrap(0.246 * d, 0.566 * d, 0.922, 0.995, 0.045, 0x4c5051, 1, 6, 2);
    wrap(0.59 * d, 0.68 * d, 1.246, 1.293, 0.035, 0xdbcda9, 6, 4, 2);
  }
  b.box(-0.792, 0.427, 0, 0.319, 0.161, 2.51, 0x171b23);
  b.box(-0.725, 0.36, 0, 0.164, 0.067, 2.328, 0x66646a, 1);
  const cabDoor = b.mark();
  b.box(-3.166, 2.314, 1.551, 1.002, 2.475, 0.056, black);
  b.box(-3.163, 2.312, 1.584, 0.934, 2.409, 0.041, red, 2);
  b.box(-3.161, 2.826, 1.612, 0.758, 1.175, 0.032, black);
  b.box(-3.161, 2.831, 1.633, 0.69, 1.042, 0.022, 0x18202d, 5);
  b.box(-3.479, 2.066, 1.626, 0.044, 0.229, 0.056, steel, 1);
  b.box(-3.178, 1.105, 1.583, 1.046, 0.072, 0.155, steel, 1);
  b.image(-2.167, 1.512, 1.561, 0.712, 0.204, 14, 6);
  b.opposite(cabDoor);
  b.box(-2.91, 4.148, 0, 0.665, 0.203, 0.345, black);
  b.box(-2.91, 4.316, 0, 0.126, 0.305, 0.132, steel);
}
function collector(b, origin, dir) {
  // Double-jointed high-reach scissors clear the forward glass end wall.
  const x = origin - dir * 7.26;
  for (const z of [-0.54, 0.54]) {
    for (const dx of [-0.84, 0.84]) {
      b.box(x + dx, 4.145, z, 0.225, 0.244, 0.234, 0x353942);
      for (const y of [4.1, 4.17, 4.24]) b.wheel(x + dx, y, z, 0.111, 0.285, iron);
    }
    b.box(x, 4.271, z, 2.035, 0.088, 0.109, steel);
    for (const side of [-1, 1]) {
      const arm = (dy, flip) => {
        b.box(x, dy, z + side * 0.044, 2.25, 0.071, 0.061, iron, 1, [0, 0, side * flip * 0.792]);
      };
      arm(5.102, 1);
      arm(6.7, -1);
      b.wheel(x + side * 0.788, 5.9, z, 0.084, 0.144, steel);
    }
  }
  b.box(x, 7.503, 0, 1.77, 0.061, 1.16, steel);
  for (const dx of [-0.48, 0.48]) b.box(x + dx, 7.556, 0, 0.086, 0.07, 1.86, iron);
}
export const wheelbase = 13.75;
export const axleOffset = 1.14;
export function bodies(count = 0, pitch = 20.25) {
  if (!count) return [coach(true), coach(false)];
  // One fixed mesh for every wheelset and both current collectors. Only the
  // sprung bodies and their lamps move relative to the rails.
  const gear = new Batch();
  for (let i = 0; i < count; i++) {
    const center = -(i + 0.5) * pitch,
      cab = i === 0 || i === count - 1;
    bogie(gear, center - wheelbase * 0.5, cab);
    bogie(gear, center + wheelbase * 0.5, cab);
  }
  collector(gear, 0, 1);
  collector(gear, -count * pitch, -1);
  return [coach(true, true), coach(false, true), gear.geometry()];
}
export function civil() {
  const b = new Batch(),
    l = 28;
  b.box(0, -0.453, 0, l, 0.53, 4.48, 0x403d43);
  b.box(0, -0.73, 0, l, 0.275, 4.81, 0x191c25);
  b.box(0, -0.231, 2.284, l, 0.074, 0.137, 0x9e8e7d, 1);
  b.box(0, -0.484, 2.322, l, 0.18, 0.061, 0x26202a);
  for (const z of [-0.782, 0.782]) {
    b.box(0, -0.123, z, l, 0.162, 0.148, 0x191a20);
    b.box(0, -0.026, z, l, 0.064, 0.105, 0x9f907c, 1);
  }
  b.box(0, -0.136, 1.665, l, 0.128, 0.145, 0x584d49, 1);
  b.box(0, -0.112, 1.665, l, 0.037, 0.164, 0xa29889, 1);
  for (const y of [-0.37, -0.586, -0.93]) b.box(0, y, 2.428, l, 0.048, 0.041, 0x625957, 1);
  b.box(0, -1.024, 0, l, 0.299, 3.54, 0x191a28);
  for (let i = 0; i < 8; i++) {
    let x = i * 3.5 - 12.25;
    b.box(x, -0.533, 2.4, 0.11, 0.73, 0.106, iron, 1);
    b.box(x, -0.072, -2.433, 0.062, 2.2, 0.068, railBlack);
    b.box(x, -0.14, 2.46, 0.65, 0.052, 0.12, i % 4 === 0 ? 0xffbd61 : steel, i % 4 === 0 ? 3 : 0);
  }
  for (const y of [0.44, 0.89]) b.box(0, y, -2.44, l, 0.046, 0.046, steel);
  b.box(0, -1.44, 0, 3.38, 0.766, 4.62, 0x393136);
  b.box(0, -1.77, 0, 2.69, 0.485, 3.9, 0x484148);
  b.box(0, -18.96, 0, 1.84, 34.32, 3.12, 0x28232b);
  b.box(0, -5.49, 1.581, 0.88, 7.53, 0.125, 0x191b27);
  b.box(0.882, -5.22, 0, 0.17, 7.44, 2.58, 0x191c2a);
  b.box(0, -2.36, 0, 2.18, 0.37, 3.54, 0x393841);
  b.box(0.987, -4.94, 1.36, 0.06, 6.17, 0.085, 0x6a5653);
  for (let i = 0; i < 5; i++) {
    const X = -10.89 + 5.6 * i;
    b.box(X, -0.712, 2.39, 0.14, 0.82, 0.238, 0x252731);
    b.box(X, -0.43, 2.527, 0.19, 0.139, 0.04, 0x615457);
    b.box(X, -0.823, 2.6, 0.062, 0.789, 0.114, 0x1f2431, 1, [0.48, 0, 0]);
  }
  b.box(-0.666, -5.72, 1.565, 0.14, 7.71, 0.149, 0x353239);
  b.box(0, -0.914, 1.937, 6.531, 0.278, 0.24, iron);
  return b.geometry();
}
