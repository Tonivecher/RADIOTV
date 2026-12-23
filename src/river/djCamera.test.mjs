import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { broadcast, broadcastPeriod, createCameraDirector } from './djCamera.js';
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

test('camera director flies C1-smoothly within ship and train, clears obstacles, cuts across worlds, and honours reduced motion', () => {
  const fps = 60;
  const dt = 1 / fps;
  const shortest = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const relFrame = (s, world) =>
    world === 'ship'
      ? { x: s.cameraX - s.shipX, y: s.eye - water, z: s.cameraZ - lane, a: s.angle, p: s.pitch, r: s.roll }
      : { x: s.cameraX - s.trainX, y: s.eye, z: s.cameraZ, a: s.angle, p: s.pitch, r: s.roll };

  const samplePath = (startT, aspect, steps, { world, maxLinAccel = 1800, maxAngAccel = 80, inspect } = {}) => {
    const direct = createCameraDirector(sequence(11));
    let trainT = startT;
    let ambient = startT;
    let prev = null;
    let prevVel = null;
    let peakCut = 0;
    let prevCam = null;
    for (const [cam, step, frames, reduced = false] of steps) {
      for (let i = 0; i < frames; i++) {
        ambient += dt;
        if (cam === 'auto') trainT += dt;
        const s = direct(trainT, aspect, 0, ambient, water, cam, step, dt, reduced);
        peakCut = Math.max(peakCut, s.cutPulse ?? 0);
        assert(Number.isFinite(s.cameraX) && Number.isFinite(s.eye) && Number.isFinite(s.cameraZ));
        assert(Number.isFinite(s.angle) && Number.isFinite(s.pitch) && Number.isFinite(s.roll));
        assert(Number.isFinite(s.cutPulse));
        const cur = relFrame(s, world);
        if (prev && !reduced) {
          const vel = {
            x: (cur.x - prev.x) * fps,
            y: (cur.y - prev.y) * fps,
            z: (cur.z - prev.z) * fps,
            a: shortest(prev.a, cur.a) * fps,
            p: (cur.p - prev.p) * fps,
            r: (cur.r - prev.r) * fps,
          };
          if (prevVel) {
            const linAccel = Math.hypot(vel.x - prevVel.x, vel.y - prevVel.y, vel.z - prevVel.z) * fps;
            const angAccel = Math.hypot(vel.a - prevVel.a, vel.p - prevVel.p, vel.r - prevVel.r) * fps;
            assert(linAccel < maxLinAccel, `linAccel ${linAccel.toFixed(1)} at ${cam}:${step} frame ${i}`);
            assert(angAccel < maxAngAccel, `angAccel ${angAccel.toFixed(1)} at ${cam}:${step} frame ${i}`);
          }
          prevVel = vel;
        } else {
          prevVel = null;
        }
        inspect?.(s, cur, cam, step, i, prevCam);
        prev = cur;
      }
      prevCam = cam;
    }
    return peakCut;
  };

  // 1. Booth switches (face <-> hands <-> floor) + DJ mark clearance + mid-flight interrupt
  const boothCut = samplePath(16, 1.6, [
    ['face', 0, 10],
    ['hands', 0, 50],
    ['floor', 0, 50],
    ['face', 0, 16], // interrupt mid-flight (~0.27 s into 0.62 s)
    ['floor', 0, 50],
    ['hands', 0, 15], // interrupt again
    ['face', 0, 50],
  ], {
    world: 'ship',
    maxLinAccel: 75,
    maxAngAccel: 70,
    inspect: (_s, cur, cam, _step, i) => {
      if (cam === 'floor' || cam === 'face' || cam === 'hands') {
        const dist = Math.hypot(cur.x - djMark.x * -1, cur.z);
        assert(dist > 0.55 || cur.y > 7.35, `booth clearance dist=${dist.toFixed(3)} y=${cur.y.toFixed(3)} at ${cam}#${i}`);
      }
    },
  });
  assert.equal(boothCut, 0);

  // 2. Deck cuts 0..3 (including opposite pairs 0->2, 1->3), wide/close pull, height & radial bow
  let maxMidDeckR = 0;
  let deckSwitchActive = false;
  let deckSwitchFrame = 0;
  const deckCut = samplePath(20, 1.6, [
    ['deck', 0, 10],
    ['deck', 1, 55],
    ['deck', 2, 55],
    ['deck', 3, 55],
    ['deck', 0, 55],
    ['deck', 2, 55], // straight across center (22.2, 0)
    ['deck', 1, 20], // mid-flight interrupt
    ['deck', 3, 55],
    ['ship', 0, 70],
    ['deck', 0, 70],
  ], {
    world: 'ship',
    maxLinAccel: 600,
    maxAngAccel: 55,
    inspect: (_s, cur, cam, step, i, prevCam) => {
      if (cam === 'deck' && step === 2 && i >= 12 && i <= 30) {
        deckSwitchActive = true;
        deckSwitchFrame++;
        maxMidDeckR = Math.max(maxMidDeckR, Math.hypot(cur.x - 22.2, cur.z));
      }
      if (cam === 'deck' && (prevCam === null || prevCam === 'deck')) {
        assert(cur.y > 7.0 && cur.y < 8.7, `deck height out of bounds: ${cur.y.toFixed(3)}`);
      }
    },
  });
  assert(deckSwitchActive && deckSwitchFrame > 0);
  assert(maxMidDeckR >= 6.2, `deck radial bow min 6.2m, got ${maxMidDeckR.toFixed(3)}`);
  assert.equal(deckCut, 0);

  // Verify modulo-4 step wrap triggers no flight
  {
    const direct = createCameraDirector(sequence(11));
    const a = direct(20, 1.6, 0, 20, water, 'deck', 0, dt, false);
    const b = direct(20 + dt, 1.6, 0, 20 + dt, water, 'deck', 4, dt, false);
    assert.equal(b.cutPulse, 0);
    assert(Math.abs((b.cameraX - b.shipX) - (a.cameraX - a.shipX)) < 0.05);
  }

  // 3. Roof cuts 0..6 (same-bank & cross-bank), wide/close pull, focus dip
  let minFocusDuringSwitch = 1;
  let prevRoofSoloist = null;
  const roofCut = samplePath(180, 1.6, [
    ['roof', 0, 10],
    ['roof', 1, 65],
    ['roof', 2, 65],
    ['roof', 3, 65],
    ['roof', 4, 65],
    ['roof', 5, 65],
    ['roof', 6, 65],
    ['roof', 1, 20], // interrupt mid-flight
    ['roof', 4, 65],
    ['train', 0, 70],
    ['roof', 2, 70],
  ], {
    world: 'train',
    maxLinAccel: 1200,
    maxAngAccel: 120,
    inspect: (s, _cur, cam, _step, i) => {
      if (cam === 'roof' && i > 0 && i < 45) {
        minFocusDuringSwitch = Math.min(minFocusDuringSwitch, s.focus);
      }
      if (prevRoofSoloist != null && prevRoofSoloist !== s.soloist && cam === 'roof') {
        assert(s.focus < 0.15, `soloist switched while focus=${s.focus.toFixed(3)}`);
      }
      prevRoofSoloist = s.soloist;
    },
  });
  assert(minFocusDuringSwitch < 0.05, 'expected followBooth focus dip through 0');
  assert.equal(roofCut, 0);

  // 3b. Explicit cross-bank roof flight (seed 21 roof:1 z≈+8 <-> roof:3 z≈-7.8) clears catenary masts
  {
    const direct = createCameraDirector(sequence(21));
    let ambient = 180;
    let sawCrossBank = false;
    for (const [step, frames] of [[1, 10], [3, 65], [1, 65]]) {
      for (let i = 0; i < frames; i++) {
        ambient += dt;
        const s = direct(180, 1.6, 0, ambient, water, 'roof', step, dt, false);
        if (i > 0 && Math.abs(s.cameraZ) < 2.6) {
          sawCrossBank = true;
          assert(s.eye > 9.6, `train mast clearance failed: eye=${s.eye.toFixed(3)} z=${s.cameraZ.toFixed(3)} at roof:${step}#${i}`);
        }
      }
    }
    assert(sawCrossBank, 'expected cross-bank roof flight over catenary masts');
  }

  // 4. Cross-world ship <-> train cuts in 1 frame with cutPulse = 1 decaying to 0 over 0.38 s
  {
    const direct = createCameraDirector(sequence(11));
    const rawDirect = broadcast(sequence(11));
    const shipState = direct(20, 1.6, 0, 20, water, 'deck', 0, dt, false);
    rawDirect(20, 1.6, 0, 20, water, 'deck', 0);
    assert.equal(shipState.cutPulse, 0);
    const cutState = direct(20 + dt, 1.6, 0, 20 + dt, water, 'roof', 0, dt, false);
    const expectedTrain = rawDirect(20 + dt, 1.6, 0, 20 + dt, water, 'roof', 0);
    assert.equal(cutState.cutPulse, 1);
    assert(Math.abs(cutState.cameraX - expectedTrain.cameraX) < 1e-6);
    assert(Math.abs(cutState.cameraZ - expectedTrain.cameraZ) < 1e-6);
    const mid = direct(20 + dt + 0.19, 1.6, 0, 20 + dt + 0.19, water, 'roof', 0, 0.19, false);
    assert(mid.cutPulse > 0 && mid.cutPulse < 1);
    const done = direct(20 + dt + 0.38, 1.6, 0, 20 + dt + 0.38, water, 'roof', 0, 0.19, false);
    assert.equal(done.cutPulse, 0);
  }

  // 5. Reduced motion: instant cut, zero flight, zero cutPulse
  {
    const direct = createCameraDirector(sequence(11));
    const rawDirect = broadcast(sequence(11));
    direct(20, 1.6, 0, 20, water, 'face', 0, dt, true);
    rawDirect(20, 1.6, 0, 20, water, 'face', 0);
    const snapped = direct(20 + dt, 1.6, 0, 20 + dt, water, 'floor', 0, dt, true);
    const raw = rawDirect(20 + dt, 1.6, 0, 20 + dt, water, 'floor', 0);
    assert.equal(snapped.cutPulse, 0);
    assert(Math.abs(snapped.cameraX - raw.cameraX) < 1e-8);
    assert(Math.abs(snapped.cameraZ - raw.cameraZ) < 1e-8);
    assert(Math.abs(snapped.eye - raw.eye) < 1e-8);
    const snappedCross = direct(20 + 2 * dt, 1.6, 0, 20 + 2 * dt, water, 'roof', 3, dt, true);
    assert.equal(snappedCross.cutPulse, 0);
  }
});
