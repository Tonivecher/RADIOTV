import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Ray, Vector3 } from 'three';
import { boothX, cabinPicker } from '../src/river/booth.js';
import { cabinCamera, sequence } from '../src/river/travelling.js';
import { voyage } from '../src/river/voyage.js';

test('pick the nearest oriented room, including a mirrored tail, and ignore hidden rooms', () => {
  const rooms = Array.from({ length: 2 }, (_, index) => {
    const room = new Group();
    room.position.z = index * 6;
    room.rotation.y = Math.PI / 2;
    room.scale.x = index ? -1 : 1;
    room.updateMatrixWorld(true);
    return { room };
  });
  const pick = cabinPicker(rooms);
  const ray = new Ray(new Vector3(0, 1, 12), new Vector3(0, 0, -1));
  assert.equal(pick(ray), 1);
  rooms[1].room.visible = false;
  assert.equal(pick(ray), 0);
  ray.origin.x = 1.5;
  assert.equal(pick(ray), null);
  ray.origin.set(0, 3, 12);
  assert.equal(pick(ray), null);
});

test('camera acquires each car and returns to a moving route, including the hidden train interval', () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const time of [0, 34, 86, 125, 146, 205, 269, 273, 420]) {
      const frame = cabinCamera(), run = sequence(3);
      let elapsed = time, t = time, last;
      function step(car) {
        const route = voyage(run, t, width / height, 0, elapsed, -10);
        const s = frame(route, car, 1 / 60, elapsed, width, height, false);
        for (const key of ['cameraX', 'cameraZ', 'eye', 'angle', 'pitch', 'fov', 'focus', 'trainX']) {
          assert(Number.isFinite(s[key]), key);
        }
        if (last) {
          const delta = s.angle - last.angle;
          assert(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 0.19, 'yaw discontinuity');
          assert(Math.hypot(s.cameraX - last.cameraX, s.cameraZ - last.cameraZ, s.eye - last.eye) < 11, 'position discontinuity');
        }
        elapsed += 1 / 60;
        if (car === null) t += 1 / 60;
        last = s;
        return s;
      }
      step(null);
      for (const car of [0, 6, 1, 2, 3, 4, 5]) {
        for (let i = 0; i < 105; i++) step(car);
        assert.equal(last.soloist, car);
        assert.equal(last.focus, 1);
        assert.equal(last.arrival, 1);
        assert.equal(last.visible, true);
        assert.equal(last.reveal, 0);
        const center = car === 6 ? 7 * 20.25 - boothX : car * 20.25 + boothX;
        const radius = Math.hypot(last.cameraX - last.trainX + center, last.cameraZ);
        assert(radius > 7 && radius < 11);
        assert(width > 760 ? last.offsetX > 0.14 : last.offsetY > 0.27);
      }
      for (let i = 0; i < 24; i++) step(0);
      for (let i = 0; i < 15; i++) step(null);
      for (let i = 0; i < 10; i++) step(6);
      for (let i = 0; i < 105; i++) step(null);
      assert.equal(last.offsetX, undefined);
      assert.equal(last.cameraX, voyage(run, t - 1 / 60, width / height, 0, elapsed - 1 / 60, -10).cameraX);
    }
  }
});

test('reduced motion moves to the destination on the single invalidated frame', () => {
  const frame = cabinCamera();
  const route = voyage(sequence(), 0, 1.6, 0, 0, -10);
  const args = [1 / 60, 0, 1440, 900, true];
  assert.equal(frame(route, 6, ...args).focus, 1);
  assert.equal(frame(route, 0, ...args).soloist, 0);
  assert.equal(frame(route, null, ...args), route);
});
