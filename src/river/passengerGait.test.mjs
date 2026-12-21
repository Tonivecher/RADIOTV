import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPoser } from './passengerPose.js';
import { boardingPause, foredeckGuest } from './passengerReactions.js';
import { galleryRoute } from './passengerRoutes.js';
import { deckActivities, socialGuests } from './socialDeck.js';
import { voyagePeriod } from './voyage.js';

const up = new Vector3(0, 1, 0);
const jointIds = [0, 2, 6, 8, 12, 14];

function cast(galleryOnly = false) {
  const walk = passengerWalk(voyagePeriod, true, galleryOnly ? { boardingPause, foredeckId: foredeckGuest.id } : {});
  const activities = deckActivities(voyagePeriod);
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
