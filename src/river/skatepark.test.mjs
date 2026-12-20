import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { axle, park, parkHeight, parkWidth, skatePose, skateSample, skaters, wheelRadius } from './skateMotion.js';
import { ridingSurface, skatepark } from './skatepark.js';
import { sequence } from './travelling.js';
import { departure, lane, shipMotion, voyage, voyagePeriod } from './voyage.js';

const close = (actual, expected, tolerance = 1e-7) =>
  assert(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
const turn = new Quaternion(), up = new Vector3(0, 1, 0), v = new Vector3();
const deckBeam = (x) => 9.81 * Math.sqrt(1 - ((x - 20.51) / 22.94) ** 2);

test('the park follows the deck outline with traversable side walks and upward-facing banks', () => {
  const mesh = ridingSurface();
  const { position, normal } = mesh.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    close(position.getY(i), parkHeight(x), 2e-6);
    assert(deckBeam(x) - Math.abs(z) > 1.16, 'walkway must fit between coping and ship rail');
    assert(normal.getY(i) > 0.8);
  }
  for (const x of [34.1, 38.55]) {
    const dy = (parkHeight(x + 0.001) - parkHeight(x - 0.001)) / 0.002;
    assert(Math.abs(dy) < 0.00006, 'smooth transition onto the flat');
  }
  mesh.dispose();
});

test('three riders share the track with planted strokes, supported wheels and continuous landings', () => {
  const sample = skateSample();
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  const points = skaters.map(() => new Vector3());
  const last = skaters.map(() => new Vector3());
  const planted = skaters.map(() => new Vector3());
  const plantedLast = skaters.map(() => false);
  const air = skaters.map(() => false);
  const landings = skaters.map(() => 0);
  const power = skaters.map(() => 0);
  for (let i = 0; i < 38 * 120; i++) {
    const t = 88 + i / 120;
    for (const [j, kit] of skaters.entries()) {
      const s = sample(t, kit);
      const point = points[j].set(s.x, s.y, s.z);
      assert(Math.abs(s.z) < parkWidth(s.x) - 0.75 && s.x > park.min + 0.8 && s.x < park.max - 1.1);
      if (i) assert(point.distanceTo(last[j]) < 0.048, 'no discontinuity on the closed route');
      last[j].copy(point);
      if (air[j] && s.air === 0) landings[j]++;
      air[j] = s.air > 0;
      turn.setFromAxisAngle(up, s.yaw);
      let lowest = Infinity, highest = -Infinity;
      for (const x of [-0.095, 0.095]) for (const z of [-axle, axle]) {
        v.set(x, 0, z).applyQuaternion(s.board).applyQuaternion(turn).add(point);
        const separation = v.y - wheelRadius - parkHeight(v.x);
        lowest = Math.min(lowest, separation);
        highest = Math.max(highest, separation);
      }
      close(lowest, s.air);
      if (!s.air && s.cushion < 0.045) assert(highest < 0.067, 'rolling trucks follow the bank');

      skatePose(rig, s, kit, t);
      for (const thigh of [7, 13]) {
        const a = new Vector3().setFromMatrixPosition(rig[thigh]);
        const knee = new Vector3().setFromMatrixPosition(rig[thigh + 1]);
        const ankle = new Vector3().setFromMatrixPosition(rig[thigh + 2]);
        close(a.distanceTo(knee), 0.448);
        close(knee.distanceTo(ankle), 0.434);
        v.set(0, -0.085, 0.067).applyMatrix4(rig[thigh + 2]).applyQuaternion(turn).add(point);
        assert(v.y > parkHeight(v.x) - 0.003, 'sole stays out of the skating surface');
        const rear = (thigh === 7 ? -1 : 1) === kit.stance;
        if (rear && s.plant === 1) {
          close(v.y, parkHeight(v.x));
          if (plantedLast[j]) assert(v.distanceTo(planted[j]) < 1e-7, 'stationary pushing sole');
          planted[j].copy(v);
          power[j]++;
        }
      }
      plantedLast[j] = s.plant === 1;
    }
    for (let j = 0; j < points.length; j++)
      for (const other of points.slice(j + 1)) assert(points[j].distanceTo(other) > 3.25);
  }
  assert(landings.every((count) => count >= 4) && power.every((frames) => frames >= 60));
});

function motionAt(kit) {
  const sample = skateSample();
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  return (time) => {
    const s = sample(time, kit);
    skatePose(rig, s, kit, time);
    const shoe = kit.stance === 1 ? 15 : 9;
    const sole = new Vector3(0, -0.085, 0.067).applyMatrix4(rig[shoe])
      .applyAxisAngle(up, s.yaw).add(new Vector3(s.x, s.y, s.z));
    return {
      airborne: s.air > 0,
      planted: s.plant === 1,
      hip: s.y + rig[0].elements[13],
      head: s.y + rig[2].elements[13],
      sole,
    };
  };
}

function transitions(sample, field, rising) {
  const hits = [];
  const step = 1 / 120;
  let previous = sample(88)[field];
  for (let frame = 1; frame <= 38 * 120; frame++) {
    const t = 88 + frame * step;
    const current = sample(t)[field];
    if (previous !== current && current === rising) {
      let lo = t - step, hi = t;
      for (let i = 0; i < 17; i++) {
        const mid = (lo + hi) / 2;
        if (sample(mid)[field] === current) hi = mid;
        else lo = mid;
      }
      hits.push((hi + lo) / 2);
    }
    previous = current;
  }
  assert(hits.length >= 4, 'covers several complete laps per rider');
  return hits;
}

test('the head and hips keep descending through touchdown and rise out of the landing', () => {
  for (const kit of skaters) {
    const sample = motionAt(kit);
    for (const contact of transitions(sample, 'airborne', false)) {
      for (const joint of ['hip', 'head']) {
        const height = (dt) => sample(contact + dt)[joint];
        const arriving = (height(-0.002) - height(-0.004)) / 0.002;
        const leaving = (height(0.004) - height(0.002)) / 0.002;
        assert(arriving < -0.9 && leaving < -0.9, 'continues downward across wheel contact');
        assert(Math.abs(leaving - arriving) < 0.16, 'no abrupt change in vertical velocity');
        for (let frame = -12; frame < 34; frame++)
          assert(Math.abs(height((frame + 1) / 120) - height(frame / 120)) * 120 < 3.4);
        assert(height(0) - height(0.1) > 0.065, 'knees absorb the impact after contact');
        assert(height(0.43) - height(0.14) > 0.07, 'body rises as the rider rolls away');
      }
    }
  }
});

test('each pushing foot swings gradually into and out of a fixed contact', () => {
  const dt = 1 / 60;
  for (const kit of skaters) {
    const sample = motionAt(kit);
    for (const down of [true, false]) {
      for (const contact of transitions(sample, 'planted', down)) {
        const foot = (offset) => sample(contact + offset).sole;
        for (let i = -26; i < 30; i++) {
          const delta = foot((i + 1) * dt).distanceTo(foot(i * dt));
          assert(delta < 0.103, 'swing covers at most 10.3 cm per frame near the stroke');
        }
        const sole = foot(0);
        const landed = foot(down ? dt : -dt);
        assert(sole.distanceTo(landed) < 1e-6, 'locked to the deck throughout contact');
        close(sole.y, parkHeight(sole.x), 1e-6);
        const free = foot(down ? -dt : dt);
        assert(free.y > parkHeight(free.x) && free.distanceTo(sole) < 0.006,
          'foot lifts clear and meets the deck slowly');
      }
    }
  }
});

test('the ordinary camera holds the full first ollie above the bottom controls', () => {
  const sample = skateSample();
  for (const aspect of [1280 / 720, 390 / 844, 360 / 900]) {
    const run = sequence(21);
    const camera = new PerspectiveCamera(38, aspect, 0.085, 4500);
    for (let frame = 0; frame <= 90; frame++) {
      const t = 94.48 + frame / 60;
      const s = voyage(run, t, aspect, 0, t, -9.6);
      camera.position.set(s.cameraX, s.eye, s.cameraZ);
      camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
      camera.fov = s.fov;
      camera.setViewOffset(aspect, 1, 0, 0.5 - s.horizon, aspect, 1);
      camera.updateMatrixWorld(true);
      const { x, y, z, cushion } = sample(t, skaters[0]);
      const { pitch, roll, heave } = shipMotion(t);
      const liner = new Group();
      liner.position.set(s.shipX, -9.6 + heave, lane);
      liner.rotation.set(pitch, Math.PI, roll, 'YXZ');
      const deck = liner.localToWorld(new Vector3(x, y - wheelRadius, z)).project(camera);
      const head = liner.localToWorld(new Vector3(x, y + 1.77 - cushion, z)).project(camera);
      assert(Math.abs(deck.x) < 0.82 && Math.abs(head.x) < 0.82, 'rider inside both portrait edges');
      assert(head.y < 0.45 && deck.y > -0.46 && head.y - deck.y > 0.18, 'head and wheels clear the player');
    }
  }
});

test('skate resources are culled outside the shot and disposed once', () => {
  const scene = new Group();
  const { u } = illumination(0);
  const skate = skatepark(scene, u);
  const park = scene.getObjectByName('Foredeck skatepark');
  const actors = park.getObjectByName('Foredeck skaters');
  const resources = new Set();
  park.traverse((object) => {
    if (object.isMesh) resources.add(object.geometry).add(object.material);
  });
  const freed = new Map();
  for (const resource of resources)
    resource.addEventListener('dispose', () => freed.set(resource, (freed.get(resource) ?? 0) + 1));
  assert.equal(actors.children.length, 3);

  skate.update(33, 56, false);
  assert(!actors.visible);
  skate.update(94.96, 11, true);
  assert(park.visible && actors.visible);
  const rider = actors.children[0];
  const pulse = rider.position.clone();
  u.time.value = 95.72;
  skate.update(94.96, 11, true);
  assert(rider.position.equals(pulse), 'pause freezes the skating clock');
  skate.update(95.11, 11, true);
  assert(rider.position.distanceTo(pulse) > 0.15);
  skate.update(voyagePeriod + 94.96, 11, true);
  assert(actors.visible && Number.isFinite(rider.position.lengthSq()));
  skate.update(departure + 29, 680, false);
  assert(!park.visible);
  skate.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(freed.size, resources.size);
  assert([...freed.values()].every((count) => count === 1));
});
