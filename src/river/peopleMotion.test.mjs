import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { danceTrack, readCompany } from './company.js';
import { deckCostumes, guestList, readDeck } from './deck.js';
import { passengerFit } from './passengerCostume.js';
import { soleY } from './passengerSole.js';
import { partyMotion } from './partyMotion.js';
import { performer } from './performer.js';
import { createDanceScore } from '../utils/danceScore.ts';

function cast(name) {
  const bytes = gunzipSync(readFileSync(new URL('./cast/' + name + '.bin', import.meta.url)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const company = readCompany(cast('company'));
const rest = Array.from({ length: 42 }, (_, i) =>
  new Vector3().fromArray(company.bind, i * 3).multiplyScalar(0.0001)
);
const a = new Vector3(), b = new Vector3();
function attachment(rig, parent, child) {
  a.copy(rest[child]).applyMatrix4(rig[parent]);
  b.copy(rest[child]).applyMatrix4(rig[child]);
  assert(a.distanceTo(b) < 1e-8, `joint ${child} has separated from ${parent}`);
}

test('the seven takes wrap in both directions with attached wrists and digits', () => {
  for (const [id, { size }] of company.tracks.entries()) {
    const { rig, sample } = danceTrack(company, id);
    const loop = size / company.rate;
    sample(-0.034);
    const hold = rig.map((bone) => bone.clone());
    sample(loop - 0.034);
    for (let i = 0; i < rig.length; i++) {
      assert(rig[i].elements.every((x, j) => Math.abs(x - hold[i].elements[j]) < 1e-10));
    }
    for (let beat = 0; beat < loop; beat += 0.073) {
      sample(beat);
      for (let side = 0; side < 2; side++) {
        const shoulder = 11 + 13 * side;
        for (let i = shoulder; i < shoulder + 3; i++) attachment(rig, i - 1, i);
        for (let i = 0; i < 5; i++) {
          const root = shoulder + 3 + i;
          attachment(rig, shoulder + 2, root);
          attachment(rig, root, 32 + 5 * side + i);
        }
      }
    }
  }
});

test('passengers uncurl the gesturing hand while both sets of knuckles remain attached', () => {
  const fit = passengerFit(company.bind);
  const source = Array.from({ length: 16 }, () => new Matrix4());
  const rig = rest.map(() => new Matrix4());
  for (const opening of [-1, -0.5, 0, 0.5, 1]) {
    fit(source, rig, opening);
    for (const [wrist, tip, side] of [[13, 32, 1], [26, 37, -1]]) {
      for (let i = 0; i < 5; i++) {
        const root = wrist + 1 + i;
        attachment(rig, wrist, root);
        attachment(rig, root, tip + i);
        assert.equal(rig[wrist].equals(rig[root]), opening === side);
        assert.equal(rig[root].equals(rig[tip + i]), opening === side);
      }
    }
  }
});

test('promenade and dance floor share one body with two lighter triangle sets', () => {
  const source = company.mesh;
  const [mid, far] = deckCostumes(source, cast('floor'));
  assert(mid.index.count < source.index.count && far.index.count < mid.index.count);
  for (const mesh of [mid, far]) {
    for (const key of Object.keys(source.attributes))
      assert.equal(mesh.attributes[key], source.attributes[key]);
    mesh.dispose();
  }
  assert.deepEqual(deckCostumes(source, null), [source, source]);
  const damaged = cast('floor');
  new Uint16Array(damaged, 16)[0] = 65535;
  assert.throws(() => deckCostumes(source, damaged), /vertex/);
  const rig = rest.map(() => new Matrix4().makeScale(NaN, NaN, NaN));
  passengerFit(company.bind)(Array.from({ length: 16 }, () => new Matrix4()), rig);
  assert(rig.every(m => m.elements.every(Number.isFinite)));
  for (const ankle of [8, 21]) {
    const point = rest[ankle].clone();
    point.y = 0;
    assert(Math.abs(point.applyMatrix4(rig[ankle]).y - soleY) < 1e-8);
  }
});

test('neighbours exchange looks with a delay', () => {
  const spots = guestList(), motion = partyMotion(company.bind);
  const guests = spots.filter(p => p.friend !== undefined);
  assert.equal(guests.length, 22);
  for (const p of guests) {
    const other = spots[p.friend];
    assert.equal(other.friend, p.index);
    assert(Math.hypot(p.x - other.x, p.z - other.z) < 2.05);
    if (p.index > other.index) continue;
    const look = (who, t) => {
      const a = danceTrack(company, who.take);
      a.sample(t);
      return motion.step(a.rig, who, t - p.index * 5.37, 0.7, 0, 2).glance;
    };
    assert(look(p, 1) * p.glance > 0.4 && look(other, 1) === 0);
    assert(look(other, 3) * other.glance > 0.35);
    assert.equal(look(p, 8), 0);
  }
});

test('all deck dancers keep planted feet and attached limbs at 60 fps', () => {
  const motion = partyMotion(company.bind);
  const arms = [11, 24];
  const rotations = arms.flatMap(() => [new Quaternion(), new Quaternion()]);
  const last = rotations.map(() => new Quaternion());
  const upper = new Vector3(), lower = new Vector3(), elbow = new Vector3();
  const elbowBendLimit = (145 * Math.PI) / 180;
  const frameFlipLimit = Math.PI / 4;
  for (const spot of guestList().filter(({ role }) => role === 'dance' || role === 'balcony')) {
    const model = new Group();
    const { rig, sample } = danceTrack(company, spot.take);
    const planted = [false, false], contacts = [new Matrix4(), new Matrix4()];
    let highStep = 0, highestJump = 0;
    for (let frame = 0; frame < 64 * 60; frame++) {
      const beat = frame / 30;
      const groove = beat + spot.phase + 0.083 * Math.sin(0.14 * beat + spot.index * 2.72)
        + 0.052 * Math.sin(Math.PI * beat + spot.phase);
      const energy = 0.49 * 0.71 + 0.31 * 0.41;
      const accent = Math.max(0, Math.cos(beat * 2 * Math.PI)) ** 3 * (0.19 + 0.81 * energy);
      sample(groove);
      const pose = motion.step(rig, spot, beat, energy, accent, 2);
      motion.dance(rig, model, spot, beat, energy, accent, pose);
      highestJump = Math.max(highestJump, model.position.y - spot.y - 0.008);
      assert(pose.feet.some((foot) => foot.y === 0));
      for (const [side, i] of arms.entries()) {
        const hip = i - 5, ankle = hip + 2;
        attachment(rig, 0, hip);
        attachment(rig, hip, hip + 1);
        attachment(rig, hip + 1, ankle);
        attachment(rig, ankle, ankle + 1);
        const foot = pose.feet[side];
        highStep = Math.max(foot.y, highStep);
        const down = foot.y === 0 && pose.jump === 0;
        if (down && planted[side]) {
          const previous = contacts[side].elements;
          assert(rig[ankle].elements.every((x, k) => Math.abs(x - previous[k]) < 1e-8),
            'a planted foot translated or pivoted');
        }
        contacts[side].copy(rig[ankle]);
        planted[side] = down;
        attachment(rig, i - 1, i);
        attachment(rig, i, i + 1);
        attachment(rig, i + 1, i + 2);
        elbow.copy(rest[i + 1]).applyMatrix4(rig[i + 1]);
        upper.copy(rest[i]).applyMatrix4(rig[i]).negate().add(elbow);
        lower.copy(rest[i + 2]).applyMatrix4(rig[i + 2]).sub(elbow);
        assert(upper.angleTo(lower) < elbowBendLimit, 'forearm folds through bicep');
        for (let link = 0; link < 2; link++) {
          const index = side * 2 + link;
          const current = rotations[index].setFromRotationMatrix(rig[i + 1 + link]);
          if (frame) assert(current.angleTo(last[index]) < frameFlipLimit, 'abrupt wrist or elbow roll');
          last[index].copy(current);
        }
      }
    }
    assert(highStep > 0.004 && highStep < 0.016, 'keep steps low and separate from jumps');
    if (spot.role === 'balcony') assert(highestJump < 1e-8);
    else assert(highestJump > 0.04);
  }
});

test('eight facing pairs trade their lead and answering gestures', () => {
  const score = createDanceScore(), spots = guestList();
  const pairs = spots.filter((spot) => spot.partner > spot.index);
  assert.equal(pairs.length, 8);
  function gestures(spot, bar) {
    const trace = [];
    for (let count = 0; count < 4; count++) {
      const { arms } = score(4 * bar + count, spot, 1, 0);
      // Compare leading arms first, independent of which hand leads.
      for (const i of spot.index % 2 ? [0, 1] : [1, 0]) {
        trace.push(arms[i].lift, arms[i].sweep, arms[i].bend, arms[i].twist);
      }
    }
    return trace;
  }
  const difference = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));
  for (const a of pairs) {
    const b = spots[a.partner], bar = 2 + 2 * (a.index % 3);
    assert.equal(b.partner, a.index);
    const call = gestures(a, bar), answer = gestures(b, bar);
    assert(difference(call, answer) > 1, 'both dancers performed the same part');
    // Allow the small individual delay and wrist accents in each response.
    assert(difference(call, gestures(b, bar + 1)) < 0.4);
    assert(difference(answer, gestures(a, bar + 1)) < 0.4);
  }
});

test('jumps follow gravity at different tempos and stay grounded in the cabins', () => {
  const score = createDanceScore();
  for (const hz of [1.5, 2, 2.6]) {
    const y = (t) => score(6.5 + t * hz, { index: 0 }, 1, 0, hz).jump;
    const dt = 1 / 60;
    assert(y(0) > 0.04);
    assert(Math.abs((y(-dt) - 2 * y(0) + y(dt)) / dt ** 2 + 9.81) < 1e-8);
    assert.equal(y(-0.2), 0);
    assert.equal(y(0.2), 0);
    const hip = t => {
      const pose = score(6.5 + t * hz, { index: 0 }, 1, 0, hz);
      return pose.jump - pose.rebound;
    };
    for (const t of [-0.255 / hz, 0.255 / hz]) {
      const h = 1e-5;
      assert(Math.abs(hip(t - h) - 2 * hip(t) + hip(t + h)) / h < 0.001);
    }
  }
  for (const [index, track] of company.tracks.entries()) {
    const part = { index, soloBars: track.size / company.rate / 4 };
    const phrases = new Set();
    for (let bar = 0; bar < 64; bar++) {
      const trace = [];
      for (let count = 0; count < 4; count++) {
        const pose = score(4 * bar + count, part, 1, 0);
        assert.equal(pose.jump, 0);
        trace.push(...pose.arms.map((arm) => arm.lift.toFixed(2)));
      }
      phrases.add(trace.join());
    }
    assert(phrases.size >= 24, 'a solo repeats too few arm sequences');
  }
});

test('upper-arm fairing preserves UV seams and normalizes skin weights', () => {
  const raw = cast('deck');
  const source = new DataView(raw);
  const shapes = readDeck(raw);
  let cursor = 4;
  for (const geometry of shapes) {
    const { position, normal, weights, uv } = geometry.attributes;
    const count = source.getUint32(cursor, true);
    const indexCount = source.getUint32(cursor + 4, true);
    cursor += 8;
    const copies = new Map();
    let moved = 0;
    for (let i = 0; i < count; i++) {
      const vertex = cursor + 22 * i;
      const before = [0, 2, 4].map((j) => source.getInt16(vertex + j, true));
      const after = [position.getX(i), position.getY(i), position.getZ(i)];
      assert.equal(uv.getX(i), source.getUint16(vertex + 10, true) / 65535);
      assert.equal(uv.getY(i), source.getUint16(vertex + 12, true) / 65535);
      if (before.some((value, j) => value !== after[j])) moved++;
      if (source.getUint8(vertex + 9) || Math.abs(before[0]) < 1340 || before[1] < 8400) continue;
      const key = before.join();
      const entry = [...after, normal.getX(i), normal.getY(i), normal.getZ(i),
        weights.getX(i), weights.getY(i), weights.getZ(i), weights.getW(i)];
      if (copies.has(key)) assert.deepEqual(entry, copies.get(key));
      else copies.set(key, entry);
    }
    assert(moved > 30, 'source rim still uses its original positions');
    cursor += 22 * count + 2 * indexCount;
    geometry.dispose();
  }
});

test('lightweight dancers follow the same low steps while assets load', () => {
  const spot = guestList()[2];
  const actor = performer(0, {}, { spot, role: 'dance' });
  const motion = partyMotion(company.bind), { rig, sample } = danceTrack(company, spot.take);
  const ankle = new Vector3();
  for (let frame = 0; frame < 360; frame++) {
    const beat = frame / 30;
    actor.update(beat, 0.6, 0.1, 0, beat, 4, 2);
    sample(beat);
    const pose = motion.step(rig, spot, beat, 0.6, 0.1, 2);
    for (const [k, foot] of pose.feet.entries()) {
      ankle.setFromMatrixPosition(actor.rig[k ? 9 : 15]);
      assert(Math.abs(foot.x - ankle.x) < 1e-8 && Math.abs(foot.z - ankle.z) < 1e-8);
      const heel = ankle.y - 0.211 * Math.sin(foot.pitch);
      assert(Math.abs(heel - 0.084 - foot.y) < 1e-8 && foot.y < 0.016);
    }
  }
  actor.dispose();
});

test('fallback skins an uninterrupted arm from sleeve to palm', () => {
  const actor = performer(0, {}, { roof: true });
  const { position, joint, armSurface } = actor.mesh.geometry.attributes;
  const spans = new Map();
  for (let i = 0; i < position.count; i++) {
    if (!armSurface.getX(i)) continue;
    const id = joint.getX(i);
    const span = spans.get(id) ?? [0, 0];
    span[0] = Math.min(span[0], position.getY(i));
    span[1] = Math.max(span[1], position.getY(i));
    spans.set(id, span);
  }
  assert.equal(spans.size, 2);
  for (const [low, high] of spans.values()) {
    assert(low < -0.66 && high > 0.06);
  }
  actor.update(7, 0.2, 0.1, 0);
  const prior = actor.rig[6].clone();
  actor.update(7.5, 0.9, 0.8, 0);
  assert(!prior.equals(actor.rig[6]));
  assert(actor.rig.every((joint) => joint instanceof Matrix4 && joint.elements.every(Number.isFinite)));
  assert(actor.feet.some((foot) => Math.abs(foot.y) < 0.004));
  actor.dispose();
});
