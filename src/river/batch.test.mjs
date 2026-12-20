import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { Batch } from './coach.js';
import { shipQuad } from './linerModel.js';

test('Batch mirrors procedural and transformed vertices in order after growing', () => {
  const batch = new Batch();
  const plane = new T.PlaneGeometry(1, 1, 15, 5).toNonIndexed();
  const box = new T.BoxGeometry();
  const offset = new T.Vector3(1, -2, 4);
  const angles = new T.Euler(0.3, -0.5, 0.1);
  const scale = new T.Vector3(2, 1, 3);
  const matrix = new T.Matrix4().compose(offset, new T.Quaternion().setFromEuler(angles), scale);
  const normalMatrix = new T.Matrix3().getNormalMatrix(matrix);
  try {
    batch.box(0, 0, 0, 1, 1, 1, 0xffffff);
    const mark = batch.mark();
    const [first, element] = mark;
    batch.add(plane, ...offset, ...scale, 0x9a57fe, 7, [angles.x, angles.y, angles.z], 9);
    const pane = batch.kind.length;
    shipQuad(batch, [[-2, 1, 3], [-1, 1, 3], [-1, 0, 3], [-2, 0, 3]], 0xffc040, 14);
    batch.uv.array[pane * 2 + 1] = 0.375;
    const [end, last] = batch.mark();
    batch.opposite(mark);
    const geometry = batch.geometry();
    const snapshot = batch.geometry();
    try {
      const { position, normal, base, kind, uv } = geometry.attributes;
      const { position: sourcePosition, normal: sourceNormal, uv: sourceUV } = plane.attributes;
      const expected = new T.Vector3().fromBufferAttribute(sourcePosition, 0).applyMatrix4(matrix);
      const expectedNormal = new T.Vector3().fromBufferAttribute(sourceNormal, 0).applyNormalMatrix(normalMatrix);
      assert.deepEqual([...position.array.subarray(first * 3, first * 3 + 3)], [...Float32Array.from(expected)]);
      assert.deepEqual([...normal.array.subarray(first * 3, first * 3 + 3)], [...Float32Array.from(expectedNormal)]);
      assert.deepEqual([...base.array.subarray(first * 3, first * 3 + 3)], [...Float32Array.of(154 / 255, 87 / 255, 254 / 255)]);
      assert.deepEqual([...uv.array.subarray(first * 2, first * 2 + 2)], [...Float32Array.of(
        (1 + 0.018 + 0.964 * sourceUV.getX(0)) / 4,
        1 - (2 + 0.02 + 0.96 * (1 - sourceUV.getY(0))) / 4
      )]);
      assert.equal(first, box.attributes.position.count);
      assert.equal(kind.getX(first), 7);
      assert.equal(kind.getX(pane), 14);
      assert.equal(uv.getY(pane), 0.375);
      assert.equal(position.count, end + (end - first));
      for (let i = first, j = end; i < end; i++, j++) {
        assert.equal(position.getX(j), position.getX(i));
        assert.equal(position.getY(j), position.getY(i));
        assert.equal(position.getZ(j), -position.getZ(i));
        assert.equal(normal.getZ(j), -normal.getZ(i));
        assert.equal(kind.getX(j), kind.getX(i));
        assert.equal(uv.getY(j), uv.getY(i));
      }
      const indices = geometry.index.array;
      assert.deepEqual([...indices.subarray(element, element + 3)], [first, first + 1, first + 2]);
      for (let i = element, j = last; i < last; i += 3, j += 3) {
        const shift = end - first;
        assert.deepEqual([...indices.subarray(j, j + 3)], [indices[i] + shift, indices[i + 2] + shift, indices[i + 1] + shift]);
      }
      position.setX(first, -999);
      assert.equal(snapshot.attributes.position.getX(first), Math.fround(expected.x));
      assert.equal(new Batch().pos.length, 0);
    } finally {
      geometry.dispose();
      snapshot.dispose();
    }
  } finally {
    plane.dispose();
    box.dispose();
  }
});

test('Batch switches index width at the WebGL restart index', () => {
  const batch = new Batch();
  batch.pos.reserve(65536 * 3);
  batch.index.push(0, 1, 65534);
  const narrow = batch.geometry();
  batch.index.array[2] = 65535;
  const wide = batch.geometry();
  try {
    assert.ok(narrow.index.array instanceof Uint16Array);
    assert.ok(wide.index.array instanceof Uint32Array);
    assert.equal(narrow.index.array[2], 65534);
    assert.equal(wide.index.array[2], 65535);
  } finally {
    narrow.dispose();
    wide.dispose();
  }
});
