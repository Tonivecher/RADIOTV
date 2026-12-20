import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { buildLiner } from './linerModel.js';
import { harbourTraffic } from './traffic.js';
import { shipContourTexture, shipWaterlines } from './shipWater.js';
import { illumination } from './illumination.js';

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
