import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Matrix4, Plane, Ray, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { cruiseLiner } from './liner.js';
import { partyEffects } from './partyEffects.js';
import { wheelSparks } from './sparks.js';
import { LAP, sequence, trackingTime } from './travelling.js';
import { departure, voyage } from './voyage.js';

test('stage footprints follow the rendered beams through a seek, a hold and ship motion', () => {
  const scene = new Group();
  const { u, advance } = illumination(0);
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {} }) }) };
  let liner;
  try {
    liner = cruiseLiner(scene, u);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
  const boat = scene.getObjectByName('RADIOTV liner');
  const beams = boat.children.find((child) => child.isInstancedMesh && child.count === 6);
  const floor = boat.children[0];
  const { stagePower, stageFootprints, stageSources } = floor.material.uniforms;
  const pose = { shipX: 26, cameraX: 18, cameraZ: -14, angle: 0, eye: 3 };
  const matrix = new Matrix4(), ray = new Ray(), localHit = new Vector3();
  const shipInverse = new Matrix4(), localAxis = new Vector3();
  const deckPlane = new Plane(new Vector3(0, 1, 0), -5);
  const audio = { bass: 0.49, mid: 0.31, top: 0.22 };
  try {
    assert(stageFootprints && stageSources && stagePower, 'the deck must receive the six beam footprints');
    assert.equal(beams.material.uniforms.stageSources, stageSources);
    assert.equal(beams.material.uniforms.stagePower, stagePower);
    for (const time of [13, 17, 24, 32.25, 65, 67, 68, 17]) {
      advance(1 / 60, time, 0, 0, 32);
      liner.update(pose, null, audio, 900);
      scene.updateMatrixWorld(true);
      const worldDeck = deckPlane.clone().applyMatrix4(boat.matrixWorld);
      shipInverse.copy(boat.matrixWorld).invert();
      const spots = [];
      for (let i = 0; i < beams.count; i++) {
        beams.getMatrixAt(i, matrix);
        matrix.premultiply(beams.matrixWorld);
        ray.origin.setFromMatrixPosition(matrix);
        ray.direction.set(0, -1, 0).transformDirection(matrix);
        assert(ray.intersectPlane(worldDeck, localHit));
        boat.worldToLocal(localHit);
        const { x, y, z, w } = stageFootprints.value[i];
        assert(Math.hypot(x - localHit.x, y - localHit.z) < 0.00001, `beam ${i} at ${time}s`);
        localAxis.copy(ray.direction).transformDirection(shipInverse);
        assert(Math.hypot(z - localAxis.x, w - localAxis.z) < 0.00001);
        assert(Math.hypot(z, w) > 0.75 && Math.hypot(z, w) < 0.96);
        const source = stageSources.value[i];
        const distance = ray.origin.distanceTo(boat.localToWorld(localHit));
        spots.push({ distance, irradiance: source.w });
        assert(source.w > 0 && source.w < 0.65);
      }
      spots.sort((a, b) => a.distance - b.distance);
      for (let i = 1; i < spots.length; i++) {
        assert(spots[i - 1].irradiance > spots[i].irradiance);
      }
    }
    const held = beams.instanceMatrix.array.slice();
    const footprints = stageFootprints.value.map((spot) => spot.toArray());
    const nightPower = stagePower.value;
    const rose = stageSources.value[1].clone();
    advance(0.1, 17, 1, 1, 94);
    liner.update(pose, null, {}, 844);
    assert.deepEqual(beams.instanceMatrix.array, held);
    assert.deepEqual(stageFootprints.value.map((spot) => spot.toArray()), footprints);
    assert(stageSources.value[1].x < rose.x && stageSources.value[1].z > rose.z);
    assert(stagePower.value > 0 && stagePower.value < nightPower);
    liner.update({ ...pose, cameraX: -180 }, null, audio, 900);
    assert.equal(beams.visible, false);
    assert.equal(stagePower.value, 0);
    liner.update(pose, null, audio, 900);
    assert.equal(beams.visible, true);
    assert.deepEqual(beams.instanceMatrix.array, held);
  } finally {
    liner.dispose();
  }
  assert.equal(scene.children.length, 0);
});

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

test('liner stage lights respond gently to listener presence and shut off past range limit', () => {
  const scene = new Group();
  const { u, advance } = illumination(0);
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {} }) }) };
  let liner;
  try {
    liner = cruiseLiner(scene, u);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
  const boat = scene.getObjectByName('RADIOTV liner');
  const beams = boat.children.find((child) => child.isInstancedMesh && child.count === 6);
  const floor = boat.children[0];
  const { stagePower, stageSources } = floor.material.uniforms;
  const pose = { shipX: 26, cameraX: 18, cameraZ: -14, angle: 0, eye: 3 };
  const audio = { bass: 0.4, mid: 0.25, top: 0.15 };

  try {
    advance(1 / 60, 17, 0, 0, 32);
    liner.update(pose, null, audio, 900);
    const basePower = stagePower.value;
    const baseCool = stageSources.value[0].clone();
    const baseRose = stageSources.value[1].clone();

    liner.update(pose, null, {
      ...audio,
      presence: { lightBoost: 0.9, kind: 'moment', reduced: false },
    }, 900);
    const momentPower = stagePower.value;
    const momentCool = stageSources.value[0].clone();
    assert(momentPower > basePower);
    assert(momentCool.x > baseCool.x, 'cool beam should warm toward amber');
    assert(momentCool.z < baseCool.z);
    assert.equal(momentCool.w, baseCool.w, 'irradiance must remain unchanged');
    assert(stageSources.value[1].w === baseRose.w);

    liner.update(pose, null, {
      ...audio,
      presence: { lightBoost: 0.5, kind: 'reaction', reduced: true },
    }, 900);
    const reducedPower = stagePower.value;
    assert(reducedPower > basePower && reducedPower < momentPower);
    assert(stageSources.value[0].x > baseCool.x && stageSources.value[0].x < momentCool.x);
    assert.equal(stageSources.value[0].w, baseCool.w);

    liner.update({ ...pose, cameraX: -180 }, null, {
      ...audio,
      presence: { lightBoost: 1, kind: 'moment', reduced: false },
    }, 900);
    assert.equal(beams.visible, false);
    assert.equal(stagePower.value, 0);
  } finally {
    liner.dispose();
  }
  assert.equal(scene.children.length, 0);
});
