import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { buildLiner } from './linerModel.js';
import { harbourTraffic } from './traffic.js';
import { shipContourTexture, shipSurface, shipWash, shipWaterlines } from './shipWater.js';
import { illumination } from './illumination.js';

test('both arms of the outgoing wave start tangent to the rendered waterlines', () => {
  const line = shipSurface.split('\n').find(s => s.includes('const vec3 hullShoulders'));
  const shoulders = [...line.matchAll(/vec3\(([^)]+)\)/g)].map(m => m[1].split(',').map(Number));
  const sections = shipWaterlines();
  assert.equal(shoulders.length, sections.length);
  for (const [i, points] of sections.entries()) {
    const [x, z, spread] = shoulders[i];
    const at = along => z + spread * (x - along);
    assert.ok(x > 0 && z > 0 && spread > 0);
    assert.ok(at(0) > Math.max(...points.map(p => Math.abs(p[1]))) + 1, 'clear of the beam');
    for (const side of [-1, 1]) {
      const gaps = points.map(([px, pz]) => at(px) - side * pz);
      assert.ok(Math.abs(Math.min(...gaps)) < 1e-5, 'supporting line for hull ' + i);
      assert.ok(points.some(([px, pz]) => Math.hypot(x - px, z - side * pz) < 1e-5));
    }
  }
  assert.match(shipSurface, /height\+=shoulderWave\([^;]+\)\.x/);
  assert.match(shipWash, /wing=shoulderWave\(/);
  assert.match(shipWash, /ripple-=[^;]*wing\.y[^;]*ship\.z/);
  assert.match(shipWash, /ridge=max\(0\.,wing\.x\)/);
});

test('hull coordinates and every foam layer stay in phase across a 3200 m rebase', () => {
  const rates = [...shipWash.matchAll(/stream\*([\d.]+)/g)].map(m => Number(m[1]));
  assert.equal(new Set(rates).size, 3, 'patches, cells and grains');
  const { u } = illumination(0);
  const traffic = harbourTraffic(new T.Scene(), u);
  try {
    u.time.value = 123.25;
    const state = { cameraX: 1600, number: 1 };
    traffic.update(state);
    const probes = traffic.wakes.map(({ x, z }) => x - z * 34.75);
    const sample = origin => {
      u.origin.value = origin;
      traffic.update(state);
      return traffic.wakes.map(({ x, z: direction }, i) => {
        const point = probes[i] - origin;
        const local = (point - x) * direction;
        const phase = rates.map(rate => T.MathUtils.euclideanModulo(point * direction * rate, 1));
        return [local, ...phase];
      });
    };
    const before = sample(0);
    assert.deepEqual(traffic.wakes.map(w => w.z), [-1, 1]);
    const after = sample(3200);
    assert.deepEqual(sample(3200), after, 'no drift at identical time');
    for (const [i, coords] of before.entries()) {
      assert.equal(coords[0], -34.75);
      coords.forEach((v, j) => assert.ok(Math.abs(v - after[i][j]) < 1e-9));
    }
  } finally {
    traffic.dispose();
  }
});

test('ship contours track the rendered hull at the rest waterline', () => {
  const scene = new T.Scene();
  const traffic = harbourTraffic(scene, illumination(0).u);
  const [outer, detail] = buildLiner();
  const meshes = ['Night ferry', 'Launch'].map(name => scene.getObjectByName(name));
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide });
  meshes.push(new T.Mesh(outer, material));
  const texture = shipContourTexture();
  const { data, width, height } = texture.image;
  const rows = height / 3;
  const ray = new T.Raycaster();
  try {
    for (const [i, points] of shipWaterlines().entries()) {
      const beam = Math.max(...points.map(p => Math.abs(p[1])));
      const aft = Math.min(...points.map(p => p[0])), bow = Math.max(...points.map(p => p[0]));
      const ds = (bow - aft + 14) / width, dz = (beam + 7) / rows;
      const sample = (x, z) => {
        const col = Math.round((x - aft + 7) / ds - 0.5);
        const row = Math.round(z / dz - 0.5);
        const offset = ((i * rows + row) * width + col) * 4;
        return Array.from(data.subarray(offset, offset + 3));
      };
      for (const x of [aft + 1.4, -1, bow * 0.59, bow - 0.85]) {
        ray.set(new T.Vector3(x, 0, 15), new T.Vector3(0, 0, -1));
        const hit = ray.intersectObject(meshes[i], false)[0];
        assert.ok(hit, `hull ${i} at x=${x}`);
        const z = hit.point.z;
        const [surface, , outward] = sample(x, z);
        assert.ok(Math.abs(surface / 255 * 10 - 3) < 0.39, `outline ${i} at x=${x}`);
        assert.ok(outward > 140, `normal ${i} at x=${x}`);
        assert.ok(sample(x, z + 0.6)[0] > surface);
        assert.ok(sample(x, z - 0.6)[0] < surface);
      }
    }
  } finally {
    traffic.dispose();
    texture.dispose();
    outer.dispose();
    detail.dispose();
    material.dispose();
  }
});
