import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene } from 'three';
import { createCity } from './city.js';

function buildTestCity() {
  const scene = new Scene();
  const previousDocument = globalThis.document;
  const context = { save() {}, restore() {}, translate() {}, fillRect() {} };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    return { scene, city: createCity(scene, {}) };
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

test('the waterfront shares one ground mesh, atlas and anchored light layer', () => {
  const { scene, city } = buildTestCity();
  try {
    assert.equal(scene.children.length, 2);
    const [mesh, lights] = scene.children;
    assert.ok(mesh.isMesh && lights.isPoints);
    assert.equal(mesh.material.uniforms.facades.value, lights.material.uniforms.facades.value);
    const { info, station, normal, position, uv } = mesh.geometry.attributes;
    const byBank = new Map([[-1, new Set()], [1, new Set()]]);
    const contactPatches = [];
    for (let i = 0; i < position.count; i++) {
      const mode = info.getX(i);
      if (mode === 4 && normal.getY(i) > 0) {
        assert.equal(station.getX(i), -20000, 'continuous stone at the quay');
        assert.ok(Math.abs(position.getY(i) + 5.84) < 1e-5);
      }
      if (mode === 6 || mode === 7) {
        assert.ok(Math.abs(position.getX(i) - station.getX(i)) < 56);
        assert.ok(Math.abs(position.getZ(i)) > 170);
        byBank.get(Math.sign(position.getZ(i))).add(mode);
      }
      if (mode === 6) {
        assert.equal(normal.getY(i), 1);
        assert.ok(position.getY(i) > -5.84 && position.getY(i) < -5.73);
        assert.equal(Math.abs(uv.getX(i)), 1);
        assert.equal(Math.abs(uv.getY(i)), 1);
        if (uv.getX(i) === -1 && uv.getY(i) === 1) {
          contactPatches.push({
            left: position.getX(i), right: position.getX(i + 1),
            near: position.getZ(i + 2), far: position.getZ(i),
            y: position.getY(i),
          });
        }
      }
    }
    for (const modes of byBank.values()) assert.deepEqual([...modes].sort(), [6, 7]);
    for (const [i, a] of contactPatches.entries()) {
      for (const b of contactPatches.slice(i + 1)) {
        if (a.y !== b.y || a.near >= b.far || b.near >= a.far) continue;
        for (const shift of [-1664, 0, 1664]) {
          assert.ok(a.left >= b.right + shift || b.left + shift >= a.right,
            'coplanar contact patches must stay inside their lots, including the wrap');
        }
      }
    }
    const indices = mesh.geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const lot = station.getX(indices[i]);
      assert.equal(station.getX(indices[i + 1]), lot);
      assert.equal(station.getX(indices[i + 2]), lot);
    }
  } finally {
    city.dispose();
  }
  assert.equal(scene.children.length, 0);
});

test('facade triangles sample their own upright canvas tiles after the upload flip', () => {
  const { scene, city } = buildTestCity();
  try {
    const [mesh] = scene.children;
    const texture = mesh.material.uniforms.facades.value;
    const { width, height } = texture.image;
    assert.equal(texture.flipY, true);
    const { info, position, station, uv } = mesh.geometry.attributes;
    const indices = mesh.geometry.index.array;
    const towerColumns = new Map([[8, 0], [461, 3]]);
    const sampled = new Set();
    const tile = (texel) => Math.floor(texel / 512);

    for (let i = 0; i < indices.length; i += 3) {
      const start = indices[i];
      const mode = info.getX(start);
      const tower = mode === 3 && info.getZ(start) > 0;
      if (mode !== 1 && mode !== 7 && !tower) continue;

      const lot = station.getX(start);
      const kind = tower ? `tower ${lot}` : mode === 1 ? 'inland' : 'frontage';
      sampled.add(kind);
      let firstTile;
      let low = start;
      let high = start;
      for (let j = i; j < i + 3; j++) {
        const index = indices[j];
        const x = uv.getX(index) * width - 0.5;
        const gpuY = uv.getY(index) * height - 0.5;
        // Use the entire bilinear footprint at mip level zero, in source
        // canvas texels. Uploading with flipY reverses the texel indices.
        const left = tile(Math.floor(x));
        const top = tile(height - 1 - Math.ceil(gpuY));
        assert.equal(tile(Math.ceil(x)), left, `${kind} crosses a tile column`);
        assert.equal(tile(height - 1 - Math.floor(gpuY)), top, `${kind} crosses a tile row`);
        if (mode === 1) assert.ok(top >= 0 && top < 3, `inland samples canvas row ${top}`);
        else assert.equal(top, 3, `${kind} samples canvas row ${top}`);
        if (tower) assert.equal(left, towerColumns.get(lot), `${kind} samples canvas column ${left}`);
        assert.ok(left >= 0 && left < 4);
        const currentTile = top * 4 + left;
        firstTile ??= currentTile;
        assert.equal(currentTile, firstTile, `${kind} straddles two tiles`);

        if (position.getY(index) < position.getY(low)) low = index;
        if (position.getY(index) > position.getY(high)) high = index;
      }
      if (position.getY(high) > position.getY(low)) {
        const canvasY = (index) => height * (1 - uv.getY(index));
        assert.ok(canvasY(high) < canvasY(low), `${kind} has upside-down floors`);
      }
    }

    assert.deepEqual(sampled, new Set(['inland', 'frontage', 'tower 8', 'tower 461']));
  } finally {
    city.dispose();
  }
});
