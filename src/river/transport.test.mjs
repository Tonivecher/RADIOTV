import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { illumination } from './illumination.js';
import { buildLiner } from './linerModel.js';
import { harbourTraffic } from './traffic.js';

function assertUprightPanes(geometry, kinds) {
  const { position, kind, normal, uv, base } = geometry.attributes;
  const indices = geometry.index.array;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    n = new T.Vector3();
  const checked = new Set();
  for (let i = 0; i < indices.length; i += 3) {
    const [j, k, l] = indices.subarray(i, i + 3);
    const type = kind.getX(j);
    if (!kinds.includes(type)) continue;
    checked.add(type);
    const triangle = [j, k, l];
    const head = triangle.find((vertex) => uv.getY(vertex) === 1);
    const sill = triangle.find((vertex) => uv.getY(vertex) === 0);
    assert.ok(position.getY(head) > position.getY(sill), 'pane ceiling is above the sill');
    a.fromBufferAttribute(position, j);
    b.fromBufferAttribute(position, k).sub(a);
    c.fromBufferAttribute(position, l).sub(a);
    n.fromBufferAttribute(normal, j);
    assert.ok(b.cross(c).dot(n) > 0, 'pane winding matches its outward normal');
    assert.equal(base.getX(j), base.getX(k), 'lighting is uniform within each pane');
    assert.equal(base.getX(j), base.getX(l));
  }
  assert.deepEqual(
    [...checked].sort((a, b) => a - b),
    kinds
  );
}

test('liner panes face outward and both sides of the hull have open recesses', () => {
  const [outer, detail] = buildLiner();
  const material = new T.MeshBasicMaterial();
  try {
    assertUprightPanes(outer, [3, 14]);
    assert.ok(outer.attributes.normal.array.every(Number.isFinite));
    const { position, kind, normal } = outer.attributes;
    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3(),
      n = new T.Vector3();
    const indices = outer.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const [j, k, l] = indices.subarray(i, i + 3);
      a.fromBufferAttribute(position, j);
      b.fromBufferAttribute(position, k).sub(a);
      c.fromBufferAttribute(position, l).sub(a);
      b.cross(c);
      assert.ok(b.lengthSq() > 0, 'outer hull has no collapsed triangles');
      if (kind.getX(j) === 13) {
        n.fromBufferAttribute(normal, j);
        assert.ok(b.dot(n) > 0, 'wet hull skin faces outward');
      }
    }
    const mesh = new T.Mesh(outer, material);
    const ray = new T.Raycaster();
    for (const side of [-1, 1]) {
      for (const [x, y, kind, inset] of [
        [-30.25, 2.85, 14, 0.21],
        [-30.25 + 23 * 2.105, 2.85, 14, 0.21],
        [-29, 1.515, 15, 0.136],
      ]) {
        ray.set(new T.Vector3(x, y, side * 12), new T.Vector3(0, 0, -side));
        const first = ray.intersectObject(mesh)[0];
        assert.equal(outer.attributes.kind.getX(first.face.a), kind);
        const shell = T.MathUtils.lerp(8.72, 9.79, (y - 1.01) / 3.09);
        assert.ok(Math.abs(Math.abs(first.point.z) - (shell - inset)) < 1e-5);
      }
    }
  } finally {
    outer.dispose();
    detail.dispose();
    material.dispose();
  }
});

test('all hull cabins have one light state, continuous pane UVs and closed recesses', () => {
  const [outer, detail] = buildLiner();
  const material = new T.MeshBasicMaterial();
  try {
    const { position, normal, kind, uv, cabinId } = outer.attributes;
    const panes = new Map();
    let bowVertices = 0;
    for (let i = 0; i < position.count; i++) {
      const id = cabinId.getX(i);
      const type = kind.getX(i);
      if (id === 0) {
        assert.notEqual(type, 14);
        if (type === 15) {
          assert.ok(position.getY(i) > 2.5, 'only the separate bow portholes use the legacy state');
          bowVertices++;
        }
        continue;
      }
      assert.ok(type === 14 || type === 15);
      if (!panes.has(id)) panes.set(id, []);
      panes.get(id).push(i);
    }
    assert.ok(bowVertices > 0);
    assert.equal(panes.size, 80);

    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3();
    const indices = outer.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const [j, k, l] = indices.subarray(i, i + 3);
      const id = cabinId.getX(j);
      assert.equal(cabinId.getX(k), id);
      assert.equal(cabinId.getX(l), id);
      const type = kind.getX(j);
      if (!id && type !== 16 && type !== 17) continue;
      a.fromBufferAttribute(position, j);
      b.fromBufferAttribute(position, k).sub(a);
      c.fromBufferAttribute(position, l).sub(a);
      b.cross(c);
      for (const vertex of [j, k, l]) {
        n.fromBufferAttribute(normal, vertex);
        assert.ok(b.dot(n) > 0, 'glass, metal and seal normals match the winding');
        assert.ok(Math.abs(n.lengthSq() - 1) < 1e-6);
      }
    }

    const mesh = new T.Mesh(outer, material);
    const ray = new T.Raycaster();
    const seen = new Set();
    const trace = (x, y, side) => {
      ray.set(new T.Vector3(x, y, side * 12), new T.Vector3(0, 0, -side));
      return ray.intersectObject(mesh)[0];
    };
    const beam = (y) => T.MathUtils.lerp(8.72, 9.79, (y - 1.01) / 3.09);
    for (const side of [-1, 1]) for (const round of [true, false]) {
      const [start, step, y, count, rx, ry, depth, type] = round
        ? [-29, 3.06, 1.515, 16, 0.219, 0.208, 0.136, 15]
        : [-30.25, 2.105, 2.85, 24, 0.735, 0.349, 0.21, 14];
      for (let i = 0; i < count; i++) {
        const x = start + step * i;
        const hit = trace(x, y, side);
        const id = cabinId.getX(hit.face.a);
        assert.ok(panes.has(id) && !seen.has(id));
        seen.add(id);
        assert.equal(kind.getX(hit.face.a), type);
        assert.ok(Math.abs(hit.point.z - side * (beam(y) - depth)) < 1e-5);
        const vertices = panes.get(id);
        assert.equal(vertices.length, round ? 65 : 4);
        const points = new Set();
        for (const j of vertices) {
          a.fromBufferAttribute(position, j);
          const u = (a.x - x) / rx, v = (a.y - y) / ry;
          assert.ok(Math.abs(a.z - side * (beam(a.y) - depth)) < 1e-5);
          assert.ok(side * normal.getZ(j) > 0.9);
          assert.ok(Math.abs(uv.getX(j) - (0.5 + side * u * 0.5)) < 1e-5);
          assert.ok(Math.abs(uv.getY(j) - (0.5 + v * 0.5)) < 1e-5);
          points.add(a.toArray().join(','));
        }
        assert.equal(points.size, vertices.length, 'adjacent sectors share indexed vertices');
        if (!round) continue;
        for (const [radius, expected] of [[0.209, 15], [0.225, 17], [0.249, 16], [0.287, 13]]) {
          const insetHit = trace(x + radius, y + 0.009, side);
          assert.equal(kind.getX(insetHit.face.a), expected, 'glass meets seal, metal and hull skin');
        }
      }
    }
    assert.equal(seen.size, panes.size);
    assert.deepEqual(outer.groups, []);
  } finally {
    outer.dispose();
    detail.dispose();
    material.dispose();
  }
});

test('passing boat glazing and rebased wakes retain their contracts', () => {
  const scene = new T.Scene();
  const { u } = illumination(0);
  const traffic = harbourTraffic(scene, u);
  const ferry = scene.getObjectByName('Night ferry'),
    launch = scene.getObjectByName('Launch');
  const aircraft = scene.getObjectByName('River helicopter');
  const resources = new Set(),
    disposed = new Set();
  scene.traverse(({ geometry, material }) => {
    if (geometry) resources.add(geometry);
    if (material) resources.add(material);
  });
  for (const resource of resources)
    resource.addEventListener('dispose', () => disposed.add(resource));
  try {
    for (const boat of [ferry, launch]) {
      assertUprightPanes(boat.geometry, [1, 7]);
      assert.ok(boat.geometry.attributes.normal.array.every(Number.isFinite));
    }
    // With the fixed airframe, the upper and lower portions of each
    // strut must reach the fuselage and the skid, on port and starboard.
    const ray = new T.Raycaster();
    for (const side of [-1, 1])
      for (const x of [-1.46, 1.64]) {
        for (const [y, z] of [
          [-0.85, 0.8],
          [-1.35, 1.008],
          [-1.875, 1.224],
        ]) {
          ray.set(new T.Vector3(x + 0.24, y, side * z), new T.Vector3(-1, 0, 0));
          ray.far = 0.37;
          assert.ok(
            ray.intersectObject(aircraft, false).length,
            'strut reaches its mounting point'
          );
        }
      }
    const s = { cameraX: 410, number: 2, age: 48, flyby: 50, speed: 42, trainX: 420 };
    u.time.value = 49;
    traffic.update(s);
    assert.ok(aircraft.visible);
    const positions = [ferry, launch, aircraft].map((o) => o.position.x);
    assert.deepEqual(
      traffic.wakes.map((w) => w.toArray().slice(1)),
      [
        [57, -1, 23],
        [-43, 1, 14],
      ]
    );
    u.origin.value = 3200;
    traffic.update(s);
    assert.deepEqual(
      [ferry, launch, aircraft].map((o) => o.position.x),
      positions.map((x) => x - 3200)
    );
    assert.deepEqual(
      traffic.wakes.map((w) => w.x),
      [ferry.position.x, launch.position.x]
    );
    const blades = aircraft.children.map((o) => o.rotation.y);
    u.time.value++;
    traffic.update(s);
    assert.ok(aircraft.children.every((o, i) => o.rotation.y !== blades[i]));
  } finally {
    traffic.dispose();
  }
  assert.equal(scene.children.length, 0);
  assert.deepEqual(disposed, resources);
});
