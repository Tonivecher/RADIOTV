import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as T from 'three';

const steel = new URL('./steel.jpg', import.meta.url).href;
const hook = registerHooks({
  load(url, context, next) {
    if (url === steel) return { format: 'module', source: 'export default "steel.jpg";', shortCircuit: true };
    return next(url, context);
  },
});
const { createBridge } = await import('./viaduct.js');
hook.deregister();

function setup(t) {
  const texture = new T.Texture();
  t.mock.method(T.TextureLoader.prototype, 'load', () => texture);
  const scene = new T.Scene();
  const bridge = createBridge(scene, {}, () => {});
  t.after(() => bridge.dispose());
  return { bridge, parts: scene.children };
}

const offsets = [
  Array.from({ length: 10 }, (_, j) => j - 4),
  [...Array.from({ length: 31 }, (_, j) => -5 - j), ...Array.from({ length: 31 }, (_, j) => 6 + j)],
];

function cameraspace(camera) {
  camera.updateMatrixWorld(true);
  return new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
}

function submitted(mesh) {
  const matrix = new T.Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix);
    const x = matrix.elements[12];
    assert.deepEqual(matrix.elements, new T.Matrix4().makeTranslation(x, 0, 0).elements);
    return x;
  });
}

function expectSelection(parts, frustum, anchor) {
  return parts.map((mesh, i) => {
    const expected = offsets[i].map(index => (anchor + index) * 32).filter(x =>
      frustum.intersectsBox(mesh.geometry.boundingBox.clone().translate(new T.Vector3(x, 0, 0)))
    );
    assert.equal(mesh.intersectsFrustum(frustum), expected.length > 0);
    assert.deepEqual(submitted(mesh), expected);
    return expected;
  });
}

test('bridge culls per camera, restores empty batches, and keeps full-batch sort bounds', t => {
  const { bridge, parts } = setup(t);
  const camera = new T.PerspectiveCamera(47, 390 / 844, 0.9, 500);
  bridge.update(-2, 14, 8, .22);
  camera.position.set(-2, 7, 42);
  camera.lookAt(160, 4, 0);
  camera.setViewOffset(390, 844, 40, -95, 390, 844);
  const main = cameraspace(camera);

  const mirrorCamera = new T.PerspectiveCamera(47, 1440 / 900, 0.9, 500);
  mirrorCamera.position.set(-2, -24, 42);
  mirrorCamera.lookAt(-180, 6, 0);
  mirrorCamera.setViewOffset(1440, 900, -60, 110, 1440, 900);
  const mirror = cameraspace(mirrorCamera);
  const north = camera.position.clone().add(new T.Vector3(0, 0, 1));
  camera.lookAt(north);
  const empty = cameraspace(camera);
  assert.deepEqual(expectSelection(parts, empty, -1), [[], []]);

  for (const [i, mesh] of parts.entries()) {
    const full = new T.InstancedMesh(mesh.geometry, mesh.material, offsets[i].length);
    offsets[i].forEach((index, j) => full.setMatrixAt(j, new T.Matrix4().makeTranslation((index - 1) * 32, 0, 0)));
    full.computeBoundingSphere();
    assert.deepEqual(mesh.boundingSphere, full.boundingSphere);
    full.dispose();
  }

  const mainSpans = expectSelection(parts, main, -1);
  const mirrorSpans = expectSelection(parts, mirror, -1);
  assert.notDeepEqual(mainSpans, mirrorSpans);
  assert.ok(mainSpans.flat().length > 0 && mirrorSpans.flat().length > 0);
  expectSelection(parts, empty, -1);
  expectSelection(parts, mirror, -1);
  expectSelection(parts, main, -1);
  const versions = parts.map(mesh => mesh.instanceMatrix.version);
  expectSelection(parts, main, -1);
  assert.deepEqual(parts.map(mesh => mesh.instanceMatrix.version), versions);
});

test('bridge preserves index order and detail across anchor edges and rebasing in either direction', t => {
  const { bridge, parts } = setup(t);
  const camera = new T.OrthographicCamera(-2000, 2000, 40, -40, 1, 200);
  const positions = [0, -0.001, -32, -32.001, -32, 32, 31.999, 32, 1599.99, -1600, 1599.99];
  for (const x of positions) {
    bridge.update(x, x + 5, 12, 0);
    camera.position.set(x, 0, 60);
    camera.lookAt(x, 0, 0);
    const anchor = Math.floor(x / 32);
    const visible = expectSelection(parts, cameraspace(camera), anchor);
    assert.deepEqual(visible.map(xs => xs.length), [10, 62]);
    assert.deepEqual(parts[0].material.uniforms.consist.value.toArray(), [x + 5 - 12, x + 5]);
  }
});

test('bridge keeps overhanging wires at the clip edge and honors a tilted clip plane', t => {
  const { bridge, parts } = setup(t);
  bridge.update(0, 0, 0, 0);
  const camera = new T.OrthographicCamera(0, 16, 11, 6, 1, 20);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);
  const [detail, distant] = parts;
  for (const mesh of parts) {
    const { max, min } = mesh.geometry.boundingBox;
    assert.ok(max.x > 16 && min.x < -16 && max.y > 9);
  }
  camera.left = 16.001;
  camera.right = 16.003;
  camera.updateProjectionMatrix();
  assert.ok(expectSelection(parts, cameraspace(camera), 0)[0].includes(0));

  const main = new T.PerspectiveCamera(55, 1.6, 0.9, 400);
  main.position.set(0, 8, 24);
  main.lookAt(64, 0, 0);
  const frustum = cameraspace(main);
  const clipped = frustum.clone();
  clipped.planes[5].setComponents(1, .6, 0, -64).normalize();
  const before = expectSelection(parts, frustum, 0);
  const after = expectSelection(parts, clipped, 0);
  assert.ok(after.flat().length < before.flat().length);
  assert.ok(after.flat().length > 0);
  assert.equal(detail.instanceMatrix.count, 10);
  assert.equal(distant.instanceMatrix.count, 62);
});
