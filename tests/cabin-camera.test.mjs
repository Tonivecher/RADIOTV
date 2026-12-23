import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera, Ray, Vector3 } from 'three';
import { boothX, cabinPicker, cabinProjector, clearance, floorHeight } from '../src/river/booth.js';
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

test('camera flies smoothly to 7-car train overview, projects strictly inside Cabin 01 glass, and returns to route', () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const time of [0, 34, 86, 125, 146, 205, 269, 273, 420]) {
      const frame = cabinCamera(), run = sequence(3);
      let elapsed = time, t = time, last;
      function step(target) {
        const route = voyage(run, t, width / height, 0, elapsed, -10);
        const s = frame(route, target, 1 / 60, elapsed, width, height, false);
        for (const key of ['cameraX', 'cameraZ', 'eye', 'angle', 'pitch', 'fov', 'focus', 'trainX']) {
          assert(Number.isFinite(s[key]), key);
        }
        if (last) {
          const delta = s.angle - last.angle;
          assert(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 0.22, 'yaw discontinuity');
          assert(Math.hypot(s.cameraX - last.cameraX, s.cameraZ - last.cameraZ, s.eye - last.eye) < 12, 'position discontinuity');
        }
        elapsed += 1 / 60;
        if (target === null) t += 1 / 60;
        last = s;
        return s;
      }

      step(null);

      // 1. Fly to 7-car overview ('train') and verify all 7 roof markers project inside the viewport
      for (let i = 0; i < 110; i++) step('train');
      assert.equal(last.visible, true);
      assert.equal(last.arrival, 1);
      assert.equal(last.cabinOverview, 1);

      const trainGroup = new Group();
      trainGroup.position.set(last.trainX, 0, 0);
      const rooms = Array.from({ length: 7 }, (_, i) => {
        const car = new Group();
        const tail = i === 6;
        car.position.x = tail ? -7 * 20.25 : -i * 20.25;
        if (tail) car.scale.x = -1;
        const room = new Group();
        room.position.set(-boothX, floorHeight, 0);
        if (tail) room.scale.x = -1;
        car.add(room);
        trainGroup.add(car);
        return { room };
      });
      trainGroup.updateMatrixWorld(true);
      const project = cabinProjector(rooms);

      const cam = new PerspectiveCamera(last.fov, width / height, last.near, 4500);
      cam.position.set(last.cameraX, last.eye, last.cameraZ);
      cam.rotation.set(last.pitch, last.angle, last.roll, 'YXZ');
      cam.updateMatrixWorld(true);

      const overviewProj = project(cam, width, height, null);
      assert.equal(overviewProj.markers.length, 7);
      for (const m of overviewProj.markers) {
        assert.equal(m.visible, true, `marker ${m.index} visible at ${width}x${height}`);
        assert(m.x > 10 && m.x < width - 10, `marker ${m.index} x=${m.x} within ${width}`);
        assert(m.roofY > 40 && m.roofY < height - 40, `marker ${m.index} y=${m.roofY} within ${height}`);
      }
      if (width > height) {
        // Left-to-right natural reading order 01 -> 07 on landscape
        for (let i = 1; i < 7; i++) {
          assert(overviewProj.markers[i].x > overviewProj.markers[i - 1].x, 'landscape markers ordered 01..07');
        }
      }

      // 2. Dolly into Cabin 01 (index 0) and verify the glass rect fits strictly inside the physical brass arches & frame
      for (let i = 0; i < 95; i++) step(0);
      assert.equal(last.soloist, 0);
      assert.equal(last.focus, 1);
      assert.equal(last.glassProjection, 1);
      assert.equal(last.angle, Math.PI);
      assert.equal(last.pitch, 0);

      trainGroup.position.set(last.trainX, 0, 0);
      trainGroup.updateMatrixWorld(true);
      cam.fov = last.fov;
      cam.near = last.near;
      cam.updateProjectionMatrix();
      cam.position.set(last.cameraX, last.eye, last.cameraZ);
      cam.rotation.set(last.pitch, last.angle, last.roll, 'YXZ');
      cam.updateMatrixWorld(true);

      const cabinProj = project(cam, width, height, 0);
      assert(cabinProj.glass, 'Cabin 01 glass projection rect present');
      assert(cabinProj.glass.left > 12 && cabinProj.glass.left + cabinProj.glass.width < width - 12);
      assert(cabinProj.glass.top > 20 && cabinProj.glass.top + cabinProj.glass.height < height - 20);

      // Verify strict clearance inside the inner brass arch (|x| = 1.421 at z = -1.242) and roof/floor
      const archInner = new Vector3(1.421, floorHeight + 1.31, -1.242);
      archInner.y = 1.31;
      archInner.applyMatrix4(rooms[0].room.matrixWorld).project(cam);
      const archLeftPx = (archInner.x * 0.5 + 0.5) * width;
      assert(cabinProj.glass.left > archLeftPx + 2, 'projection left edge stays inside brass arch');

      const floorLip = new Vector3(0, 0.12, -1.365).applyMatrix4(rooms[0].room.matrixWorld).project(cam);
      const ceilingDisc = new Vector3(0, clearance - 0.10, -1.08).applyMatrix4(rooms[0].room.matrixWorld).project(cam);
      const floorPx = (0.5 - floorLip.y * 0.5) * height;
      const ceilingPx = (0.5 - ceilingDisc.y * 0.5) * height;
      assert(cabinProj.glass.top > ceilingPx + 4, 'projection top stays below ceiling diffuser');
      assert(cabinProj.glass.top + cabinProj.glass.height < floorPx - 4, 'projection bottom stays above floor sill');

      // 3. Interrupted return through overview back to live voyage
      for (let i = 0; i < 20; i++) step('train');
      for (let i = 0; i < 110; i++) step(null);
      assert.equal(last.cameraX, voyage(run, t - 1 / 60, width / height, 0, elapsed - 1 / 60, -10).cameraX);
    }
  }
});

test('reduced motion jumps directly to train overview, cabin glass, and back', () => {
  const frame = cabinCamera();
  const route = voyage(sequence(), 0, 1.6, 0, 0, -10);
  const args = [1 / 60, 0, 1440, 900, true];
  assert.equal(frame(route, 'train', ...args).cabinOverview, 1);
  assert.equal(frame(route, 0, ...args).glassProjection, 1);
  assert.equal(frame(route, null, ...args), route);
});

test('mid-flight interruptions at 30% and 70% reverse smoothly without position, trainX, or altitude spikes', () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const startTime of [42, 146]) {
      const frame = cabinCamera(),
        run = sequence(7);
      let elapsed = startTime,
        t = startTime,
        prev = null;
      const dt = 1 / 60;

      function advance(target, frames) {
        for (let i = 0; i < frames; i++) {
          const route = voyage(run, t, width / height, 0, elapsed, -10);
          const s = frame(route, target, dt, elapsed, width, height, false);
          if (prev) {
            const stepPos = Math.hypot(
              s.cameraX - prev.cameraX,
              s.cameraZ - prev.cameraZ,
              s.eye - prev.eye
            );
            const stepTrain = Math.abs(s.trainX - prev.trainX);
            const stepYaw = Math.abs(
              Math.atan2(Math.sin(s.angle - prev.angle), Math.cos(s.angle - prev.angle))
            );
            assert(stepPos < 6.5, `smooth camera position on interruption (got ${stepPos})`);
            if (prev.visible && s.visible && prev.arrival > 0.02 && s.arrival > 0.02) {
              assert(stepTrain < 1.2, `no visible trainX teleport on interruption (got ${stepTrain})`);
            }
            assert(stepYaw < 0.16, `smooth yaw on interruption (got ${stepYaw})`);
            assert(s.eye < 31, `no double-arc altitude skyrocket (got eye=${s.eye})`);
          }
          prev = s;
          elapsed += dt;
          if (target === null) t += dt;
        }
        return prev;
      }

      advance(null, 3);
      advance('train', 26);
      advance(null, 18);
      advance('train', 48);
      advance(0, 20);
      advance('train', 14);
      advance(0, 44);
      for (let toggle = 0; toggle < 5; toggle++) {
        advance(toggle % 2 === 0 ? 'train' : 0, 12);
      }
      const settledCabin = advance(0, 90);
      assert.equal(settledCabin.glassProjection, 1);
      assert.equal(settledCabin.cabinOverview, 0);

      advance(null, 24);
      advance('train', 15);
      const settledRoam = advance(null, 100);
      const expectedRoute = voyage(run, t - dt, width / height, 0, elapsed - dt, -10);
      assert.equal(settledRoam.cameraX, expectedRoute.cameraX);
    }
  }
});
