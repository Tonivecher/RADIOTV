import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPoser } from './passengerPose.js';
import { boardingPause, foredeckGuest, passengerReactions } from './passengerReactions.js';
import { galleryRoute, stair, stairSurface } from './passengerRoutes.js';
import { performer } from './performer.js';
import { deckActivities, socialGuests } from './socialDeck.js';
import { voyagePeriod } from './voyage.js';

const up = new Vector3(0, 1, 0);
const jointIds = [0, 2, 6, 8, 12, 14];

function cast(galleryOnly = false, live = galleryOnly) {
  const walk = passengerWalk(voyagePeriod, true, live ? { boardingPause, foredeckId: foredeckGuest.id } : {});
  const activities = deckActivities(voyagePeriod);
  const reactions = passengerReactions();
  const pose = passengerPoser();
  const people = galleryOnly ? walk.agents.filter(p => p.route === galleryRoute) : [...walk.agents, ...socialGuests];
  const state = people.map(() => ({}));
  const rig = Array.from({ length: 16 }, () => new Matrix4());

  return (time, inspect) => {
    const now = walk.at(time);
    for (const [i, person] of people.entries()) {
      const social = !!person.name;
      const s = state[i];
      if (social) activities.sample(person, time, s, time * 2, 0.4);
      else {
        walk.sample(person, now, s);
        s.yaw += s.turn;
        if (live) reactions.wave(person, time, s);
      }
      const feet = pose(rig, social ? activities : walk, person, s, social ? time : now);
      inspect(person, s, rig, feet);
    }
  };
}

function group(person) {
  return person.name ? 'actors' : person.route.stairs ? 'stairs' : 'deck';
}

function shipPosition(out, person, state, joint) {
  return out.setFromMatrixPosition(joint).multiplyScalar(person.scale).applyAxisAngle(up, state.yaw).add(state);
}

function checkGait(render, start, duration, budget) {
  const history = [];
  const speedChanges = Object.fromEntries(Object.keys(budget).map(key => [key, []]));
  const peaks = Object.fromEntries(Object.keys(budget).map(key => [key, [0, 0, 0]]));
  const point = new Vector3(), velocity = new Vector3();
  for (let frame = 0; frame < duration * 60; frame++) {
    render(start + frame / 60, (person, state, rig) => {
      const category = group(person);
      const joints = history[person.id] ??= jointIds.map(() => ({ point: new Vector3(), velocity: new Vector3() }));
      for (const [index, joint] of jointIds.entries()) {
        const previous = joints[index];
        shipPosition(point, person, state, rig[joint]);
        velocity.subVectors(point, previous.point).multiplyScalar(60);
        if (frame >= 2) {
          const change = velocity.distanceTo(previous.velocity);
          if (joint === 0 || joint === 2) speedChanges[category].push(change);
          const limb = index < 2 ? 0 : joint === 6 || joint === 12 ? 1 : 2;
          peaks[category][limb] = Math.max(peaks[category][limb], change);
        }
        previous.point.copy(point);
        previous.velocity.copy(velocity);
      }
    });
  }
  for (const [key, limits] of Object.entries(budget)) {
    const samples = speedChanges[key].sort((a, b) => a - b);
    assert(samples[Math.floor((samples.length - 1) * 0.95)] < limits.p95, `${key}: trunk p95`);
    for (const [i, peak] of peaks[key].entries())
      assert(peak < limits.peaks[i], `${key}: joint category ${i} peak ${peak.toFixed(3)}`);
  }
}

const deckBudget = { p95: 0.11, peaks: [0.58, 1.35, 0.97] };

test('a level stride straightens the supporting leg and brings the toe down before heel strike', () => {
  const walk = passengerWalk(voyagePeriod), pose = passengerPoser(), state = {};
  const rig = Array.from({ length: 16 }, () => new Matrix4());
  const thigh = new Vector3(), shin = new Vector3();
  let samples = 0, flexion = 0, peak = 0, late = 0;
  for (let frame = 0; frame < 24 * 20; frame++) {
    const time = walk.at(frame / 24);
    for (const person of walk.agents) {
      if (person.route.stairs || person.route === galleryRoute) continue;
      walk.sample(person, time, state);
      if (state.wait || state.speed < 0.8 || Math.abs(state.turn) > 0.03) continue;
      const feet = pose(rig, walk, person, state, time);
      for (let i = 0; i < 2; i++) {
        const phase = ((state.pace - i + 2) % 2) / 2;
        if (phase > 0.19 && phase < 0.31) {
          thigh.setFromMatrixColumn(rig[7 + i * 6], 1);
          shin.setFromMatrixColumn(rig[8 + i * 6], 1);
          flexion += thigh.angleTo(shin);
          samples++;
        }
        peak = Math.max(peak, feet[i].sole.y);
        if (phase > 0.9) late = Math.max(late, feet[i].sole.y);
      }
    }
  }
  assert(samples > 200);
  assert(flexion / samples < 32 * Math.PI / 180);
  assert(peak > 0.075 && peak < 0.10);
  assert(late < 0.03);
});

// m/s of change between adjacent speed vectors, with separate budgets for
// the trunk, hands and knees.
test('the 60 Hz world-space speed changes stay below the gait and gesture budgets', () => {
  checkGait(cast(), 0, 133, {
    deck: deckBudget,
    stairs: { p95: 0.47, peaks: [1.22, 1.24, 2.25] },
    actors: { p95: 0.05, peaks: [0.46, 1.53, 0.94] },
  });
});

test('the live gallery cast stays within the deck gait budgets for the full voyage', () => {
  checkGait(cast(true), -19.5, voyagePeriod, { deck: deckBudget });
});

test('real trainer soles stay on the deck and find all treads on each ascent and descent', () => {
  const render = cast(false, true);
  const actor = performer(0, { energy: { value: 0 }, arrival: { value: 1 } });
  const { position, joint } = actor.mesh.geometry.attributes;
  const vertices = [];
  for (let i = 0; i < position.count; i++) {
    if (joint.getX(i) === 9 && position.getY(i) < -0.083)
      vertices.push(new Vector3().fromBufferAttribute(position, i));
  }
  actor.dispose();
  assert(vertices.length > 10);
  const coverage = new Map(), world = new Matrix4(), shoe = new Matrix4();
  const point = new Vector3(), scale = new Vector3(), knee = new Vector3(), hip = new Vector3();
  let contacts = 0;
  for (let frame = 0; frame < 133 * 60; frame++) {
    const time = frame / 60;
    render(time, (person, state, rig, feet) => {
      if (person.name) return;
      const onStairs = person.route.stairs;
      world.makeRotationY(state.yaw).scale(scale.setScalar(person.scale)).setPosition(state.x, state.y, state.z);
      for (const [i, foot] of feet.entries()) {
        const ankleId = 9 + 6 * i;
        knee.setFromMatrixPosition(rig[ankleId - 1]);
        hip.setFromMatrixPosition(rig[ankleId - 2]);
        assert(Math.abs(knee.distanceTo(hip) - 0.448) < 0.002);
        assert(Math.abs(knee.distanceTo(foot.ankle) - 0.434) < 0.002);
        shoe.multiplyMatrices(world, rig[ankleId]);
        let gap = Infinity;
        for (const vertex of vertices) {
          point.copy(vertex).applyMatrix4(shoe);
          gap = Math.min(gap, point.y - (onStairs ? stairSurface(point.x) : state.y));
        }
        assert(gap >= -0.003, `shoe intersection for ${person.id} at ${time}`);
        if (!foot.planted) continue;
        assert(gap < 0.003, `floating sole for ${person.id} at ${time}`);
        contacts++;
        if (!onStairs) continue;
        const elevation = state.y + foot.sole.y * person.scale;
        const step = Math.round((elevation - stair.firstY - 0.026) / stair.rise);
        if (Math.abs(elevation - stair.firstY - 0.026 - step * stair.rise) > 0.001) continue;
        const key = `${person.id}:${Math.sin(state.yaw) > 0 ? 'up' : 'down'}`;
        if (!coverage.has(key)) coverage.set(key, new Set());
        coverage.get(key).add(step);
      }
    });
  }
  assert(contacts > 190000);
  assert.equal(coverage.size, 4);
  for (const [key, steps] of coverage) assert.equal(steps.size, stair.count, key);
});

test('live stair poses absorb step changes below the original joint peak budgets', () => {
  checkGait(cast(false, true), 0, 133, {
    deck: { ...deckBudget, peaks: [0.58, 0.66, 0.97] },
    stairs: { p95: 0.37, peaks: [0.72, 1.15, 1.22] },
    actors: { p95: 0.05, peaks: [0.46, 1.53, 0.94] },
  });
});

test('more than one pair eases off while the faster guest pulls away', () => {
  const walk = passengerWalk(voyagePeriod, true, { boardingPause, foredeckId: foredeckGuest.id });
  const walkers = walk.agents.filter(p => p.route.y === 15.37 || p.route.y === 18.35);
  const states = walkers.map(() => ({}));
  const follow = new Map(), separated = new Set();
  for (let frame = 0; frame < 133 * 30; frame++) {
    const now = walk.at(frame / 30);
    walkers.forEach((person, i) => walk.sample(person, now, states[i]));
    for (const [i, rear] of states.entries()) {
      if (rear.partner || rear.wait || rear.speed < 0.22 || !rear.yielding || Math.abs(rear.turn) < 0.03) continue;
      let front = -1, distance = 2.8;
      for (const [j, other] of states.entries()) {
        if (i === j || walkers[i].route !== walkers[j].route || other.speed < rear.speed + 0.14) continue;
        const dx = other.x - rear.x, dz = other.z - rear.z;
        const gap = Math.hypot(dx, dz);
        if (gap < distance && dx * Math.sin(rear.yaw) + dz * Math.cos(rear.yaw) > 0) {
          front = j;
          distance = gap;
        }
      }
      if (front < 0) continue;
      const pair = `${Math.min(i, front)}:${Math.max(i, front)}`;
      const tracked = follow.get(pair);
      if (!tracked || frame - tracked.last > 8) follow.set(pair, { last: frame, distance });
      else {
        if (distance > tracked.distance + 0.35) separated.add(pair);
        tracked.last = frame;
      }
    }
  }
  assert(separated.size >= 4, `only ${separated.size} pairs give each other room`);
  assert.equal(new Set(walkers.filter(p => p.route.y === 18.35).map(p => p.style)).size, 4);
});

test('stopped walkers finish the swing and hold both shoes in ship space', () => {
  const render = cast();
  const stopped = [];
  const completed = new Set();
  const point = new Vector3();
  for (let frame = 0; frame < (voyagePeriod - 20) * 60; frame++) {
    render(frame / 60, (person, state, rig, feet) => {
      if (person.name) return;
      if (state.speed >= 0.005) {
        stopped[person.id] = undefined;
        return;
      }
      const freeze = stopped[person.id] ??= {
        since: frame, shoes: [new Vector3(), new Vector3()], loaded: false,
      };
      if (frame - freeze.since < 31) return;
      assert(feet.every(f => f.planted), `walker ${person.id + 1} still mid-step at ${frame / 60}`);
      for (const [i, foot] of feet.entries()) {
        point.copy(foot.sole).multiplyScalar(person.scale).applyAxisAngle(up, state.yaw).add(state);
        if (freeze.loaded)
          assert(point.distanceTo(freeze.shoes[i]) < 0.002, `walker ${person.id + 1} slides while stopped`);
        else freeze.shoes[i].copy(point);
      }
      freeze.loaded = true;
      completed.add(person.id);
    });
  }
  assert.equal(completed.size, 24);
});

test('30, 60 and 120 Hz, pause and backward seeks agree at the same timestamps', () => {
  const times = [15.3, 37.9, 44.2, 56.75, 80.6, 103, 113.1].map(t => Math.round(t * 30) / 30);
  function frame(render, time) {
    const values = [];
    render(time, (person, s, rig, feet) => {
      values.push([s.x, s.y, s.z, s.yaw, ...rig.flatMap(m => m.elements), ...feet.map(f => f.planted)]);
    });
    return values;
  }
  const reference = cast();
  const snapshots = times.map(t => frame(reference, t));
  for (const hz of [30, 60, 120]) {
    const render = cast();
    for (const [i, t] of times.entries()) {
      for (let n = 7; n > 0; n--) render(t - n / hz, () => {});
      assert.deepEqual(frame(render, t), snapshots[i]);
      assert.deepEqual(frame(render, t), snapshots[i]);
    }
    for (let i = times.length - 1; i >= 0; i--) assert.deepEqual(frame(render, times[i]), snapshots[i]);
  }
});
