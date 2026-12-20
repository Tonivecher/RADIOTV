import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group } from 'three';
import { partyEffects } from './partyEffects.js';
import { wheelSparks } from './sparks.js';
import { LAP, sequence, trackingTime } from './travelling.js';
import { departure, voyage } from './voyage.js';

test('foil waits for the beat cue, keeps its phase on hold and fades at the range limit', () => {
  const stage = new Group();
  const party = partyEffects(stage, 1);
  const foil = stage.getObjectByName('Stage foil');
  const { age, rangeFade } = foil.material.uniforms;
  for (const cue of [-2, 30, 62]) {
    party.update(cue - 0.001, false, 40);
    assert.equal(foil.visible, false);
    party.update(cue, false, 40);
    assert.equal(foil.visible, false);

    party.update(cue + 2, false, 40);
    assert.equal(foil.visible, true);
    assert.equal(age.value, 1);
    assert.equal(rangeFade.value, 1);
    party.update(cue + 2, false, 61);
    assert.equal(age.value, 1);
    assert.equal(rangeFade.value, 0.5);
    party.update(cue + 2, false, 68);
    assert.equal(foil.visible, false);
    assert.equal(rangeFade.value, 0);

    party.update(cue + 9.3, true, 40);
    assert.equal(foil.visible, false);
  }
  party.dispose();
});

test('a resumed spark burst keeps its seeded trajectories and ends within its cue', () => {
  const train = new Group();
  const effect = wheelSparks(train, 20.25);
  const mesh = train.getObjectByName('Wheel contact sparks');
  const { flight, timing } = mesh.geometry.attributes;
  const cue = departure + 17.6;
  const state = voyage(sequence(21), cue, 16 / 9, 0, cue, 0);
  effect.update(state, 1);
  assert.equal(mesh.visible, true);
  const original = flight.array.slice();
  const originalAge = mesh.material.uniforms.age.value;
  for (let i = 1; i < mesh.geometry.instanceCount; i++) {
    assert(timing.getX(i) + timing.getY(i) < 0.58);
  }
  effect.update(state, 0);
  assert.equal(mesh.visible, false);
  effect.update(state, 1);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.material.uniforms.age.value, originalAge);
  assert.deepEqual(flight.array, original);
  effect.dispose();
  assert.equal(train.children.length, 0);
});

test('spark bursts have a low descent and leave time to cool on the track bed', () => {
  const train = new Group();
  const effect = wheelSparks(train, 20.25);
  const mesh = train.getObjectByName('Wheel contact sparks');
  const { flight, timing } = mesh.geometry.attributes;
  const { vertexShader } = mesh.material;
  const scalar = (name) => {
    const match = vertexShader.match(new RegExp(`const float ${name} = ([.\\d]+);`));
    assert(match, `missing shader constant ${name}`);
    return Number(match[1]);
  };
  const clearance = scalar('railClearance');
  const lift = scalar('launchLift');
  const gravityHalf = scalar('gravityHalf');
  const opening = trackingTime(7.24);
  const run = sequence(21);
  for (let lap = 0; lap < 12; lap++) {
    let active = false;
    let checked = 0;
    for (let age = 0; age < LAP; age += 1 / 60) {
      effect.update(run(lap * LAP + age - opening, 16 / 9), 1);
      if (mesh.visible && !active) {
        for (let i = 1; i < mesh.geometry.instanceCount; i++) {
          const landing = flight.getY(i);
          const death = timing.getY(i);
          const apex = (landing - lift / (gravityHalf * landing)) / 2;
          const height = clearance + (landing - apex) * (lift / landing + gravityHalf * apex);
          assert(apex > 0 && landing - apex > 0.045);
          assert(height > clearance + lift && height < 0.46);
          assert(death - landing > 0.03 && timing.getX(i) + death < 0.58);
          checked++;
        }
      }
      active = mesh.visible;
    }
    assert(checked > 0);
  }
  effect.dispose();
});
