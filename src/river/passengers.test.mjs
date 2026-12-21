import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, Triangle, Vector3 } from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { guestList } from './deck.js';
import { illumination } from './illumination.js';
import { buildLiner } from './linerModel.js';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPoser } from './passengerPose.js';
import { boardingPause, foredeckGuest, passengerReactions } from './passengerReactions.js';
import { galleryRoute, passengerRoutes, stair, stairSurface } from './passengerRoutes.js';
import { passengers } from './passengers.js';
import { skaters } from './skateMotion.js';
import { voyagePeriod } from './voyage.js';

function triangles(geometries, callback) {
  for (const { attributes, index } of geometries) {
    const a = attributes.position.array, ids = index.array;
    for (let i = 0; i < ids.length; i += 3) callback(a, ids[i] * 3, ids[i + 1] * 3, ids[i + 2] * 3);
  }
}

function slice(geometries, y) {
  const segments = [];
  triangles(geometries, (a, i, j, k) => {
    const cross = [];
    for (const [s, t] of [[i, j], [j, k], [k, i]]) {
      if ((a[s + 1] > y) === (a[t + 1] > y)) continue;
      const f = (y - a[s + 1]) / (a[t + 1] - a[s + 1]);
      cross.push([a[s] + f * (a[t] - a[s]), a[s + 2] + f * (a[t + 2] - a[s + 2])]);
    }
    if (cross.length === 2) segments.push(cross);
  });
  return segments;
}

function support(geometries, y) {
  const surfaces = [];
  triangles(geometries, (a, i, j, k) => {
    if ([i, j, k].every((v) => Math.abs(a[v + 1] - y) < 0.0003))
      surfaces.push([i, j, k].map((v) => [a[v], a[v + 2]]));
  });
  return (x, z) => surfaces.some((vertices) => {
    let plus = false, minus = false;
    for (let i = 0; i < 3; i++) {
      const [a, b] = vertices[i], [c, d] = vertices[(i + 1) % 3];
      const cross = (c - a) * (z - b) - (d - b) * (x - a);
      plus ||= cross > 0.000001;
      minus ||= cross < -0.000001;
    }
    return plus !== minus;
  });
}

function clearance(x, z, [[a, b], [c, d]]) {
  const dx = c - a, dz = d - b;
  const f = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a + f * dx - x, b + f * dz - z);
}

test('the promenades and bypasses have deck under both feet and avoid the built liner', () => {
  const geometry = buildLiner();
  const point = new Vector3();
  for (const route of [...passengerRoutes, galleryRoute].filter(({ stairs }) => !stairs)) {
    const hasPlanks = support(geometry, route.y);
    const levels = [0.13, 0.35, 0.72, 0.99, 1.31, 1.66];
    if (route === galleryRoute) levels.push(0.3431, 0.6655, 1.04, 1.85);
    const obstacles = levels.flatMap((height) => slice(geometry, route.y + height));
    const minimum = route === galleryRoute ? 0.35 : route.y === 12.13 ? 0.266 : 0.29;
    for (const { start, length, path } of route.edges) {
      for (let d = 0; d < length; d += 0.09) {
        const { x, z } = path.sample(start + d, point);
        for (const [dx, dz] of [[0, 0], [0.14, 0], [-0.14, 0], [0, 0.14], [0, -0.14]])
          assert(hasPlanks(x + dx, z + dz), `deck ${route.y}, ${x}, ${z}`);
        for (const segment of obstacles)
          assert(clearance(x, z, segment) >= minimum, `clearance on deck ${route.y}, ${x}, ${z}`);
      }
    }
  }
  for (const side of [-1, 1]) {
    const z = side * stair.sideZ;
    for (let i = 0; i < stair.count; i++) {
      const x = stair.firstX - 0.107 + stair.run * i;
      const y = stair.firstY + stair.rise * i + 0.026;
      assert(Math.abs(stairSurface(x) - y) < 1e-8);
      const hasTreads = support(geometry, y);
      for (const dz of [-0.63, -0.25, 0.25, 0.63]) assert(hasTreads(x, z + dz));
    }
    assert(support(geometry, 5)((stair.bridgeStart + stair.bridgeEnd) / 2, z));
    assert(support(geometry, stair.landingY)(-39.88, z));
    // There is a gap through the transom in both stair lanes, and the rail
    // remains across the middle of the stern.
    const rail = slice(geometry, 5 + 1.03 * 0.33);
    for (const dz of [-0.42, 0.42])
      assert(rail.every((edge) => clearance(-35.31, z + dz, edge) > 0.26));
    assert(rail.some((edge) => clearance(-35.31, 0, edge) < 0.03));
  }
  for (const g of geometry) g.dispose();
});

test('gallery walkers reach both sides and the stem with clearance in the live cast', () => {
  const walk = passengerWalk(voyagePeriod, true, { boardingPause, foredeckId: foredeckGuest.id });
  const people = walk.agents.filter(person => person.route === galleryRoute);
  assert.deepEqual(people.map(person => person.id), [22, 23, 24, 25, 26, 27]);

  const geometry = buildLiner(), y = galleryRoute.y;
  const hasPlanks = support(geometry, y);
  // Bin the gallery triangles by metre along the ship. Include both rails
  // and braces so the animated joints are checked at their actual heights.
  const bins = new Map(), margin = 0.22;
  triangles(geometry, (a, ...indices) => {
    const points = indices.map(i => new Vector3().fromArray(a, i));
    if (Math.max(...points.map(p => p.y)) <= y + 0.001 ||
        Math.min(...points.map(p => p.y)) > y + 2.1) return;
    const face = new Triangle(...points);
    const min = Math.floor(Math.min(...points.map(p => p.x)) - margin);
    const max = Math.floor(Math.max(...points.map(p => p.x)) + margin);
    for (let x = min; x <= max; x++) {
      if (!bins.has(x)) bins.set(x, []);
      bins.get(x).push(face);
    }
  });
  const dancers = guestList().filter(person => person.y === y);
  const pose = passengerPoser(), rig = Array.from({ length: 16 }, () => new Matrix4());
  const reactions = passengerReactions();
  const states = people.map(() => ({}));
  const history = people.map(() => ({
    zones: new Set(), goals: new Set(), shoes: [], waitFrames: 0, waits: new Set(), yielded: 0,
  }));
  const point = new Vector3(), nearest = new Vector3(), up = new Vector3(0, 1, 0);
  const samples = [
    [0, 0, 0, 0, 0.18], [2, 0, 0.1, 0, 0.11],
    [4, 0, 0, 0, 0.08], [5, 0, 0, 0, 0.075], [6, 0, -0.07, 0, 0.045],
    [10, 0, 0, 0, 0.08], [11, 0, 0, 0, 0.075], [12, 0, -0.07, 0, 0.045],
    [6, 0, -0.13, 0, 0.042], [12, 0, -0.13, 0, 0.042],
    [8, 0, 0, 0, 0.075], [14, 0, 0, 0, 0.075],
  ];
  for (let f = 2; f < (voyagePeriod - 0.05) * 30; f++) {
    const time = f / 30 - 19.5, local = walk.at(time);
    for (const [i, person] of people.entries()) {
      const s = walk.sample(person, local, states[i]), record = history[i];
      s.yaw += s.turn;
      reactions.wave(person, time, s);
      const feet = pose(rig, walk, person, s, local);
      if (s.speed > 0.3) {
        if (s.x > 30) record.zones.add('stem');
        if (s.x > 0 && s.x < 22 && Math.abs(s.z) > 8.8) record.zones.add(Math.sign(s.z));
      }
      if (s.wait) {
        record.goals.add(s.goal);
        record.waitFrames++;
      } else if (record.waitFrames) {
        record.waits.add(record.waitFrames);
        record.waitFrames = 0;
      }
      if (s.yielding && s.speed > 0.05) record.yielded++;
      for (let j = 0; j < i; j++)
        assert(Math.hypot(s.x - states[j].x, s.z - states[j].z) >= 0.675, 'gallery headway');
      for (const dancer of dancers)
        assert(Math.hypot(s.x - dancer.x, s.z - dancer.z) > 1.3, 'clear of the balcony dancers');

      for (const [joint, x, height, z, radius] of samples) {
        point.set(x, height, z).applyMatrix4(rig[joint]).multiplyScalar(person.scale)
          .applyAxisAngle(up, s.yaw).add(s);
        for (const face of bins.get(Math.floor(point.x)) ?? []) {
          face.closestPointToPoint(point, nearest);
          assert(point.distanceToSquared(nearest) > (radius * person.scale) ** 2,
            `gallery obstruction at joint ${joint}, passenger ${person.id}, time ${time}`);
        }
      }
      for (const [side, joint] of [9, 15].entries()) {
        for (const z of [-0.078, 0.052, 0.176]) {
          for (const x of [-0.058, 0.058]) {
            point.set(x, -0.084, z).applyMatrix4(rig[joint]).multiplyScalar(person.scale)
              .applyAxisAngle(up, s.yaw).add(s);
            assert(hasPlanks(point.x, point.z), 'the gallery stays under the shoes');
          }
        }
        if (!feet[side].planted) continue;
        point.copy(feet[side].sole).multiplyScalar(person.scale).applyAxisAngle(up, s.yaw).add(s);
        const contact = 2 * Math.floor((s.pace - side) / 2) + side;
        const prior = record.shoes[side];
        if (prior?.contact === contact) assert(point.distanceTo(prior.point) < 0.002, 'planted gallery shoe');
        if (prior?.contact !== contact)
          record.shoes[side] = { contact, point: point.clone() };
      }
    }
  }
  for (const record of history) {
    assert.equal(record.zones.size, 3);
    assert(record.goals.size >= 3 && record.waits.size >= 3);
  }
  assert(history.some(record => record.yielded > 20));
  for (const g of geometry) g.dispose();
});

test('passengers pick goals and branches, slow for company and keep their spacing for a full lap', () => {
  const walk = passengerWalk(voyagePeriod);
  const state = walk.agents.map(() => ({}));
  const previous = walk.agents.map(() => ({}));
  const reached = walk.agents.map(() => new Set());
  const bypasses = new Set();
  let yielding = 0, stops = 0;
  for (let t = -19.45; t < voyagePeriod - 19.55; t += 1 / 48) {
    const now = walk.at(t);
    for (const [id, person] of walk.agents.entries()) {
      const s = walk.sample(person, now, state[id]), p = previous[id];
      if (s.wait) {
        reached[id].add(s.goal);
        assert(s.speed < 0.1);
        stops++;
      }
      if (s.yielding) yielding++;
      if (s.edge === person.route.nodes.length && person.route.edges.length > person.route.nodes.length)
        bypasses.add(person.route.y);
      if (p.yaw != null) {
        assert(Math.abs(p.yaw - s.yaw) < 2.56 / 48);
        assert(Math.hypot(p.x - s.x, p.z - s.z) < 1.34 / 48);
      }
      for (let j = 0; j < id; j++) if (person.route === walk.agents[j].route)
        assert(Math.hypot(s.x - state[j].x, s.z - state[j].z) >= 0.675);
      Object.assign(p, s);
    }
  }
  assert(reached.every((goals) => goals.size >= 2));
  assert.deepEqual([...bypasses].sort(), [15.37, 18.35]);
  assert(yielding > 0 && stops > 0);
});

test('planted shoes hold their mark, roll above the deck and land on stair treads', () => {
  const walk = passengerWalk(voyagePeriod), pose = passengerPoser();
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  const point = new Vector3(), state = {}, previous = new Map(), steps = new Set();
  for (let t = 0; t < voyagePeriod - 19.55; t += 0.057) {
    const now = walk.at(t);
    for (const person of walk.agents) {
      walk.sample(person, now, state);
      const feet = pose(rig, walk, person, state, now);
      const c = Math.cos(state.yaw), s = Math.sin(state.yaw);
      for (let i = 0; i < 2; i++) {
        const foot = feet[i], j = 7 + 6 * i, scale = person.scale;
        const x = state.x + (c * foot.sole.x + s * foot.sole.z) * scale;
        const z = state.z + (c * foot.sole.z - s * foot.sole.x) * scale;
        const y = state.y + foot.sole.y * scale;
        const key = 2 * person.id + i;
        const contact = 2 * Math.floor((state.pace - i) / 2) + i;
        if (foot.planted) {
          const last = previous.get(key);
          if (last?.contact === contact)
            assert(Math.hypot(last.x - x, last.z - z) < 0.002, `sliding foot ${key} at ${t}`);
          previous.set(key, { contact, x, z });
          if (person.route.stairs && y > 1.2 && y < 5) steps.add(y.toFixed(3));
        }
        let gap = Infinity;
        for (const heelToToe of [-0.087, -0.044, 0.05, 0.1, 0.152, 0.193]) {
          point.set(0, -0.084, heelToToe).applyMatrix4(rig[j + 2]).multiplyScalar(scale);
          const surface = person.route.stairs ? stairSurface(state.x + c * point.x + s * point.z) : state.y;
          gap = Math.min(gap, state.y + point.y - surface);
        }
        assert(gap >= -0.025, `foot penetrated ${person.id} at ${t}: ${gap}`);
        if (foot.planted) assert(gap < 0.012);
        point.setFromMatrixPosition(rig[j + 1]);
        assert(Math.abs(foot.ankle.distanceTo(point) - 0.434) < 0.002);
      }
    }
  }
  assert.equal(steps.size, 20);
});

test('knees and arms retain clearance at risers, the boarding gate and narrow promenade rails', () => {
  const walk = passengerWalk(voyagePeriod, true, { boardingPause, foredeckId: foredeckGuest.id });
  const pose = passengerPoser(), reactions = passengerReactions();
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  const geometry = buildLiner(), faces = [];
  triangles(geometry, (positions, a, b, c) => {
    const points = [a, b, c].map(i => new Vector3().fromArray(positions, i));
    if (points.every(p => p.x < -34) || points.every(p => p.y > 12.6 && p.y < 13.3))
      faces.push(new Triangle(...points));
  });
  for (const mesh of geometry) mesh.dispose();
  const up = new Vector3(0, 1, 0), point = new Vector3(), nearest = new Vector3();
  const intervals = [
    { id: 17, start: 22.8, end: 24.0, joints: [[8, 0, 0.075], [14, 0, 0.075]] },
    { id: 17, start: 30.1, end: 31.0, joints: [[8, 0, 0.075], [14, 0, 0.075]] },
    { id: 16, start: 48.0, end: 50.0, joints: [[8, 0, 0.075], [14, 0, 0.075]] },
    { id: 17, start: 181.4, end: 182.0, joints: [[5, 0, 0.075], [6, -0.07, 0.045], [6, -0.13, 0.042]] },
    { id: 2, start: 60.8, end: 61.5, joints: [[5, 0, 0.075], [6, -0.07, 0.045], [6, -0.13, 0.042]] },
    { id: 0, start: 258.8, end: 259.4, joints: [[11, 0, 0.075], [12, -0.07, 0.045], [12, -0.13, 0.042]] },
  ];
  for (const { id, start, end, joints } of intervals) {
    const person = walk.agents.find(p => p.id === id);
    for (let frame = Math.ceil(start * 60); frame <= end * 60; frame++) {
      const time = frame / 60, now = walk.at(time), state = walk.sample(person, now, {});
      state.yaw += state.turn;
      reactions.wave(person, time, state);
      pose(rig, walk, person, state, now);
      for (const [joint, offset, radius] of joints) {
        point.set(0, offset, 0).applyMatrix4(rig[joint]).multiplyScalar(person.scale)
          .applyAxisAngle(up, state.yaw).add(state);
        for (const face of faces) {
          face.closestPointToPoint(point, nearest);
          assert(point.distanceToSquared(nearest) >= (radius * person.scale) ** 2,
            `passenger ${id}, joint ${joint} at ${time}s`);
        }
      }
    }
  }
});

test('a close greeting keeps the fingertips clear of the listener’s chest', () => {
  const walk = passengerWalk(voyagePeriod, true, { boardingPause, foredeckId: foredeckGuest.id });
  const pose = passengerPoser(), rig = Array.from({ length: 16 }, () => new Matrix4());
  const [speaker, listener] = [14, 12].map(id => walk.agents.find(p => p.id === id));
  const up = new Vector3(0, 1, 0), fingertip = new Vector3(), chest = new Vector3();
  let greetings = 0;
  for (let frame = 113 * 60; frame < 115 * 60; frame++) {
    const now = walk.at(frame / 60);
    const a = walk.sample(speaker, now, {}), b = walk.sample(listener, now, {});
    a.yaw += a.turn;
    b.yaw += b.turn;
    if (a.partner !== listener.id + 1 || Math.hypot(a.x - b.x, a.z - b.z) >= 0.9 || a.hand < 0.45) continue;
    if (a.hand > 0.60) greetings++;
    pose(rig, walk, speaker, a, now);
    fingertip.set(0, -0.13, 0).applyMatrix4(rig[12]).multiplyScalar(speaker.scale)
      .applyAxisAngle(up, a.yaw).add(a);
    pose(rig, walk, listener, b, now);
    chest.set(0, 0.32, 0).applyMatrix4(rig[1]).multiplyScalar(listener.scale)
      .applyAxisAngle(up, b.yaw).add(b);
    assert(fingertip.distanceTo(chest) > 0.042 * speaker.scale + 0.146 * listener.scale);
  }
  assert(greetings > 15);
});

test('full steps drive opposite wrists and counter-rotate the chest on decks and stairs', () => {
  const walk = passengerWalk(voyagePeriod), pose = passengerPoser(), state = {};
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  const samples = new Map(walk.agents.map(({ id }) =>
    [id, { phases: [0, 0], ascents: 0, descents: 0, turns: 0, stops: 0 }]));
  for (let t = 0; t < voyagePeriod - 20; t += 1 / 30) {
    const now = walk.at(t);
    for (const person of walk.agents) {
      walk.sample(person, now, state);
      pose(rig, walk, person, state, now);
      const sample = samples.get(person.id), stairs = person.route.stairs;
      const stride = rig[9].elements[14] - rig[15].elements[14];
      const reach = rig[6].elements[14] - rig[12].elements[14];
      if (state.wait && state.speed < 0.003) {
        assert(Math.abs(reach) < 0.075, `the arms settle on a pause: ${person.id} at ${t.toFixed(3)}s (${reach})`);
        sample.stops++;
      }
      if (state.wait || state.speed < (stairs ? 0.34 : 0.74) ||
          Math.abs(stride) < (stairs ? 0.146 : 0.22)) continue;
      if (stairs) {
        if (state.y <= 1.65 || state.y >= 4.5) continue;
        if (Math.sin(state.yaw) > 0) sample.ascents++;
        else sample.descents++;
      }
      assert(reach * Math.sign(stride) < (stairs ? -0.035 : -0.085),
        `passenger ${person.id + 1} at ${t.toFixed(2)} s`);
      // Remove the direction of gaze to measure the gait's torso twist.
      const heading = (i) => Math.atan2(rig[i].elements[8], rig[i].elements[10]);
      const hips = heading(0) - 0.14 * state.look;
      const chest = heading(1) - 0.34 * state.look;
      if (hips * chest < 0) sample.turns++;
      sample.phases[Number(stride > 0)]++;
    }
  }
  for (const { id, route } of walk.agents) {
    const { phases, ascents, descents, turns, stops } = samples.get(id);
    assert(phases.every((n) => n > 100) && stops > 0);
    assert(turns > 0.98 * (phases[0] + phases[1]));
    if (route.stairs) assert(ascents > 100 && descents > 100);
  }
});

test('pause, seeks and subsequent laps give the same navigation and foot poses', () => {
  const walk = passengerWalk(voyagePeriod), other = passengerWalk(voyagePeriod);
  const pose = passengerPoser(), state = {}, rig = Array.from({ length: 16 }, () => new Matrix4());
  function at(w, t) {
    const now = w.at(t);
    return w.agents.map((person) => {
      w.sample(person, now, state);
      pose(rig, w, person, state, now);
      return [state.x, state.y, state.z, ...rig.flatMap((m) => m.elements)];
    });
  }
  const initial = at(walk, 84.28);
  assert.deepEqual(at(walk, 84.28), initial);
  at(walk, 218.5);
  assert.deepEqual(at(walk, 84.28), initial);
  assert.deepEqual(at(other, 84.28), initial);
  const later = at(walk, 84.28 + voyagePeriod);
  for (let i = 0; i < initial.length; i++) for (let j = 0; j < initial[i].length; j++)
    assert(Math.abs(initial[i][j] - later[i][j]) < 1e-9);
});

test('wardrobes are shared, use a reduced distant mesh and dispose with the liner', async () => {
  const liner = new Group();
  const walking = passengers(liner, illumination(0).u);
  const model = liner.getObjectByName('Walking passengers');
  const actors = model.children.filter((node) => !node.isInstancedMesh);
  assert.equal(actors.length, 24);
  for (const id of [...Array.from({ length: 18 }, (_, i) => i + 1), 23, 24, 25, 26, 27, 28])
    assert(actors.some(actor => actor.name === 'Walking passenger ' + id));
  assert.equal(guestList().length, 58);
  assert.equal(skaters.length, 3);
  const near = new Set(actors.map((actor) => actor.geometry));
  assert.equal(near.size, 7);
  const resources = new Set([...near, ...model.children.map((mesh) => mesh.material), model.children.at(-1).geometry]);
  await MeshoptSimplifier.ready;
  walking.update(84, 0, 24, 76, true);
  if (MeshoptSimplifier.supported) {
    const far = new Set(actors.map((actor) => actor.geometry));
    assert.equal(far.size, 7);
    for (const g of far) {
      assert(!near.has(g));
      assert(g.index.count < [...near].find((item) => item.attributes.position === g.attributes.position).index.count * 0.80);
      resources.add(g);
    }
  }
  const disposed = [];
  for (const resource of resources) resource.addEventListener('dispose', () => disposed.push(resource));
  walking.dispose();
  assert.equal(liner.children.length, 0);
  assert.equal(disposed.length, resources.size);
  assert.equal(new Set(disposed).size, resources.size);
});
