import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { broadcast, broadcastPeriod } from './djCamera.js';
import { djMark, performance } from './djSet.js';
import { sequence } from './travelling.js';
import { lane, shipMotion, voyagePeriod } from './voyage.js';

const water = -9.6;

test('cutaways preserve the full route and start between soloists on every train', () => {
  for (let seed = 0; seed < 60; seed++) {
    const direct = broadcast(sequence(seed));
    const lap = seed % 4;
    const start = lap * broadcastPeriod;
    let last, previous, joins = 0;
    const shots = [];
    for (let i = 0; i < broadcastPeriod * 5; i++) {
      const t = start + i / 5;
      const s = direct(t, 1.6, 0, t, water);
      if (s.djView !== previous) {
        if (s.djView) shots.push(s.djView);
        if (!previous && s.voyageTime < -12) {
          assert(Math.abs(s.age - s.shots[1 + 2 * joins].end) < 1e-8);
          joins++;
        }
        previous = s.djView;
      }
      if (last != null) assert(s.skateTime >= last - 1e-8 && s.skateTime <= last + 0.200001);
      last = s.skateTime;
    }
    assert.equal(joins, 3);
    assert.deepEqual(shots.slice(0, 3), ['face', 'hands', 'floor']);
    for (const view of ['face', 'hands', 'floor']) assert(shots.filter(v => v === view).length >= 4);
    const end = start + broadcastPeriod;
    assert(Math.abs(direct(end, 1.6, 0, end, water).skateTime - (lap + 1) * voyagePeriod) < 1e-8);
  }
});

test('a stopped close-up keeps playing and rejoins the next camera on cue', () => {
  const direct = broadcast(sequence(8));
  const first = direct(16, 1.6, 0, 16, water);
  const held = direct(16, 1.6, 0, 22.25, water);
  assert.equal(held.djView, 'face');
  assert.equal(held.skateTime, first.skateTime);
  assert.equal(held.boothTime - first.boothTime, 6.25);
  const resumed = direct(20, 1.6, 0, 26.25, water);
  assert.equal(resumed.djView, 'hands');
  assert.equal(resumed.boothTime, broadcast(sequence(8))(20, 1.6, 0, 20, water).boothTime);
  const floor = direct(24.4, 1.6, 0, 30.65, water);
  assert.equal(floor.djView, 'floor');
  assert(floor.boothTime > 10 && floor.boothTime < 11);
  assert.equal(direct(26, 1.6, 0, 32.25, water).djView, undefined);
});

test('manual cuts share one live performance and release the original edit even after hours', () => {
  const views = ['face', 'hands', 'floor'];
  for (const aspect of [390 / 844, 1.6]) {
    for (const t of [0, 15, 20, 25, 34, 64.9, 72.5, 147, broadcastPeriod * 3 + 16]) {
      const direct = broadcast(sequence(8));
      const original = direct(t, aspect, 0, t, water);
      const lens = s => [s.cameraX, s.cameraZ, s.eye, s.pitch, s.angle, s.fov, s.horizon];
      let elapsed = 0;
      for (const mode of views) {
        const cut = direct(t, aspect, 0, t + elapsed, water, mode);
        assert.equal(cut.djView, mode);
        assert.equal(cut.focus, 0);
        assert.equal(cut.cameraSpeed, 0);
        if (original.djView === mode) {
          const sameTime = broadcast(sequence(8))(t, aspect, 0, t + elapsed, water);
          assert.deepEqual(lens(cut), lens(sameTime));
        }
        elapsed += 3600.75;
        const held = direct(t, aspect, 0, t + elapsed, water, mode);
        assert.equal(held.djView, mode);
        assert.equal(held.skateTime, original.skateTime);
        assert(Math.abs(held.boothTime - original.boothTime - elapsed) < 1e-8);
        assert(Math.abs(held.partyTime - original.voyageTime - elapsed) < 1e-8);
      }
      const resumed = direct(t, aspect, 0, t + elapsed, water, 'auto');
      assert.equal(resumed.djView, original.djView);
      assert.equal(resumed.skateTime, original.skateTime);
      const next = direct(t + 4, aspect, 0, t + elapsed + 4, water, 'auto');
      const expected = broadcast(sequence(8))(t + 4, aspect, 0, t + elapsed + 4, water);
      assert.deepEqual(lens(next), lens(expected));
      assert.equal(next.skateTime, expected.skateTime);
    }
  }
});

test('four deck positions and every roof performer can be held through a train gap', () => {
  const direct = broadcast(sequence(7));
  const lens = s => [s.cameraX, s.cameraZ, s.eye, s.pitch, s.angle, s.fov];
  for (const t of [0, 15, 60, 170, 314, 3 * broadcastPeriod + 19]) {
    const shot = (mode, step = 0, dt = 0) => direct(t, 1.6, 0, t + dt, water, mode, step);
    const original = shot('auto');
    if (t === 314) assert.equal(original.visible, false);
    const angles = new Set();
    for (let i = 0; i < 4; i++) {
      const s = shot('deck', i);
      angles.add(s.angle);
      assert.equal(s.focus, 0);
      assert.equal(s.djView, undefined);
      assert.deepEqual(lens(s), lens(shot('deck', i - 4)));
    }
    assert.equal(angles.size, 4);
    const cast = new Set();
    for (let i = 0; i < 7; i++) {
      const s = shot('roof', i);
      cast.add(s.soloist);
      assert.equal(s.visible, true);
      assert.equal(s.arrival, 1);
      assert.equal(s.focus, 1);
      assert.equal(s.number, original.number);
      assert.equal(s.soloist, shot('roof', i - 7).soloist);
      assert.equal(s.soloist, shot('roof', i, 7200).soloist);
      if (i === 0 && original.arcProgress >= 0 && original.focus === 1)
        assert.equal(s.soloist, original.soloist);
    }
    assert.equal(cast.size, 7);
    for (const mode of ['deck', 'ship', 'roof', 'train']) {
      const s = shot(mode), held = shot(mode, 0, 7200);
      const origin = mode === 'roof' || mode === 'train' ? 'trainX' : 'shipX';
      assert(Math.abs(held[origin] - s[origin] - 7200 * s.cameraSpeed) < 1e-6);
      assert(Math.abs(held.cameraX - held[origin] - (s.cameraX - s[origin])) < 0.15);
      assert(Math.abs(held.boothTime - s.boothTime - 7200) < 1e-6);
      assert.equal(held.djView, undefined);
      assert.equal(held.focus, mode === 'roof' ? 1 : 0);
    }
    const resumed = shot('auto', 0, 7200);
    const expected = broadcast(sequence(7))(t, 1.6, 0, t + 7200, water);
    assert.deepEqual(lens(resumed), lens(expected));
    assert.equal(resumed.visible, original.visible);
    assert.equal(resumed.skateTime, original.skateTime);
  }
});

test('wide lenses keep the swimming platform, bow and both train ends inside the frame', () => {
  const camera = new PerspectiveCamera(), point = new Vector3(), rotation = new Euler();
  for (const aspect of [0.36, 0.4, 390 / 844, 0.65, 1, 1.15, 1.25, 1.37, 1.6, 2.38]) {
    for (let seed = 0; seed < 24; seed++) {
      const direct = broadcast(sequence(seed));
      for (const mode of ['ship', 'train']) {
        const ship = mode === 'ship', t = seed * 14;
        const s = direct(t, aspect, 0, t, water, mode);
        const motion = shipMotion(t);
        rotation.set(motion.pitch, Math.PI, motion.roll, 'YXZ');
        camera.position.set(s.cameraX - (ship ? s.shipX : s.trainX),
          s.eye - (ship ? water + motion.heave : 0), s.cameraZ - (ship ? lane : 0));
        camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
        camera.fov = s.fov;
        camera.setViewOffset(aspect, 1, 0, 0.5 - s.horizon, aspect, 1);
        camera.updateMatrixWorld(true);
        for (const x of ship ? [-40.6, 39.6] : [-141.75, 0]) {
          for (const z of ship ? [-7.1, 7.1] : [-1.6, 1.6]) {
            for (const y of [0, 7]) {
              point.set(x, y, z);
              if (ship) point.applyEuler(rotation);
              point.project(camera);
              assert(Math.abs(point.x) < 0.96 && Math.abs(point.y) < 0.64 && point.z < 1,
                `${mode} edge at aspect ${aspect}, seed ${seed}`);
            }
          }
        }
      }
    }
  }
});

test('the moving face, live controls and responding floor stay framed in portrait and landscape', () => {
  const bones = () => Array.from({ length: 42 }, () => new Matrix4());
  const dj = performance(bones(), bones());
  const camera = new PerspectiveCamera();
  const mount = new Euler(0, djMark.heading, 0);
  const base = new Vector3(djMark.x, djMark.y + djMark.lift, djMark.z);
  const ship = new Euler(), point = new Vector3();
  const project = v => point.copy(v).applyEuler(mount).add(base).applyEuler(ship).project(camera);
  const head = (x, z) => project(point.set(x, 0, z).applyMatrix4(dj.poses[2]));
  for (const aspect of [0.39, 390 / 844, 1, 1.37, 16 / 9, 2.38]) {
    const direct = broadcast(sequence(21));
    for (let i = 0; i < broadcastPeriod * 15; i++) {
      const t = i / 15;
      const s = direct(t, aspect, 0, t, water);
      if (!s.djView) continue;
      assert.equal(s.focus, 0);
      const motion = shipMotion(t);
      ship.set(motion.pitch, Math.PI, motion.roll, 'YXZ');
      camera.position.set(s.cameraX - s.shipX, s.eye - water - motion.heave, s.cameraZ - lane);
      camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
      camera.near = s.near;
      camera.fov = s.fov;
      camera.setViewOffset(aspect, 1, 0, 0.5 - s.horizon, aspect, 1);
      camera.updateMatrixWorld(true);
      for (const hz of [1.32, 2.1, 2.56]) {
        dj.update(s.boothTime, t * hz, 0.96, t);
        const label = `${s.djView} at ${t}s, aspect ${aspect}, ${hz} Hz`;
        if (s.djView === 'face') {
          for (const side of [-1, 1]) {
            const eye = head(0.06 * side, 0.084);
            assert(Math.abs(eye.x) < 0.8 && Math.abs(eye.y) < 0.4 && eye.z < 1, label);
            assert(Math.abs(head(0.14 * side, 0).x) < 1, label);
          }
        } else if (s.djView === 'hands') {
          for (const hand of dj.hands) {
            if (typeof hand.action !== 'number') continue;
            const tip = project(hand.tip);
            assert(Math.abs(tip.x) < 0.85 && Math.abs(tip.y) < 0.55 && tip.z < 1, label);
            assert(Math.abs(project(hand.wrist).x) < 0.98, label);
          }
        } else {
          const back = head(0, 0);
          assert(Math.abs(back.x) < 0.9 && back.y < 0, label);
          const floor = project(point.set(0, 1.07, 6));
          assert(Math.abs(floor.x) < 0.3 && floor.y > 0 && floor.y < 0.4, label);
        }
      }
    }
  }
});
