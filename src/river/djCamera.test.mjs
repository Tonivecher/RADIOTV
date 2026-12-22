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
