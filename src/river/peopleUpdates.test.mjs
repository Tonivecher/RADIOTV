import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Group, Matrix4, Vector3 } from 'three';
import { readCompany } from './company.js';
import { deckShadows, guestList } from './deck.js';
import { illumination } from './illumination.js';
import { passengers } from './passengers.js';
import { partyMotion } from './partyMotion.js';

const bytes = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
const company = readCompany(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const snapshot = rig => rig.flatMap(m => m.elements);

function checkRanges(batch, attribute) {
  for (const buffer of [batch.instanceMatrix, batch.geometry.getAttribute(attribute)]) {
    const count = batch.count * buffer.itemSize;
    assert.deepEqual(buffer.updateRanges, count ? [{ start: 0, count }] : []);
  }
}

test('shadow joints follow the two lights, keeping heel, toe and stage key when both are off', () => {
  const { u } = illumination(0);
  const deck = new Group(), mesh = new Group(), stageKey = new Vector3();
  deck.add(mesh);
  const read = new Set();
  const rig = Array.from({ length: 42 }, (_, i) => {
    const joint = new Matrix4();
    return { get elements() { read.add(i); return joint.elements; } };
  });
  mesh.material = { uniforms: { rig: { value: rig }, stageKey: { value: stageKey } } };
  const shadows = deckShadows(1);
  const batch = shadows.mesh;
  const contacts = [0, 8, 9, 21, 22];
  const projected = [0, 3, 5, 6, 7, 8, 9, 11, 12, 13, 19, 20, 21, 22, 24, 25, 26];
  function draw(sun, lamps, level, count) {
    read.clear();
    mesh.position.set(-21, level + .008, 4);
    u.solar.value.set(0, sun, 1).normalize();
    u.sun.value.copy(u.solar.value);
    u.lamps.value = lamps;
    stageKey.setScalar(0);
    shadows.begin(deck, u);
    shadows.cast({ mesh }, company.bind, level);
    shadows.flush();
    assert.equal(batch.count, count);
    assert.deepEqual([...read].sort((a, b) => a - b), count === 3 ? contacts : projected);
    assert(Math.abs(stageKey.length() - 1) < 1e-12);
    checkRanges(batch, 'profile');
    return batch.instanceMatrix.array.slice(0, 3 * 16);
  }
  try {
    const soles = draw(.4, 1, 5, 29);
    assert.deepEqual(draw(-1, 0, 5, 3), soles);
    assert.deepEqual(draw(-1, 1, 5, 16), soles);
    draw(-1, 1, 8.79, 3);
    assert.deepEqual(draw(.4, 0, 5, 16), soles);
    assert.deepEqual(draw(.4, 1, 5, 29), soles);
  } finally {
    shadows.dispose();
  }
});

test('dressed passengers keep live wrists and shadows without posing the hidden hands', () => {
  const boat = new Group(), crowd = passengers(boat, illumination(0).u);
  const companion = boat.getObjectByName('Pool companion');
  const photographer = boat.getObjectByName('Walking passenger 5');
  const phone = photographer.getObjectByName('Passenger phone');
  const shadows = boat.getObjectByName('Passenger shadows');
  const digits = mesh => snapshot(mesh.material.uniforms.digitRig.value);
  const draw = (t, outfits) => {
    crowd.update(t, 0, 9, 2, true, undefined, outfits);
    assert(phone.matrix.equals(photographer.material.uniforms.rig.value[12]));
    checkRanges(shadows, 'receiver');
  };
  try {
    draw(99.85);
    const shot = digits(photographer), before = digits(companion);
    draw(13.2);
    const last = digits(companion), lowered = digits(photographer);
    assert.notDeepEqual(before, last);
    assert.notDeepEqual(shot, lowered);
    draw(99.85, { company, geometry: () => company.mesh });
    assert(!companion.material.visible);
    assert.deepEqual(digits(companion), last);
    assert.deepEqual(digits(photographer), shot);
    const body = companion.children.find(m => m.name.startsWith('Promenade costume'));
    const rig = body.material.uniforms.rig.value;
    const posed = snapshot(rig);
    assert.equal(rig.length, 42);
    const active = shadows.instanceMatrix.array.slice(0, 16 * shadows.count);
    crowd.update(74, 0, 0, 0, false);
    assert.equal(shadows.count, 0);
    checkRanges(shadows, 'receiver');
    photographer.material.visible = false;
    draw(40.21);
    assert.notDeepEqual(snapshot(rig), posed);
    assert.deepEqual(digits(companion), last);
    const right = 10 * 16;
    assert.deepEqual(digits(photographer).slice(0, right), shot.slice(0, right));
    assert.notDeepEqual(digits(photographer).slice(right), shot.slice(right));
    photographer.material.visible = true;
    draw(13.2);
    assert.deepEqual(digits(photographer), lowered);
    draw(99.85);
    assert.deepEqual(digits(photographer), shot);
    assert.deepEqual(snapshot(rig), posed);
    assert.deepEqual(shadows.instanceMatrix.array.slice(0, 16 * shadows.count), active);
  } finally {
    crowd.dispose();
  }
});

test('lounge poses rebuild every joint after a seek and preserve both hands on either side', () => {
  const motion = partyMotion(company.bind), mesh = new Group();
  const rig = Array.from({ length: 42 }, () => new Matrix4());
  for (const spot of guestList().filter(s => s.role === 'lounge')) {
    mesh.position.set(spot.x, spot.y + .008, spot.z);
    mesh.scale.setScalar(spot.scale);
    const draw = t => {
      const cup = motion.lounge(rig, mesh, spot, t, 2.1 * t);
      const grip = spot.hand === 1 ? 13 : 26, free = spot.hand === 1 ? 26 : 13;
      const tips = spot.hand === 1 ? 37 : 32;
      for (let j = 0; j < 5; j++) {
        assert(rig[free + 1 + j].equals(rig[tips + j]));
        assert(rig[free].elements.every((x, i) => Math.abs(x - rig[tips + j].elements[i]) < 1e-12));
        assert(!rig[grip + 1 + j].equals(rig[grip]));
      }
      const pose = [...cup, ...snapshot(rig)];
      assert(pose.every(Number.isFinite));
      return pose;
    };
    const held = draw(5.55 - spot.offset);
    assert.notDeepEqual(draw(8.15 - spot.offset), held);
    for (const joint of rig) joint.elements.fill(NaN);
    assert.deepEqual(draw(5.55 - spot.offset), held);
  }
});
