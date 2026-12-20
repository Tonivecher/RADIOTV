import assert from 'node:assert/strict';
import test from 'node:test';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { boothX, floorHeight } from './booth.js';
import { followBooth, LAP, sequence } from './travelling.js';
import { departure, voyage } from './voyage.js';

const fps = 60;
const laps = 3;
const quantile = (values, fraction) =>
  values.sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)];

for (const [width, height, medianSize, upperSize] of [
  [390, 844, 0.135, 0.148],
  [360, 900, 0.116, 0.127],
  [1440, 900, 0.29, 0.295],
]) {
  test(`roof portraits retain headroom, shoe clearance and frontal time at ${width}×${height}`, () => {
    const run = sequence(21);
    const aspect = width / height;
    const portrait = 1 - MathUtils.smoothstep(aspect, 0.5, 1.06);
    const camera = new PerspectiveCamera(38, aspect, 0.95, 4500);
    const target = new Vector3();
    const point = new Vector3();
    const sizes = [];
    const panSpeeds = [];
    const frontalSpeeds = [];
    let previousYaw;
    for (let frame = 0; frame < laps * LAP * fps; frame++) {
      const s = run(frame / fps, aspect);
      if (s.arcProgress < 0) {
        previousYaw = undefined;
        continue;
      }

      const booth = -(s.soloist === 6 ? 7 * 20.25 - boothX : boothX + 20.25 * s.soloist);
      target.set(booth, floorHeight + 1.08, 0);
      const { yaw, pitch } = followBooth(s, target, aspect, portrait, 0);
      camera.position.set(s.cameraX - s.trainX, s.eye, s.cameraZ);
      camera.rotation.set(pitch, yaw, s.roll, 'YXZ');
      camera.fov = s.fov;
      camera.setViewOffset(width, height, 0, height * (0.5 - s.horizon), width, height);
      camera.updateMatrixWorld(true);

      const head = point.set(booth, floorHeight + 1.82, 0).project(camera).y;
      const heels = point.set(booth, floorHeight, 0).project(camera).y;
      assert(head < 0.82 && heels > -0.64 && head > heels, 'head and heels stay inside safe area');
      sizes.push((head - heels) / 2);

      const bearing = Math.atan2(camera.position.x - booth, camera.position.z);
      if (previousYaw !== undefined) {
        const panSpeed = Math.abs(MathUtils.radToDeg(yaw - previousYaw)) * fps;
        panSpeeds.push(panSpeed);
        if (Math.cos(bearing - s.shots[s.soloist].heading) > 0.5) frontalSpeeds.push(panSpeed);
      }
      previousYaw = yaw;
    }

    assert(quantile(sizes, 0.5) > medianSize, 'larger full-body composition');
    assert(quantile(sizes, 0.95) > upperSize, 'tighter framing when the cabin turns end-on');
    assert(quantile(panSpeeds, 0.95) < 43, 'limited turn speed');
    assert(quantile(frontalSpeeds, 0.5) < 28.5, 'slower frontal passage');
    assert(frontalSpeeds.length / (fps * laps) > 35.6, 'longer frontal passage');
  });
}

test('the dolly has no acceleration step as it leaves the liner and catches the train', () => {
  const run = sequence(21);
  const dt = 0.005;
  for (const aspect of [0.39, 0.8, 1.6]) {
    for (const join of [departure, departure + 12]) {
      const position = (time) => voyage(run, time, aspect, 0, time, -9.6).cameraX;
      const centre = position(join);
      const before = (centre - 2 * position(join - dt) + position(join - 2 * dt)) / dt ** 2;
      const after = (centre - 2 * position(join + dt) + position(join + 2 * dt)) / dt ** 2;
      assert(Math.abs(after - before) < 0.25);
    }
  }
});
