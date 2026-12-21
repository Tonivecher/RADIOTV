import assert from 'node:assert/strict';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { bodies, makeAtlas } from './coach.js';

// WebGL2 can be available even when the 2D context lacks roundRect.
function atlasPaths(native) {
  const paths = [], painting = [];
  const noop = () => {};
  const context = {
    save: noop, restore: noop,
    translate: (...args) => painting.push(['translate', ...args]),
    scale: (...args) => painting.push(['scale', ...args]),
    rotate: (...args) => painting.push(['rotate', ...args]),
    rect: noop, clip: noop, fillRect: noop, fillText: noop, beginPath: noop,
    moveTo: noop, lineTo: noop, bezierCurveTo: noop, quadraticCurveTo: noop,
    fill: (path) => { if (path) painting.push(path.outline); },
    stroke: noop, closePath: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    arcTo: (...args) => paths.push(args),
  };
  if (native) context.roundRect = (...args) => paths.push(args);
  const original = globalThis.document;
  const originalPath = globalThis.Path2D;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => context }) };
    globalThis.Path2D = class {
      constructor(outline) { this.outline = outline; }
    };
    const atlas = makeAtlas();
    assert.equal(atlas.image.width, 2048);
    assert.equal(atlas.image.height, 1024);
    assert.equal(atlas.premultiplyAlpha, true);
    atlas.dispose();
    return { paths, painting };
  } finally {
    if (originalPath === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = originalPath;
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
}
const { paths: nativePaths, painting } = atlasPaths(true);
assert(nativePaths.length > 0);
assert(painting.some((command) => typeof command === 'string'));
const { paths: arcs, painting: fallbackPainting } = atlasPaths(false);
assert.deepEqual(fallbackPainting, painting);
assert.deepEqual(atlasPaths(true).painting, painting, 'the painted layout must be deterministic');
assert.equal(arcs.length, 4 * nativePaths.length);
for (const [i, [x, y, w, h, r]] of nativePaths.entries()) {
  const corners = arcs.slice(i * 4, i * 4 + 4).map(([cx, cy, , , radius]) => [cx, cy, radius]);
  assert.deepEqual(corners, [[x + w, y, r], [x + w, y + h, r], [x, y + h, r], [x, y, r]]);
}
console.log('Coach atlas: native and fallback paths checked for', nativePaths.length, 'shapes');

const [cab, car, gear] = bodies(7);
const close = (a, b) => assert(Math.abs(a - b) < 0.00001, `${a} != ${b}`);
for (const body of [cab, car]) {
  const { position, normal, kind, uv } = body.attributes;
  for (const side of [-1, 1]) {
    const bays = new Map();
    for (let i = 0; i < kind.count; i++) {
      if (kind.getX(i) !== 4 || position.getZ(i) * side < 0) continue;
      const x = position.getX(i);
      const bay = Math.round((x + 19.08) / 1.798);
      const center = -19.08 + bay * 1.798;
      const u = uv.getX(i) * 4,
        v = uv.getY(i) * 4;
      const cell = Math.floor(u) + 4 * (3 - Math.floor(v));
      const dx = (u % 1) - 0.5,
        dy = (v % 1) - 0.5;
      // One metric projection across each opening, including both door leaves.
      close(center + dx * 2.6, x);
      close(2.826 + dy * 1.8, position.getY(i));
      close(normal.getZ(i), side);
      assert(Math.abs(dx) + 4 * 0.041 < 0.5, 'horizontal parallax crosses a tile');
      assert(Math.abs(dy) + 4 * 0.035 < 0.5, 'vertical parallax crosses a tile');
      assert((0.5 - Math.abs(dx) - 4 * 0.041) * 512 > 8, 'horizontal mip gutter');
      assert((0.5 - Math.abs(dy) - 4 * 0.035) * 256 > 8, 'vertical mip gutter');
      if (!bays.has(bay)) bays.set(bay, { cell, halves: new Set() });
      assert.equal(bays.get(bay).cell, cell, 'split interior');
      bays.get(bay).halves.add(Math.sign(dx));
    }
    assert.equal(bays.size, body === cab ? 9 : 11);
    for (const [bay, { cell, halves }] of bays) {
      const door = [1, 5, 9].includes(bay);
      assert(door ? cell === 6 || cell === 7 : cell >= 0 && cell < 6);
      assert.deepEqual(halves, new Set([-1, 1]));
    }
  }
}
const material = new MeshBasicMaterial();
const ray = new Raycaster();
const samples = [
  // [local X from the door centre, height, finish, minimum Z, maximum Z]
  [0.841, 1.249, 10, 1.543, 1.558], // waist trim ends at the frame
  [0.805, 2.0, 10, 1.600, 1.611], // metal return
  [0.784, 2.0, 11, 1.577, 1.590], // recessed seal
  [0.000, 2.0, 11, 1.585, 1.589], // meeting stile
  [0.386, 1.65, 12, 1.599, 1.601], // leaf
  [0.386, 1.165, 10, 1.622, 1.624], // kick plate
  [0.146, 1.946, 3, 1.630, 1.633], // button face
  [0.202, 1.946, 10, 1.635, 1.639], // bezel stands proud of the button face
  [0.490, 1.005, 10, 1.664, 1.666], // tread lip
  [0.490, 0.927, 1, 1.611, 1.613], // set-back lower step
  [1.800, 1.75, 13, 1.539, 1.541], // painted flank
];
for (const [body, orientation] of [[cab, 1], [car, 1], [cab, -1]]) {
  const mesh = new Mesh(body, material);
  mesh.scale.x = orientation;
  mesh.updateMatrixWorld(true);
  const center = -19.08 + 5 * 1.798;
  for (const side of [-1, 1]) {
    for (const [dx, y, kind, near, far] of samples) {
      ray.set(new Vector3(orientation * (center + dx), y, side * 4), new Vector3(0, 0, -side));
      const [hit] = ray.intersectObject(mesh);
      assert(hit, `missing door surface at ${dx}, ${y} on side ${side}`);
      assert.equal(body.attributes.kind.getX(hit.face.a), kind, `first finish at ${dx}, ${y}`);
      const depth = hit.point.z * side;
      assert(depth > near && depth < far, `depth ${depth} at ${dx}, ${y}`);
    }
  }
}
material.dispose();
for (const geometry of [cab, car, gear]) geometry.dispose();
console.log('Coach and cab: both sides, paired door panes, scale, normals and parallax margins checked');
console.log('Door profiles: front-facing finishes and recess depths checked on both sides and the mirrored cab');
