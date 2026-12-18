import assert from 'node:assert/strict';
import test from 'node:test';
import { leaseWebGLContext } from '../src/utils/webglLifetime.ts';

test('release waits for the next effect on a reused canvas', async () => {
  const canvas = {};
  const lost = [];

  const releaseFirst = leaseWebGLContext(canvas, () => lost.push('first'));
  releaseFirst();
  const releaseSecond = leaseWebGLContext(canvas, () => lost.push('second'));

  await Promise.resolve();
  assert.deepEqual(lost, []);

  releaseSecond();
  releaseSecond();
  await Promise.resolve();
  assert.deepEqual(lost, ['second']);
});

test('switching to a new canvas releases the detached context only', async () => {
  const lost = [];
  const release = leaseWebGLContext({}, () => lost.push('detached'));
  release();
  leaseWebGLContext({}, () => lost.push('visible'));

  await Promise.resolve();
  assert.deepEqual(lost, ['detached']);
});
