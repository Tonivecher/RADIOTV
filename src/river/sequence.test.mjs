import assert from 'node:assert/strict';
import { sequence, shot, GAP } from './travelling.js';
import { illumination, DAY_SECONDS } from './illumination.js';
assert.equal(GAP, 7);
for (const ratio of [0.39, 0.462, 0.84, 1, 1.33, 1.6, 1.78, 2.38]) {
  const len = 141.75,
    a = shot(ratio, len),
    cycle = sequence(len);
  let t = 0;
  const first = cycle(t, ratio);
  for (let i = 0; i < 9; i++) {
    const exit = t + a.clear - (i ? 0 : first.age);
    const end = cycle(exit - 0.0001, ratio);
    assert.equal(end.index, i % 3);
    assert(end.visible);
    const left = cycle(exit + 0.0001, ratio);
    assert(!left.visible);
    const pause = cycle(exit + 2, ratio);
    assert.deepEqual(pause, cycle(exit + 2, ratio));
    assert(!cycle(exit + 6.9999, ratio).visible);
    t = exit + 7;
    const next = cycle(t + 0.0001, ratio);
    assert(next.visible);
    assert.equal(next.index, (i + 1) % 3);
    assert(Math.abs(next.age - 0.0001) < 1e-6);
    assert(next.cameraX - next.trainX > 230);
    const side = cycle(t + 7.86, ratio);
    assert(Math.hypot(side.cameraX - side.trainX, side.cameraZ) < 48);
  }
  console.log(
    ratio,
    'gap',
    GAP,
    '9 passes + pauses checked; first tail clears at',
    (a.clear - first.age).toFixed(3)
  );
}

// Follow the projection through multiple cycles and both rendering-origin seams.
for (const aspect of [0.39, 0.462, 0.84, 1, 1.33, 1.6, 1.78, 2.38]) {
  const len = 141.75,
    view = shot(aspect, len),
    cycle = sequence(len);
  let prior = cycle(0, aspect),
    lastSpeed,
    slow = Infinity,
    fast = 0,
    peakYaw = 0,
    passages = 0;
  const fps = 60;
  for (let i = 1; i <= 360 * fps; i++) {
    const now = cycle(i / fps, aspect);
    const v = (now.cameraX - prior.cameraX) * fps;
    slow = Math.min(v, slow);
    fast = Math.max(v, fast);
    assert(v > 3.32 && v < 24.71, 'dolly must always travel forward at a gentle speed');
    if (lastSpeed !== undefined)
      assert(Math.abs(v - lastSpeed) * fps < 10.9, 'sudden change of camera velocity');
    lastSpeed = v;
    peakYaw = Math.max(peakYaw, Math.abs(now.angle - prior.angle) * fps);
    assert(Math.abs(now.roll) < 0.0025);
    assert(Math.abs(now.horizon - prior.horizon) * fps < 0.011);
    if (prior.visible && now.visible)
      assert(Math.abs((now.trainX - prior.trainX) * fps - now.speed) < 1e-6);
    if (!prior.visible && now.visible) passages++;
    if (now.visible && now.age <= 7.04) {
      const u = 0.5 - Math.tan(Math.atan2(now.cameraX - now.trainX, now.cameraZ) - now.angle) / view.k;
      assert(u > 0.09 && u < 0.82, 'approaching cab should stay in the shot');
    }
    prior = now;
  }
  assert(peakYaw < 0.094 && passages >= 18);
  console.log(
    '360 s',
    aspect,
    'tracking range',
    slow.toFixed(2),
    fast.toFixed(2),
    'peak pan',
    ((peakYaw * 180) / Math.PI).toFixed(2),
    'deg/s'
  );
}
const hold = sequence(141.75);
const start = hold(0, 1.6, 0, 0),
  later = hold(0, 1.6, 0, 3.8);
assert(start.visible && later.visible);
assert.equal(later.trainX, start.trainX);
assert.equal(later.age, start.age);
assert.notEqual(later.eye, start.eye);
assert.notEqual(later.roll, start.roll);
assert.deepEqual(hold(0, 1.6, 0, 3.8), later);

// Compare the complete lighting rig across a wrap and across a pause.
// Time continues for the city and the river when only the sky is paused.
const { u, advance } = illumination(0);
const frame = (time, solar, channel = 0) => {
  advance(0.1, time, channel, 0, solar);
  return ['solar', 'moon', 'sun', 'warm', 'zenith', 'haze']
    .flatMap((k) => u[k].value.toArray())
    .concat(u.night.value, u.lamps.value);
};
assert.equal(DAY_SECONDS, 120);
assert.deepEqual(frame(0, 0), frame(DAY_SECONDS, DAY_SECONDS));
const midnight = DAY_SECONDS / 4;
const dark = frame(midnight, midnight);
assert.equal(u.night.value, 1);
assert.deepEqual(frame(175, midnight), dark);
assert.equal(u.time.value, 175);
frame(175, midnight, 1);
assert.deepEqual(u.solar.value.toArray(), dark.slice(0, 3));
frame(175, DAY_SECONDS * 0.75);
assert.equal(u.night.value, 0);
assert.equal(u.lamps.value, 0);
let previous = frame(0, 0);
for (let i = 1; i <= 4800; i++) {
  const t = (i * DAY_SECONDS) / 4800;
  const current = frame(t, t);
  assert(current.every((n, j) => Number.isFinite(n) && Math.abs(previous[j] - n) < 0.035));
  previous = current;
}
console.log('Daylight: 4800 continuous steps, independent pause, channel change and wrap verified');
