import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { dancer, readCompany } from './company.js';
import { roofDance } from './roofDance.js';

const packed = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
const company = readCompany(new Uint8Array(packed).buffer);
const lengths = company.tracks.map((track) => track.size / company.rate);

function contacts({ feet, heading }) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return feet.map((foot) => {
    const x = foot.x + 0.057 * Math.sin(foot.yaw);
    const z = foot.z + 0.057 * Math.cos(foot.yaw);
    return { x: x * c + z * s, z: z * c - x * s, y: foot.y, yaw: heading + foot.yaw };
  });
}

test('compact turn steps keep a supporting shoe planted in floor space', () => {
  for (const [id, length] of lengths.entries()) {
    const score = roofDance(id, length);
    let previous = contacts(score(-1 / 24, 0.6));
    const views = new Set();
    for (let frame = 0; frame <= length * 24; frame++) {
      const pose = score(frame / 24, 0.6);
      const feet = contacts(pose);
      const front = Math.cos(pose.heading);
      if (Math.abs(front) < 0.2) views.add('side');
      if (front < -0.91) views.add('back');
      if (front > 0.91) views.add('front');
      assert(Math.hypot(feet[0].x - feet[1].x, feet[0].z - feet[1].z) < 0.25);
      const planted = feet.some((foot, k) =>
        foot.y < 1e-8 && Object.keys(foot).every((key) => Math.abs(foot[key] - previous[k][key]) < 1e-8)
      );
      assert(planted, `sliding support at dancer ${id}, frame ${frame}`);
      assert(feet.every((foot) => foot.y >= 0 && foot.y < 0.03));
      previous = feet;
    }
    assert.equal(views.size, 3, `missing turn for dancer ${id}`);
    const start = structuredClone(score(0.137, 0.78));
    score(length - 0.03, 1);
    assert.deepEqual(score(0.137, 0.78), start);
  }
});

test('both knees release evenly through every turn at 120 BPM', () => {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(company.bind, 3 * i).multiplyScalar(0.0001));
  for (const [id, length] of lengths.entries()) {
    const time = { value: 0 }, actor = dancer(id, company, { time });
    const at = i => rest[i].clone().applyMatrix4(actor.rig[i]);
    const previous = [0, 0], sum = [0, 0];
    const frames = Math.ceil(length * 30);
    for (let frame = 0; frame < frames; frame++) {
      time.value = frame / 60;
      const b = frame / 30, kick = Math.cos(2 * Math.PI * b);
      const energy = 0.68 + 0.115 * kick + 0.083 * Math.sin(Math.PI * b);
      actor.update(b, energy, Math.max(0, kick) ** 3 * (0.16 + 0.84 * energy), 0, 0, 4);
      for (let k = 0; k < 2; k++) {
        const i = 6 + 13 * k;
        const angle = at(i + 1).sub(at(i)).angleTo(at(i + 2).sub(at(i + 1)));
        assert(angle > 0.3 && angle < 1, 'knee locked or buckled');
        if (frame) assert(Math.abs(angle - previous[k]) * 60 < 2.6, 'abrupt knee extension');
        previous[k] = angle;
        sum[k] += angle;
      }
    }
    assert(Math.abs(sum[0] - sum[1]) / frames < 0.04, 'one leg takes a persistent extra load');
    actor.dispose();
  }
});

test('seven full takes keep wrist arcs smooth and retain distinct high and low gestures', () => {
  const fps = 60, bpm = 126;
  const signatures = new Set();
  for (const [id, length] of lengths.entries()) {
    const time = { value: 0 };
    const actor = dancer(id, company, { time });
    const wrist = [13, 26].map((index) => ({
      index, rest: new Vector3().fromArray(company.bind, 3 * index).multiplyScalar(0.0001),
      point: new Vector3(), last: new Vector3(), velocity: new Vector3(), high: 0, low: 0,
    }));
    const delta = new Vector3();
    const acceleration = [];
    const frames = Math.ceil(length * fps * 60 / bpm);
    for (let frame = 0; frame < frames; frame++) {
      time.value = frame / fps;
      const beat = time.value * bpm / 60;
      const kick = Math.cos(2 * Math.PI * beat);
      const bass = 0.51 + 0.44 * (0.5 + 0.5 * kick) ** 4;
      const mid = 0.66 + 0.25 * Math.sin(Math.PI * beat);
      const energy = Math.min(1, 0.7 * bass + 0.33 * mid);
      actor.update(beat, energy, Math.max(0, kick) ** 3 * (0.16 + 0.84 * energy), 0, 1, 3);
      for (const w of wrist) {
        w.point.copy(w.rest).applyMatrix4(actor.rig[w.index]);
        if (w.point.y > 1.49) w.high++;
        if (w.point.y < 1.02) w.low++;
        delta.subVectors(w.point, w.last).multiplyScalar(fps);
        if (frame > 0) assert(delta.length() < 3, `wrist jump at dancer ${id}, frame ${frame}`);
        if (frame > 1) acceleration.push(delta.distanceTo(w.velocity) * fps);
        w.last.copy(w.point);
        w.velocity.copy(delta);
      }
    }
    actor.dispose();
    acceleration.sort((a, b) => a - b);
    assert(acceleration[Math.floor(acceleration.length * 0.95)] < 14, `abrupt wrist changes at ${id}`);
    // Time spent low and overhead is invariant to a mere beat offset.
    const fractions = wrist.flatMap((w) => [w.high, w.low]).map((n) => Math.round(10 * n / frames));
    signatures.add(fractions.join(','));
  }
  assert.equal(signatures.size, 7);
});
