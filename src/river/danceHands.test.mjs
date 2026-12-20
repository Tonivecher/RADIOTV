import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Group, Quaternion, Vector3 } from 'three';
import { danceTrack, readCompany } from './company.js';
import { guestList } from './deck.js';
import { partyMotion } from './partyMotion.js';
import { performer } from './performer.js';

const bytes = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
const company = readCompany(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const rest = Array.from({ length: 42 }, (_, i) =>
  new Vector3().fromArray(company.bind, 3 * i).multiplyScalar(0.0001)
);
const degrees = 180 / Math.PI;

test('both hands keep local articulation and replay the same poses in reverse', () => {
  const motion = partyMotion(company.bind);
  const atBeat = (rig, mesh, sample, spot, beat) => {
    const energy = 0.49 * 0.71 + 0.31 * 0.41;
    const accent = Math.max(0, Math.cos(beat * 2 * Math.PI)) ** 3 * (0.19 + 0.81 * energy);
    sample(beat + spot.phase + 0.083 * Math.sin(0.14 * beat + spot.index * 2.72)
      + 0.052 * Math.sin(Math.PI * beat + spot.phase));
    motion.dance(rig, mesh, spot, beat, energy, accent);
  };
  const relative = (rig, base, tip) =>
    new Quaternion().setFromRotationMatrix(rig[base]).invert()
      .multiply(new Quaternion().setFromRotationMatrix(rig[tip]));
  const at = (out, rig, joint) => out.copy(rest[joint]).applyMatrix4(rig[joint]);
  const shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3(), identity = new Quaternion();
  for (const spot of guestList().filter(({ role }) => role === 'dance')) {
    const mesh = new Group();
    const { rig, sample } = danceTrack(company, spot.take);
    const frames = [];
    const straight = [0, 0];
    for (let frame = 0; frame <= 240; frame++) {
      const beat = 63 + frame / 30;
      atBeat(rig, mesh, sample, spot, beat);
      for (const [side, upper] of [11, 24].entries()) {
        at(elbow, rig, upper + 1);
        at(shoulder, rig, upper).negate().add(elbow);
        at(wrist, rig, upper + 2).sub(elbow);
        straight[side] = shoulder.angleTo(wrist) * degrees < 5 ? straight[side] + 1 : 0;
        assert(straight[side] < 12, `guest ${spot.index + 1} stays at full elbow extension`);
      }
      const fingers = [11, 24].flatMap((upper, side) =>
        Array.from({ length: 5 }, (_, i) => [
          relative(rig, upper + 2, upper + 3 + i),
          relative(rig, upper + 3 + i, 32 + 5 * side + i),
        ]).flat());
      const previous = frames.at(-1)?.fingers;
      if (previous) {
        fingers.forEach((finger, i) => assert(finger.angleTo(previous[i]) * degrees < 7,
          `fast local finger turn on guest ${spot.index + 1}, joint ${i}`));
      }
      frames.push({ beat, fingers });
    }
    for (const link of [5, 15]) {
      const angles = frames.map(({ fingers }) => fingers[link].angleTo(identity) * degrees);
      assert(Math.max(...angles) - Math.min(...angles) > 8, 'middle finger stays rigid');
    }
    for (const { beat, fingers } of frames.reverse()) {
      atBeat(rig, mesh, sample, spot, beat);
      for (let side = 0; side < 2; side++) {
        const upper = 11 + 13 * side;
        for (let i = 0; i < 5; i++) {
          const base = upper + 3 + i, tip = 32 + 5 * side + i, index = 10 * side + 2 * i;
          assert(1 - Math.abs(relative(rig, upper + 2, base).dot(fingers[index])) < 1e-10);
          assert(1 - Math.abs(relative(rig, base, tip).dot(fingers[index + 1])) < 1e-10);
        }
      }
    }
  }
});

test('fallback digits branch from the arm mesh and move in wrist space', () => {
  const actor = performer(0, {});
  const { geometry, material } = actor.mesh;
  const { armSurface, digitSkin, joint, position } = geometry.attributes;
  const edgeUse = new Map(), connectedToPalm = new Set();
  for (let t = 0; t < geometry.index.count; t += 3) {
    const triangle = [0, 1, 2].map((k) => geometry.index.getX(t + k));
    if (!triangle.every((v) => armSurface.getX(v) || digitSkin.getX(v))) continue;
    const branch = triangle.find((v) => digitSkin.getX(v));
    if (branch !== undefined && triangle.some((v) => armSurface.getX(v))) {
      connectedToPalm.add(digitSkin.getX(branch));
    }
    for (let k = 0; k < 3; k++) {
      const a = triangle[k], b = triangle[(k + 1) % 3];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const usages = edgeUse.get(key) ?? [];
      usages.push(a < b ? 1 : -1);
      edgeUse.set(key, usages);
    }
  }
  assert.equal(connectedToPalm.size, 10);
  for (const [edge, usages] of edgeUse) {
    const [a, b] = edge.split(':').map(Number);
    if (position.getY(a) < -0.58 && position.getY(b) < -0.58) {
      assert.deepEqual(usages.sort(), [-1, 1], `open or non-manifold hand edge ${edge}`);
    }
  }
  const matrices = material.uniforms.digitRig.value;
  actor.update(7, 0.49, 0.15, 0);
  const localTip = (i) => actor.rig[6 + 6 * Math.floor(i / 10)].clone().invert().multiply(matrices[i]);
  const fingers = matrices.map((_, i) => localTip(i));
  actor.update(7.31, 0.49, 0.15, 0);
  for (const [i, initial] of fingers.entries()) {
    assert(!initial.equals(localTip(i)));
  }
  assert(joint.count === digitSkin.count && joint.count === position.count);
  actor.dispose();
});
