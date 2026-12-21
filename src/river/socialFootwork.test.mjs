import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { passengerPoser } from './passengerPose.js';
import { passengers } from './passengers.js';
import { deckActivities, socialGuests, socialSeats } from './socialDeck.js';
import { voyagePeriod } from './voyage.js';

const up = new Vector3(0, 1, 0);
const rig = () => Array.from({ length: 16 }, () => new Matrix4());

test('each guest keeps a real shoe contact through the full voyage', () => {
  const parent = new Group();
  const cast = passengers(parent, illumination(0).u);
  const actors = parent.getObjectByName('Social guests').children;
  const activities = deckActivities(voyagePeriod), pose = passengerPoser(), joints = rig();
  const point = new Vector3(), mark = new Vector3(), hip = new Vector3(), knee = new Vector3(), ankle = new Vector3();
  try {
    for (const [i, person] of socialGuests.entries()) {
      const { position, joint } = actors[i].geometry.attributes;
      const shoes = [9, 15].map(bone => {
        const vertices = [];
        for (let n = 0; n < joint.count; n++) {
          if (joint.getX(n) === bone && Math.abs(position.getY(n) + 0.084) < 1e-6) {
            vertices.push(new Vector3().fromBufferAttribute(position, n));
          }
        }
        assert(vertices.length > 10);
        return vertices;
      });
      const previous = shoes.map(vertices => vertices.map(() => new Vector3()));
      const contact = [null, null], state = {};
      let swings = 0;
      for (let f = 0; f <= Math.floor(voyagePeriod * 60); f++) {
        const time = f / 60;
        activities.sample(person, time, state, time * 2, 0.475);
        const feet = pose(joints, activities, person, state, time);
        assert(feet.some(foot => foot.planted), `${person.name} has support at ${time}`);
        assert(joints[14].elements[12] - joints[8].elements[12] > 0.08,
          `${person.name} keeps the knees apart at ${time}`);
        let supportSpeed = Infinity;
        for (const [j, foot] of feet.entries()) {
          const bone = 9 + 6 * j;
          hip.setFromMatrixPosition(joints[bone - 2]);
          knee.setFromMatrixPosition(joints[bone - 1]);
          ankle.setFromMatrixPosition(joints[bone]);
          assert(Math.abs(hip.distanceTo(knee) - 0.448) < 1e-5);
          assert(Math.abs(knee.distanceTo(ankle) - 0.434) < 1e-5);
          if (foot.planted) {
            mark.copy(foot.sole).multiplyScalar(person.scale).applyAxisAngle(up, state.yaw).add(state);
            contact[j] ??= mark.clone();
            assert(mark.distanceTo(contact[j]) <= 0.002, `${person.name} holds the deck mark at ${time}`);
          } else {
            if (contact[j]) swings++;
            contact[j] = null;
          }
          for (const [k, vertex] of shoes[j].entries()) {
            point.copy(vertex).applyMatrix4(joints[bone]).multiplyScalar(person.scale)
              .applyAxisAngle(up, state.yaw).add(state);
            assert(point.y >= 4.999, `${person.name} keeps the sole above the deck at ${time}`);
            const prior = previous[j][k];
            if (f && Math.abs(prior.y - 5) <= 0.007 && Math.abs(point.y - 5) <= 0.007)
              supportSpeed = Math.min(supportSpeed, Math.hypot(point.x - prior.x, point.z - prior.z) * 60);
            prior.copy(point);
            if (person.name === 'Bar guest' && point.y < 5.057) {
              for (const offset of [-1, 0, 1, 2]) {
                assert(Math.hypot(point.x - socialSeats.bar.x, point.z - socialSeats.bar.z - offset) > 0.235,
                  `Bar guest clears the stool base at ${time}`);
              }
            }
            if (person.name === 'Pool guest' && Math.abs(point.x - socialSeats.sofa.x) < 2)
              assert(point.z < 7.635, `Pool guest clears the booth base at ${time}`);
          }
        }
        if (f) assert(supportSpeed < 0.13, `${person.name} has a near-stationary sole vertex at ${time}`);
      }
      assert(swings > 40, `${person.name} actually changes support`);
    }
  } finally {
    cast.dispose();
  }
});

test('the pool pair aims at the live partner and releases each gesture through the wrist', () => {
  const activities = deckActivities(voyagePeriod), pose = passengerPoser(), joints = rig();
  const forward = new Vector3(), target = new Vector3();
  for (const [i, person] of socialGuests.slice(0, 2).entries()) {
    const state = {}, other = {};
    let release = false, listener = false, glanced = false;
    for (let f = 14.55 * 120; f < 19.8 * 120; f++) {
      const time = f / 120;
      activities.sample(person, time, state);
      activities.sample(socialGuests[1 - i], time, other);
      pose(joints, activities, person, state, time);
      forward.set(0, 0, 1).transformDirection(joints[2]).applyAxisAngle(up, state.yaw);
      forward.y = 0;
      target.set(other.x - state.x, 0, other.z - state.z);
      const error = forward.angleTo(target);
      assert(error < 0.25, `${person.name} follows the conversation at ${time}`);
      glanced ||= error > 0.10;
      release ||= Math.abs(state.wristRelease) - Math.abs(state.hand) > 0.15;
      listener ||= Math.abs(other.hand) > 0.45 && Math.abs(state.hand) < 0.1 && state.nod > 0.04;
    }
    assert(release && listener && glanced, person.name);
  }
});

test('the four guests walk upright and keep the pelvis and head smooth through weight transfer', () => {
  const activities = deckActivities(voyagePeriod), pose = passengerPoser(), joints = rig();
  const point = new Vector3(), velocity = new Vector3(), thigh = new Vector3(), shin = new Vector3();
  const hip = new Vector3(), knee = new Vector3(), ankle = new Vector3();
  const findings = [];
  for (const person of socialGuests) {
    const state = {}, straightLeg = [];
    const positions = [new Vector3(), new Vector3()], velocities = [new Vector3(), new Vector3()];
    const peaks = [0, 0], moments = [0, 0];
    for (let frame = 0; frame <= Math.floor(voyagePeriod * 60); frame++) {
      const time = frame / 60;
      activities.sample(person, time, state, 2 * time + 0.021, 0.475);
      pose(joints, activities, person, state, time);
      for (const [i, joint] of [0, 2].entries()) {
        point.setFromMatrixPosition(joints[joint]).multiplyScalar(person.scale).applyAxisAngle(up, state.yaw).add(state);
        velocity.subVectors(point, positions[i]).multiplyScalar(60);
        if (frame >= 2) {
          const change = velocity.distanceTo(velocities[i]);
          if (change > peaks[i]) {
            peaks[i] = change;
            moments[i] = time;
          }
        }
        positions[i].copy(point);
        velocities[i].copy(velocity);
      }
      if (state.speed <= 0.72) continue;
      let flex = 180;
      for (const joint of [7, 13]) {
        hip.setFromMatrixPosition(joints[joint]);
        knee.setFromMatrixPosition(joints[joint + 1]);
        ankle.setFromMatrixPosition(joints[joint + 2]);
        flex = Math.min(flex, 180 - thigh.subVectors(hip, knee).angleTo(shin.subVectors(ankle, knee)) * 180 / Math.PI);
      }
      straightLeg.push(flex);
    }
    assert(straightLeg.length > 200, person.name);
    straightLeg.sort((a, b) => a - b);
    const median = straightLeg[Math.floor(straightLeg.length / 2)];
    if (median < 44 || median > 54) findings.push(`${person.name}: walking knee flex ${median.toFixed(1)}°`);
    for (const [i, joint] of ['pelvis', 'head'].entries()) {
      if (peaks[i] >= 0.20) findings.push(`${person.name}: ${joint} speed change ${peaks[i].toFixed(3)} m/s at ${moments[i].toFixed(3)} s`);
    }
  }
  assert.deepEqual(findings, []);
});
