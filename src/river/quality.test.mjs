import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { lens } from './lens.js';
import { renderQuality } from './quality.js';

function quality(color = [4, 2], depth = [4, 2]) {
  const gl = {
    RENDERBUFFER: 1, RGBA8: 2, DEPTH_COMPONENT24: 3, SAMPLES: 4,
    getInternalformatParameter(target, format, parameter) {
      assert.equal(target, this.RENDERBUFFER);
      assert.equal(parameter, this.SAMPLES);
      assert.ok(format === this.RGBA8 || format === this.DEPTH_COMPONENT24);
      return Int32Array.from(format === this.RGBA8 ? color : depth);
    },
  };
  return renderQuality(gl);
}

function run(q, fps, seconds) {
  const changes = [];
  for (let frame = 0; frame < fps * seconds; frame++) {
    if (q.sample(1 / fps)) changes.push(q.current);
  }
  return changes;
}

test('ordinary frames, 30 Hz, isolated stalls and a short slowdown keep full quality', () => {
  const q = quality();
  const full = q.current;
  assert.deepEqual(full, { reflection: 1, reflectionStride: 1, samples: 4, scale: 1 });
  assert.deepEqual(run(q, 15, 3), []);
  for (const fps of [30, 60, 120, 29.97]) {
    assert.deepEqual(run(q, fps, 30), []);
    assert.equal(q.sample(0.35), false);
  }
  assert.deepEqual(run(q, 20, 2), []);
  assert.deepEqual(run(q, 60, 8), []);
  assert.equal(q.current, full);
});

test('sustained load changes one pass at a time and restores sharpness first', () => {
  for (const fps of [60, 30]) {
    const q = quality();
    const full = q.current;
    const steps = run(q, 20, 80);
    assert.deepEqual(steps, [
      { reflection: 0.84, reflectionStride: 1, samples: 4, scale: 1 },
      { reflection: 0.72, reflectionStride: 1, samples: 4, scale: 1 },
      { reflection: 0.72, reflectionStride: 1, samples: 2, scale: 1 },
      { reflection: 0.72, reflectionStride: 1, samples: 2, scale: 0.94 },
      { reflection: 0.72, reflectionStride: 1, samples: 2, scale: 0.88 },
      { reflection: 0.5, reflectionStride: 1, samples: 2, scale: 0.88 },
      { reflection: 0.5, reflectionStride: 2, samples: 2, scale: 0.84 },
      { reflection: 0.5, reflectionStride: 2, samples: 0, scale: 0.82 },
      { reflection: 0.5, reflectionStride: 2, samples: 0, scale: 0.76 },
    ]);
    assert.deepEqual(run(q, 27, 30), []);
    assert.deepEqual(run(q, fps, fps === 60 ? 80 : 135), [full, ...steps.slice(0, -1)].reverse());
    assert.equal(q.current, full);
  }
});

test('only sample counts shared by both attachments are used, without a redundant tier', () => {
  for (const [color, depth, samples] of [
    [[4], [4, 2], 4], [[4, 2], [4], 4], [[4], [4], 4], [[4, 2], [2], 2], [[], [], 4],
  ]) {
    const q = quality(color, depth);
    assert.equal(q.current.samples, samples);
    const steps = run(q, 17, 65);
    assert.deepEqual(steps.map(s => s.samples), [...Array(6).fill(samples), 0, 0]);
    assert.deepEqual(steps.map(s => s.reflectionStride), [1, 1, 1, 1, 1, 2, 2, 2]);
    assert.deepEqual(steps.map(s => s.scale), [1, 1, 0.94, 0.88, 0.88, 0.84, 0.82, 0.76]);
  }
});

test('suspension, resize and long frame gaps clear pending changes and restart warmup', () => {
  const q = quality();
  for (const gap of [0, 0.8, 30]) {
    assert.deepEqual(run(q, 20, 5), []);
    if (gap) assert.equal(q.sample(gap), false);
    else q.reset();
  }
  assert.equal(run(q, 20, 6.5).length, 1);
  const reduced = q.current;
  assert.deepEqual(run(q, 60, 6), []);
  q.reset();
  assert.deepEqual(run(q, 60, 7), []);
  assert.equal(q.current, reduced);
  assert.equal(run(q, 60, 2).length, 1);
});

test('a failed recovery delays the next attempt on a 30 Hz display', () => {
  const q = quality();
  const full = q.current;
  const [reduced] = run(q, 20, 6);
  assert.deepEqual(run(q, 30, 14), [full]);
  assert.deepEqual(run(q, 20, 6), [reduced]);
  assert.deepEqual(run(q, 30, 23), []);
  assert.deepEqual(run(q, 30, 4), [full]);
});

test('MSAA changes replace the target and both uniforms, repeated sizes reuse the buffers', () => {
  const camera = new PerspectiveCamera(), scene = new Scene();
  const targets = [];
  let uniforms;
  const post = lens({
    setRenderTarget(target) { targets.push(target); },
    render(object) { if (object !== scene) uniforms = object.material.uniforms; },
  }, { night: { value: 0 } });
  const disposed = [];
  function draw(samples) {
    targets.length = 0;
    post.resize(1201, 801, samples);
    post.render(scene, camera, 1);
    const [image, glow, screen] = targets;
    assert.equal(screen, null);
    assert.equal(image.samples, samples);
    assert.deepEqual([image.width, image.height, glow.width, glow.height], [1201, 801, 301, 201]);
    assert.equal(uniforms.plate.value, image.texture);
    assert.equal(uniforms.depthMap.value, image.depthTexture);
    assert.equal(uniforms.glow.value, glow.texture);
    return [image, glow];
  }
  const [first, glow] = draw(4);
  const track = target => target.addEventListener('dispose', () => disposed.push(target));
  track(first);
  track(glow);
  assert.equal(draw(4)[0], first);
  assert.equal(disposed.length, 0);
  const [second, unchangedGlow] = draw(2);
  track(second);
  assert.notEqual(first, second);
  assert.notEqual(first.depthTexture, second.depthTexture);
  assert.equal(unchangedGlow, glow);
  assert.equal(draw(2)[0], second);
  assert.deepEqual(disposed, [first]);
  const [third] = draw(0);
  track(third);
  assert.equal(draw(0)[0], third);
  assert.deepEqual(disposed, [first, second]);
  const [fourth] = draw(4);
  track(fourth);
  assert.deepEqual(disposed, [first, second, third]);
  post.dispose();
  assert.deepEqual(disposed, [first, second, third, fourth, glow]);
});
