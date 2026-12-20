import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Raycaster, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { buildLiner } from './linerModel.js';
import { axle, grip, skatePose, skateSample, skaters, wheelRadius } from './skateMotion.js';
import { grindRail, park, parkHeight, parkPoint, parkRadius } from './skateTerrain.js';
import { ridingSurface, skatepark } from './skatepark.js';
import { sequence } from './travelling.js';
import { departure, lane, shipMotion, voyage, voyagePeriod } from './voyage.js';

const close = (actual, expected, tolerance = 1e-7) =>
  assert(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
const turn = new Quaternion(), v = new Vector3();
const deckBeam = (x) => 9.81 * Math.sqrt(1 - ((x - 20.51) / 22.94) ** 2);

test('the hull cutout closes against an actual recessed bowl and leaves a teak aisle', () => {
  const hull = buildLiner(), bowl = ridingSurface();
  const material = new MeshBasicMaterial(), deck = new Mesh(hull[0], material), liner = new Mesh(bowl, material);
  const ray = new Raycaster(new Vector3(), down, 0, 2.4);
  const { position, normal } = bowl.attributes;
  let deepest = 0;
  let smallestAisle = Infinity;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    close(position.getY(i), parkHeight(x, z), 5e-6);
    smallestAisle = Math.min(smallestAisle, deckBeam(x) - Math.abs(z));
    assert(normal.getY(i) > 0.43);
  }
  for (let n = 0; n < 72; n++) for (const r of [0, 0.2, 0.41, 0.62, 0.81, 0.92, 0.99, 1.01, 1.057]) {
    const [x, z] = parkPoint(r, (n + 0.33) * Math.PI / 36);
    ray.ray.origin.set(x, 5.025, z);
    const timber = ray.intersectObject(deck)[0], concrete = ray.intersectObject(liner)[0];
    if (r < 1) {
      assert(concrete && (!timber || timber.distance > concrete.distance), 'no teak or hull inside the bowl');
      close(concrete.point.y, parkHeight(x, z), 0.011);
      deepest = Math.max(deepest, park.rim - concrete.point.y);
    } else {
      assert(!concrete && timber && timber.face.normal.y > 0.98, 'solid teak outside the coping');
      close(timber.point.y, park.rim);
    }
  }
  assert(deepest > 1.67 && deepest < 1.85);
  assert(smallestAisle > 1.1);
  assert(park.min - 31 > 0.5 && park.max < 42.1);
  assert(Math.abs(parkHeight(37, 3) - parkHeight(37, -3)) > 0.13, 'the two walls have different transitions');
  for (const geometry of [...hull, bowl]) geometry.dispose();
  material.dispose();
});

function soleGap(point, yaw, root) {
  const sole = point.clone().applyQuaternion(yaw).add(root);
  return sole.y - parkHeight(sole.x, sole.z);
}

test('three timed routes have real contacts, distinct tricks and clearance through the whole run', () => {
  const samplers = skaters.map(() => skateSample());
  const rigs = skaters.map(() => Array.from({ length: 16 }, () => new Matrix4()));
  const roots = skaters.map(() => new Vector3());
  const last = roots.map((p) => p.clone());
  const stats = skaters.map(() => ({ fast: 0, top: 0, tricks: new Set(), spin: 0, high: 0, inverted: false }));
  const previousWheel = skaters.map(() => 0);
  const feet = [-0.095, 0.095];
  const joints = [0, 2, 5, 6, 8, 9, 11, 12, 14, 15];
  const positions = skaters.map(() => joints.map(() => new Vector3()));
  const angularStep = Math.PI / 6;
  for (let frame = 0; frame <= 16 * 120; frame++) {
    const t = 91 + frame / 120;
    for (const [j, kit] of skaters.entries()) {
      const s = samplers[j](t, kit);
      const record = stats[j];
      const root = roots[j].set(s.x, s.y, s.z);
      assert(parkRadius(s.x, s.z) < 1.06, 'board stays inside the foredeck aisle');
      if (frame) {
        const distance = root.distanceTo(last[j]);
        assert(distance < 0.086, 'no abrupt movement through contacts');
        if (s.trick === 'carve' && frame < 16 * 120 && s.flight === 0) {
          close((s.wheel - previousWheel[j]) * wheelRadius, distance, 0.026);
        }
      }
      previousWheel[j] = s.wheel;
      last[j].copy(root);
      record.tricks.add(s.trick);
      if (s.trick === 'flip' && s.board.angleTo(s.feet) > 3.04) record.inverted = true;
      record.fast += Number(s.speed > 5);
      record.top = Math.max(record.top, s.speed);
      if (s.trick === 'spin') {
        record.high = Math.max(record.high, s.y - park.rim);
        if (s.y > park.rim + 0.6) record.spin++;
      }

      turn.setFromAxisAngle(up, s.yaw);
      let wheelGap = Infinity, frontGap = Infinity;
      for (const x of feet) for (const end of [-axle, axle]) {
        for (const shoulder of [-0.015, 0.015]) for (let q = 0; q < 12; q++) {
          const a = q * angularStep;
          v.set(x + shoulder, Math.cos(a) * wheelRadius, end + Math.sin(a) * wheelRadius)
            .applyQuaternion(s.board).applyQuaternion(turn).add(root);
          const gap = v.y - parkHeight(v.x, v.z);
          wheelGap = Math.min(wheelGap, gap);
          if (end === axle) frontGap = Math.min(frontGap, gap);
          if (s.trick !== 'grind' && s.trick !== 'transfer' &&
              v.x > grindRail.from - 0.04 && v.x < grindRail.to + 0.04) {
            assert(Math.hypot(v.z - grindRail.z, v.y - grindRail.y) > grindRail.radius + 0.008,
              'wheel clears the steel bar');
          }
        }
      }
      assert(wheelGap > -0.003, 'rubber stays out of the concrete');
      if (s.trick === 'carve' || s.trick === 'manual') assert(wheelGap < 0.003, 'one tread stays in contact');
      if (s.manual > 0.85) assert(frontGap > 0.071, 'manual lifts the front truck');
      if (s.trick === 'grind' && t > 96.93 && t < 97.49) {
        close(s.z, grindRail.z);
        close(s.y - 0.014, grindRail.y + grindRail.radius);
        close(s.board.angleTo(new Quaternion()), 0);
        assert(wheelGap > 0.14);
      }

      skatePose(rigs[j], s, kit);
      const rig = rigs[j];
      for (const thigh of [7, 13]) {
        const a = new Vector3().setFromMatrixPosition(rig[thigh]);
        const knee = new Vector3().setFromMatrixPosition(rig[thigh + 1]);
        const ankle = new Vector3().setFromMatrixPosition(rig[thigh + 2]);
        close(a.distanceTo(knee), 0.448);
        close(knee.distanceTo(ankle), 0.434, 0.001);
        v.set(0, -0.085, 0.067).applyMatrix4(rig[thigh + 2]);
        assert(soleGap(v, turn, root) > -0.003);
        if (s.flick === 0) {
          close(v.applyQuaternion(s.board.clone().invert()).y, grip, 2e-6);
        } else if (s.flick > 0.9) {
          assert(v.applyQuaternion(s.feet.clone().invert()).y - grip > 0.27, 'feet separate while the deck flips');
        }
      }
      for (const [i, id] of joints.entries()) {
        const joint = positions[j][i].setFromMatrixPosition(rig[id]).applyQuaternion(turn).add(root);
        assert(joint.y - parkHeight(joint.x, joint.z) > (id === 8 || id === 14 ? 0.075 : 0));
        for (let k = 0; k < j; k++) for (const other of positions[k]) {
          assert(joint.distanceTo(other) > 0.9, 'joint clearance between riders');
        }
      }
    }
    for (let j = 0; j < roots.length; j++)
      for (const other of roots.slice(j + 1)) assert(roots[j].distanceTo(other) > 1.55);
  }
  for (const { fast, top } of stats) assert(fast > 85 && top > 5.5 && top < 6.7);
  assert(stats[0].inverted, 'the deck rotates independently through an inverted position');
  assert(stats[0].high > 1.25 && stats[0].spin > 46, 'the body and board clear the rim for the rotation');
  assert.deepEqual([...stats[0].tricks].sort(), ['carve', 'flip', 'grind', 'manual', 'spin', 'transfer']);
  assert.deepEqual([...stats[1].tricks].sort(), ['carve', 'shifty']);
  assert.deepEqual([...stats[2].tricks].sort(), ['carve', 'tuck']);
});

test('takeoffs and landings preserve the movement of the head and hips at 120 Hz', () => {
  for (const kit of skaters) {
    const sample = skateSample(), rig = Array.from({ length: 16 }, () => new Matrix4());
    const previous = [new Vector3(), new Vector3()], velocity = [new Vector3(), new Vector3()];
    const current = new Vector3(), change = new Vector3();
    for (let frame = 0; frame < 16 * 120; frame++) {
      const t = 91 + frame / 120;
      const s = sample(t, kit);
      skatePose(rig, s, kit);
      turn.setFromAxisAngle(up, s.yaw);
      for (const [i, id] of [0, 2].entries()) {
        current.setFromMatrixPosition(rig[id]).applyQuaternion(turn);
        current.x += s.x;
        current.y += s.y;
        current.z += s.z;
        change.subVectors(current, previous[i]).multiplyScalar(120);
        if (frame > 1) assert(change.distanceTo(velocity[i]) < 2.8);
        velocity[i].copy(change);
        previous[i].copy(current);
      }
    }
  }
});

test('stock panorama frames the whole lead rider over the bowl lip and controls', () => {
  const sample = skateSample(), run = sequence(21);
  const hull = buildLiner(), bowl = ridingSurface();
  const material = new MeshBasicMaterial(), obstacles = [new Mesh(hull[0], material), new Mesh(bowl, material)];
  const ray = new Raycaster(), view = new Vector3(), target = new Vector3();
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  for (const aspect of [1280 / 720, 390 / 844, 360 / 900]) {
    const camera = new PerspectiveCamera(38, aspect, 0.085, 4500);
    const liner = new Group();
    for (const [start, end] of [[92.55, 98.15], [99.15, 100.65]]) {
      for (let t = start; t <= end; t += 1 / 28) {
        const s = voyage(run, t, aspect, 0, t, -9.6);
        camera.position.set(s.cameraX, s.eye, s.cameraZ);
        camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
        camera.fov = s.fov;
        camera.setViewOffset(aspect, 1, 0, 0.5 - s.horizon, aspect, 1);
        camera.updateMatrixWorld(true);
        const { pitch, roll, heave } = shipMotion(t);
        liner.position.set(s.shipX, -9.6 + heave, lane);
        liner.rotation.set(pitch, Math.PI, roll, 'YXZ');
        liner.updateMatrixWorld(true);
        view.copy(camera.position);
        liner.worldToLocal(view);
        const rider = sample(t, skaters[0]);
        skatePose(rig, rider, skaters[0]);
        const feet = new Vector3(rider.x, rider.y, rider.z);
        const head = new Vector3(0, 0.15, 0).applyMatrix4(rig[2])
          .applyAxisAngle(up, rider.yaw).add(feet);
        const deck = liner.localToWorld(feet.clone()).project(camera);
        const face = liner.localToWorld(head.clone()).project(camera);
        assert(Math.abs(deck.x) < 0.87 && Math.abs(face.x) < 0.87,
          `portrait width at ${t.toFixed(3)}, aspect ${aspect}: ${deck.x.toFixed(3)}/${face.x.toFixed(3)}`);
        assert(face.y < 0.58 && deck.y > -0.47 && face.y - deck.y > 0.115);
        for (const point of [head, feet]) {
          target.subVectors(point, view);
          ray.far = target.length() - 0.046;
          ray.set(view, target.normalize());
          assert.equal(ray.intersectObjects(obstacles).length, 0, `clear rider at ${t.toFixed(3)}, aspect ${aspect}`);
        }
      }
    }
  }
  for (const geometry of [...hull, bowl]) geometry.dispose();
  material.dispose();
});

test('skate moves can be sampled out of order and repeat with the oncoming voyage', () => {
  const samples = skaters.map(() => skateSample());
  function frame(t) {
    return samples.map((sample, i) => {
      const s = sample(t, skaters[i]);
      return [s.x, s.y, s.z, Math.cos(s.yaw), Math.sin(s.yaw), ...s.board, s.cushion, s.wheel];
    });
  }
  for (const t of [91.6, 94.8, 96.9, 99.87, 100.11, 101.6]) {
    const now = frame(t);
    frame(t + 1.66);
    assert.deepEqual(frame(t), now);
    for (const [i, row] of frame(t + voyagePeriod).entries())
      row.forEach((v, j) => close(v, now[i][j], 1e-8));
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
  assert(park.visible && !actors.visible, 'the distant bowl still closes the hull cutout');
  skate.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(freed.size, resources.size);
  assert([...freed.values()].every((count) => count === 1));
});
