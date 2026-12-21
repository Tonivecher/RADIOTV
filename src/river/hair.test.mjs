import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { dancer, readCompany } from './company.js';
import { hairGuides } from './hair.js';

const axes = {
  up: new Vector3(0, 1, 0),
  forward: new Vector3(0, 0, 1),
};
const guides = (hair) => [...hair.mid, ...hair.end];
const met = (distance) => (v) => v.length() <= distance;
const snapshot = (hair) => guides(hair).map((v) => v.clone());
const syntheticRig = () => Array.from({ length: 6 }, () => new Matrix4());

test('hair lags carriage rotation and settles after the turn', () => {
  const hair = hairGuides(0);
  const rig = syntheticRig();
  const rotation = new Quaternion();
  hair.update(0, rotation, rig, 6);
  rotation.setFromAxisAngle(axes.up, 0.25);
  hair.update(1 / 60, rotation, rig, 6);
  // A positive yaw carries a front guide right. Its offset is to the left.
  assert(hair.end[2].x < -0.02);
  assert(hair.end[2].length() > hair.mid[2].length());
  assert(hair.end[0].x > 0.02);

  const still = snapshot(hair);
  for (let i = 0; i < 10; i++) hair.update(1 / 60, rotation, rig, 6);
  assert.deepEqual(guides(hair), still);
  for (let i = 2; i < 120; i++) hair.update(i / 60, rotation, rig, 6);
  assert(guides(hair).every(met(1e-8)));
});

test('motion continues across the mesh LOD and fades at the simulation cutoff', () => {
  const control = hairGuides(2);
  const crossing = hairGuides(2);
  const rig = syntheticRig();
  const rotation = new Quaternion();
  for (let i = 0; i <= 63; i++) {
    const t = i / 60;
    rig[5].makeRotationAxis(axes.forward, 0.35 * Math.sin(t * 3));
    control.update(t, rotation, rig, 20.999);
    crossing.update(t, rotation, rig, i < 30 ? 20.999 : 21.001);
    assert.deepEqual(guides(crossing), guides(control));
  }
  assert(crossing.end.some((v) => v.length() > 0.002));
  const t = 63 / 60;
  crossing.update(t, rotation, rig, 29);
  assert(guides(crossing).every((v, i) => v.distanceTo(guides(control)[i].clone().multiplyScalar(0.5)) < 1e-12));
  crossing.update(t, rotation, rig, 31.999);
  assert(guides(crossing).every(met(1e-8)));
  crossing.update(t, rotation, rig, 32);
  assert(guides(crossing).every(met(0)));

  rotation.setFromAxisAngle(axes.up, -1.3);
  crossing.update(t + 2, rotation, rig, 31.9);
  assert(guides(crossing).every(met(0)));
  crossing.update(t + 2 + 1 / 60, rotation, rig, 31.5);
  assert(guides(crossing).every(met(1e-8)));
  crossing.update(t - 1, rotation, rig, 6);
  assert(guides(crossing).every(met(0)));
});

test('seven recorded dances retain their motion at 24, 30 and 60 fps', () => {
  const packed = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
  const company = readCompany(new Uint8Array(packed).buffer);
  const poses = [5, 12, 13, 25, 26];
  const signatures = new Set();

  function sample(id, fps) {
    const time = { value: 0 };
    const actor = dancer(id, company, { time });
    const { hairEnd, hairMid } = actor.mesh.material.uniforms;
    const offsets = [], joints = [];
    let maxTip = 0;
    for (let i = 0; i <= fps * 5; i++) {
      const t = i / fps;
      time.value = t;
      const distance = 21 + 0.5 * Math.cos(t * 4);
      actor.update(2.08 * t, 0.76, 0.42, 0.18 + 0.22 * Math.sin(t * 2), 0.85, distance);
      assert.equal(actor.mesh.geometry, distance > 21 ? company.distant : company.mesh);
      for (const v of hairEnd.value) maxTip = Math.max(maxTip, v.length());
      if (i % (fps / 6) === 0) {
        offsets.push([...hairMid.value, ...hairEnd.value].map((v) => v.clone()));
        joints.push(poses.map((j) => actor.rig[j].elements.slice()));
      }
    }
    actor.dispose();
    assert(maxTip > 0.012 && maxTip < 0.089);
    return { offsets, joints };
  }

  for (let id = 0; id < 7; id++) {
    const reference = sample(id, 60);
    signatures.add(JSON.stringify(reference.offsets[12]));
    for (const fps of [24, 30]) {
      const replay = sample(id, fps);
      assert.deepEqual(replay.joints, reference.joints);
      for (const [i, frame] of replay.offsets.entries()) {
        for (const [j, v] of frame.entries()) {
          const delta = v.distanceTo(reference.offsets[i][j]);
          assert(delta < 0.012, `dancer ${id}, ${fps} fps, frame ${i}, guide ${j}: ${delta}`);
        }
      }
    }
  }
  assert.equal(signatures.size, 7);
});
