import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Vector3, Vector4 } from 'three';
import { guestGaze } from './expression.js';
import { readCompany } from './company.js';
import { fitNightCast, readNightCast } from './nightCast.js';

function unpack(name) {
  const file = readFileSync(new URL('./cast/' + name + '.bin', import.meta.url));
  return Uint8Array.from(gunzipSync(file)).buffer;
}

const cast = readNightCast(unpack('night'));
const { bind } = readCompany(unpack('company'));

test('deck guests glance and blink independently on the ambient clock, including after a seek', () => {
  const bar = guestGaze('Bar guest'), dancer = guestGaze('Deck guest 7');
  const eyes = new Vector4(), other = new Vector4();
  let blinks = 0, independent = 0, previous = 0;
  for (let frame = 0; frame < 60 * 20; frame++) {
    const time = frame / 60;
    bar(time, 4, eyes);
    dancer(time, 4, other);
    assert.ok(eyes.x >= 0 && eyes.x <= 1);
    assert.ok(Math.abs(eyes.y) <= .27 && Math.abs(eyes.z) <= .13);
    if (eyes.x === 1 && previous < 1) {
      blinks++;
      if (other.x === 0) independent++;
    }
    previous = eyes.x;
  }
  assert.ok(blinks >= 4 && independent >= 2);
  const paused = bar(7.5, 9, eyes).clone();
  bar(102.8, 120, eyes);
  assert.deepEqual(bar(7.5, 9, eyes), paused);
  assert.deepEqual(guestGaze('Bar guest')(7.5, 9, other), paused);
});

test('eye detail fades between four and eight metres and resets on the distant pass', () => {
  const pose = guestGaze('Deck guest 14');
  const eyes = new Vector4();
  const close = pose(11, 16, eyes).clone();
  assert.equal(close.w, 1);
  assert.deepEqual(pose(11, 40, eyes), close.clone().multiplyScalar(.5));
  assert.deepEqual(pose(11, 64, eyes).toArray(), [0, 0, 0, 0]);
  assert.deepEqual(pose(11, 1, eyes), close);
});

test('all eight looks have two valid resolutions with shared normalized skin weights', () => {
  assert.equal(cast.length, 8);
  for (const { levels: [near, far] } of cast) {
    const { position, weights, joints } = near.attributes;
    assert.equal(far.attributes.position, position);
    assert.equal(far.attributes.weights, weights);
    assert(near.index.count > far.index.count);
    for (const mesh of [near, far]) assert(mesh.index.array.every(i => i < position.count));
    assert(joints.array.every(j => j < 20));
    for (let i = 0; i < weights.array.length; i += 4) {
      const w = weights.array;
      assert.equal(w[i] + w[i + 1] + w[i + 2] + w[i + 3], 255);
    }
  }
});

test('fitted arms and legs reach the capture and action rig joints, soles reach the ground', () => {
  const rest = j => new Vector3().fromArray(bind, 3 * j).multiplyScalar(0.0001);
  for (const model of cast) {
    for (const capture of [true, false]) {
      const targets = fitNightCast(model, capture ? bind : null);
      assert.equal(targets.length, 20);
      for (const { joint, fit } of targets) {
        assert(joint >= 0 && joint < (capture ? 42 : 16));
        assert(fit.elements.every(Number.isFinite));
      }
      for (const side of [7, 14]) {
        for (const [k, length] of [[0, 0.32], [1, 0.264], [3, 0.448], [4, 0.434]]) {
          const i = side + k;
          const { joint, fit } = targets[i];
          const start = model.bones[i].clone().applyMatrix4(fit);
          const end = model.bones[i + 1].clone().applyMatrix4(fit);
          assert(start.distanceTo(capture ? rest(joint) : new Vector3()) < 1e-6);
          assert(end.distanceTo(capture ? rest(joint + 1) : new Vector3(0, -length, 0)) < 1e-6);
        }
        const sole = model.bones[side + 5].clone().setY(model.sole).applyMatrix4(targets[side + 5].fit);
        assert(Math.abs(sole.y + (capture ? 0 : 0.084)) < 1e-6);
      }
    }
  }
});
