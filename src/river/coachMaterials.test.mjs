import assert from 'node:assert/strict';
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
for (const geometry of [cab, car, gear]) geometry.dispose();
console.log('Coach and cab: both sides, paired door panes, scale, normals and parallax margins checked');
