import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { guestList } from './deck.js';
import { illumination } from './illumination.js';
import { buildLiner } from './linerModel.js';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPoser } from './passengerPose.js';
import { passengers } from './passengers.js';
import { deckActivities, socialGuests, socialSeats } from './socialDeck.js';
import { skateSample, skaters } from './skateMotion.js';
import { park, parkRadius } from './skateTerrain.js';
import { sequence } from './travelling.js';
import { lane, shipMotion, voyage, voyagePeriod } from './voyage.js';

const matrices = () => Array.from({ length: 16 }, () => new Matrix4());

test('the pool pair exchanges greetings, alternates gestures, and separates', () => {
  const activities = deckActivities(voyagePeriod);
  const [host, companion] = socialGuests;
  const states = [{}, {}], replies = [[], []];
  for (let t = 7; t < 34; t += 0.025) {
    for (const [i, p] of [host, companion].entries()) {
      const state = activities.sample(p, t, states[i]);
      if (Math.abs(state.hand) > 0.3) replies[i].push(t);
      if (state.partner) assert.equal(state.partner, [companion, host][i].id + 1);
    }
    const [a, b] = states;
    assert(Math.hypot(a.x - b.x, a.z - b.z) > 1.12);
  }
  assert(replies[0][0] > host.start && replies[1][0] - replies[0][0] > 0.85);
  assert(replies[0].some(t => t > replies[1][0] + 1));
  assert(replies[1].at(-1) < 20);
  assert.equal(activities.sample(host, 43, {}).activity, 'seated');
  assert.equal(activities.sample(companion, 35, {}).activity, 'rhythm');
  assert.equal(activities.sample(host, 50, {}).activity, 'walk');
});

test('passing walkers reserve a partner on the same deck, admit a third and resume walking', () => {
  const walk = passengerWalk(voyagePeriod, true);
  const people = new Map(walk.agents.map(p => [p.id, p]));
  const states = new Map(walk.agents.map(p => [p.id, {}]));
  const history = new Map(), maximum = new Map();
  for (let t = 0; t < voyagePeriod - 20; t += 1 / 48) {
    const now = walk.at(t);
    for (const p of walk.agents) walk.sample(p, now, states.get(p.id));
    for (const [i, p] of walk.agents.entries()) {
      const s = states.get(p.id);
      for (let j = 0; j < i; j++) if (p.route === walk.agents[j].route) {
        const other = states.get(walk.agents[j].id);
        const d = Math.hypot(s.x - other.x, s.z - other.z);
        assert(d > 0.675, 'spacing between passengers on the same promenade');
      }
      if (!s.partner) continue;
      assert(!p.route.stairs && p.route.y >= 15);
      const partner = people.get(s.partner - 1);
      assert.equal(p.route, partner.route);
      assert.notEqual(p, partner);
      if (Math.abs(s.hand) > (maximum.get(p.id) ?? 0)) maximum.set(p.id, Math.abs(s.hand));
      if (!history.has(p.id)) history.set(p.id, new Set());
      history.get(p.id).add(s.meetingSize);
    }
  }
  for (const i of [6, 7, 11]) {
    assert(history.get(i).has(3), 'three walkers share the encounter');
    assert(maximum.get(i) > 0.22, `walker ${i + 1} actually gestures`);
    assert.equal(walk.sample(people.get(i), walk.at(92), {}).partner, 0);
  }
  function frame(t) {
    const at = walk.at(t);
    return walk.agents.map(person => walk.sample(person, at, {}));
  }
  const first = frame(83.25);
  frame(127);
  assert.deepEqual(frame(83.25), first);
  assert.deepEqual(frame(voyagePeriod + 83.25), first);
});

test('a seat has one owner, both feet hold through transfer, and the knees stay articulated', () => {
  const activities = deckActivities(voyagePeriod), pose = passengerPoser();
  const rig = matrices(), hip = new Vector3(), knee = new Vector3(), ankle = new Vector3();
  for (const person of socialGuests) {
    let seatFrames = 0, last;
    for (let t = person.start; t < person.start + person.period; t += 0.025) {
      const s = activities.sample(person, t, {});
      const { seat } = s.segment;
      if (!seat) continue;
      const feet = pose(rig, activities, person, s, t);
      seatFrames++;
      assert(s.speed === 0 && feet.every(f => f.planted && Math.abs(f.sole.y) < 1e-8));
      const mark = feet.map(f => f.sole.toArray());
      if (last) assert.deepEqual(mark, last);
      last = mark;
      for (const i of [7, 13]) {
        hip.setFromMatrixPosition(rig[i]);
        knee.setFromMatrixPosition(rig[i + 1]);
        ankle.setFromMatrixPosition(rig[i + 2]);
        assert(Math.abs(hip.distanceTo(knee) - 0.448) < 0.001);
        assert(Math.abs(knee.distanceTo(ankle) - 0.434) < 0.001);
      }
      if (s.activity === 'seated') {
        const pelvis = rig[0].elements;
        assert(s.y + pelvis[13] * person.scale > socialSeats[seat].top + 0.085);
        for (const other of socialGuests.filter(p => p !== person))
          assert.notEqual(activities.sample(other, t, {}).segment.seat, seat);
      }
    }
    assert.equal(seatFrames > 100, person.name === 'Pool guest' || person.name === 'Bar guest');
  }
});

test('new activities keep away from existing guests, pool, skate track and route camera', () => {
  const activities = deckActivities(voyagePeriod);
  const places = guestList().filter(p => p.y < 6);
  const walk = passengerWalk(voyagePeriod);
  const run = sequence(21), viewpoint = new Vector3(), rotation = new Quaternion(), euler = new Euler();
  const states = socialGuests.map(() => ({}));
  for (let t = 0; t < voyagePeriod; t += 0.074) {
    const now = walk.at(t);
    for (const [i, person] of socialGuests.entries()) {
      const s = activities.sample(person, t, states[i]);
      for (const p of places)
        assert(Math.hypot(s.x - p.x, s.z - p.z) > 0.79, `${person.name} and deck guest ${p.index + 1} at ${t.toFixed(2)}`);
      for (const p of walk.agents.filter(p => p.route.stairs)) {
        const v = walk.sample(p, now, {});
        assert(Math.hypot(s.x - v.x, s.z - v.z) > 0.81);
      }
      for (let j = 0; j < i; j++)
        assert(Math.hypot(s.x - states[j].x, s.z - states[j].z) > 0.91);
      if (s.x < 0)
        assert(((s.x + 31.69) / 2.71) ** 2 + (s.z / 4.85) ** 2 > 1, `${socialGuests[i].name} outside the pool at ${t.toFixed(2)}`);
      else
        assert(s.x > park.min && s.x < park.max && parkRadius(s.x, s.z) > 1.1);
    }
    if (t > 121) continue;
    const motion = shipMotion(t);
    rotation.setFromEuler(euler.set(motion.pitch, Math.PI, motion.roll, 'YXZ')).invert();
    for (const aspect of [1280 / 720, 390 / 844]) {
      const camera = voyage(run, t, aspect, 0, t, -9.6);
      viewpoint.set(camera.cameraX - camera.shipX, camera.eye + 9.6 - motion.heave, camera.cameraZ - lane)
        .applyQuaternion(rotation);
      if (viewpoint.y > 7.7) continue;
      for (const [i, s] of states.entries())
        assert(viewpoint.distanceTo(new Vector3(s.x, 6.7, s.z)) > 1.03,
          `lens clearance for ${socialGuests[i].name} at ${t.toFixed(2)}`);
    }
  }
});

test('spectator follows the rider in ship coordinates and responds after takeoff', () => {
  const activities = deckActivities(voyagePeriod), sample = skateSample();
  const person = socialGuests.find(p => p.name === 'Bow spectator');
  let visibleReaction = false;
  for (let t = 94.85; t < 101.2; t += 0.025) {
    const s = activities.sample(person, t, {});
    assert.equal(s.activity, 'watch');
    const rider = sample(t, skaters[0]);
    const heading = Math.atan2(rider.x - s.x, rider.z - s.z);
    const error = heading - (s.yaw + s.look);
    assert(Math.abs(Math.atan2(Math.sin(error), Math.cos(error))) < 0.52);
    if (s.hand > 0.45) {
      assert(sample(t - 0.23, skaters[0]).air > 0.23);
      visibleReaction = true;
    }
  }
  assert(visibleReaction);
});

test('the added guests reuse procedural meshes and are seekable across resize and disposal', async () => {
  const liner = new Group();
  const people = passengers(liner, illumination(0).u);
  const extras = liner.getObjectByName('Social guests').children;
  const walkers = liner.getObjectByName('Walking passengers').children.filter(m => !m.isInstancedMesh);
  assert.equal(walkers.length, 24);
  assert.equal(extras.length, socialGuests.length);
  assert(extras.every(m => walkers.some(w => w.geometry === m.geometry)));
  await MeshoptSimplifier.ready;
  function frame(t) {
    const radio = { beat: 88.4, bass: 0.4, mid: 0.32 };
    people.update(t, -19, 7, 4, true, radio);
    return extras.map(m => [
      ...m.position, m.rotation.y,
      ...m.material.uniforms.rig.value.flatMap(b => b.toArray()),
      ...m.material.uniforms.digitRig.value.flatMap(b => b.toArray()),
    ]);
  }
  const before = frame(44.2), after = frame(44.2 + voyagePeriod);
  for (const [i, row] of before.entries()) {
    // The aft guests see the same route state. A running radio supplies the
    // beat separately from the route clock.
    assert(row.slice(0, 4).every((v, j) => Math.abs(v - after[i][j]) < 1e-8));
  }
  people.update(100, 0, 0, 0, false);
  assert.deepEqual(frame(44.2), before);
  const disposed = [];
  for (const m of extras) m.material.addEventListener('dispose', () => disposed.push(m.name));
  people.dispose();
  assert.equal(liner.children.length, 0);
  assert.equal(new Set(disposed).size, extras.length);
});

test('the deck mesh supports the new routes and posing keeps articulated hands and shoes clear', () => {
  const geometry = buildLiner();
  const floor = [];
  for (const g of geometry) {
    const { position } = g.attributes;
    const ids = g.index.array;
    for (let i = 0; i < ids.length; i += 3) {
      const corners = [ids[i], ids[i + 1], ids[i + 2]];
      if (corners.every(j => Math.abs(position.getY(j) - 5) < 0.0003))
        floor.push(corners.map(j => [position.getX(j), position.getZ(j)]));
    }
    g.dispose();
  }
  function supported(x, z) {
    return floor.some((corners) => {
      const signs = corners.map(([a, b], i) => {
        const [c, d] = corners[(i + 1) % 3];
        return (x - a) * (d - b) - (z - b) * (c - a);
      });
      return signs.every(v => v >= -1e-6) || signs.every(v => v <= 1e-6);
    });
  }
  const activities = deckActivities(voyagePeriod), pose = passengerPoser(), rig = matrices();
  const shoe = new Vector3(), wrist = new Vector3(), joint = new Vector3(), shoulder = new Vector3();
  for (const person of socialGuests) {
    let last;
    for (let step = 0; step < (person.period + 0.1) * 60; step++) {
      const t = person.start + step / 60;
      const s = activities.sample(person, t, {});
      pose(rig, activities, person, s, t);
      const c = Math.cos(s.yaw), d = Math.sin(s.yaw);
      for (const [i, j, side] of [[4, 9, -1], [10, 15, 1]]) {
        wrist.setFromMatrixPosition(rig[i + 2]);
        joint.setFromMatrixPosition(rig[i + 1]);
        shoulder.setFromMatrixPosition(rig[i]);
        assert(Math.abs(wrist.distanceTo(joint) - 0.264) < 1e-7);
        assert(Math.abs(joint.distanceTo(shoulder) - 0.32) < 1e-7);
        assert(wrist.x * side > 0.19, `${person.name}: wrist stays outside the torso`);
        for (const z of [-0.087, 0.046, 0.178]) {
          shoe.set(0, -0.084, z).applyMatrix4(rig[j]).multiplyScalar(person.scale);
          const x = s.x + c * shoe.x + d * shoe.z;
          const depth = s.z + c * shoe.z - d * shoe.x;
          assert(supported(x, depth), `${person.name} has deck under the shoe`);
          assert(shoe.y > -0.023, `${person.name}: shoe above deck at ${t.toFixed(2)}`);
        }
      }
      const wrists = [6, 12].map(i => {
        wrist.setFromMatrixPosition(rig[i]).multiplyScalar(person.scale);
        return new Vector3(s.x + c * wrist.x + d * wrist.z, s.y + wrist.y, s.z + c * wrist.z - d * wrist.x);
      });
      if (last)
        assert(wrists.every((w, i) => w.distanceTo(last[i]) < 0.16),
          `${person.name}: arms stay continuous at ${t.toFixed(2)}`);
      last = wrists;
    }
  }
});
