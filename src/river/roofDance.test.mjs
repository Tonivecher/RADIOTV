import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { dancer, readCompany } from './company.js';
import { clearance } from './booth.js';
import { musicalCue, roofDance } from './roofDance.js';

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

test('musicalCue stays baseline when inactive and scales dramaturgy across phases', () => {
  const idle = {
    active: false,
    phase: 'groove',
    confidence: 0,
    bounceScale: 1,
    swayScale: 1,
    armScale: 1,
    jumpScale: 1,
    buildProgress: 0,
    dropImpact: 0,
    chamber: 0,
    surge: 0,
  };
  assert.deepEqual(musicalCue(undefined), idle);
  assert.deepEqual(musicalCue({ playing: false, phase: 'drop', confidence: 1, dropPulse: 1 }), idle);
  assert.deepEqual(musicalCue({ playing: true, phase: 'breakdown', confidence: 0 }), idle);

  const breakdown = musicalCue({ playing: true, phase: 'breakdown', confidence: 1, energy: 0.3 });
  assert.equal(breakdown.active, true);
  assert(Math.abs(breakdown.bounceScale - 0.42) < 1e-12);
  assert(Math.abs(breakdown.armScale - 0.68) < 1e-12);
  assert(Math.abs(breakdown.swayScale - 1.07) < 1e-12);
  assert.equal(breakdown.jumpScale, 0);
  assert(Math.abs(breakdown.chamber - 0.88) < 1e-12);
  assert.equal(breakdown.surge, 0);

  const build = musicalCue({ playing: true, phase: 'build', confidence: 1, timeToDrop: 0.2, energy: 0.9 });
  assert.equal(build.buildProgress, 1);
  assert.equal(build.jumpScale, 0);
  assert(Math.abs(build.surge - 0.38) < 1e-12);
  assert(build.chamber === 0);

  const buildFallback = musicalCue({ playing: true, phase: 'build', confidence: 1, energy: 0.5 });
  assert(Math.abs(buildFallback.buildProgress - 0.625) < 1e-12);

  const drop = musicalCue({ playing: true, phase: 'drop', confidence: 1, dropAge: 0 });
  assert.equal(drop.dropImpact, 1);
  assert(Math.abs(drop.bounceScale - 1.22) < 1e-12);
  assert(Math.abs(drop.armScale - 1.16) < 1e-12);
  assert(Math.abs(drop.swayScale - 1.08) < 1e-12);
  assert.equal(drop.jumpScale, 1);
  assert.equal(drop.chamber, 0);
  assert.equal(drop.surge, 1);

  const groove = musicalCue({ playing: true, phase: 'groove', confidence: 1, dropPulse: 0.5 });
  assert.equal(groove.bounceScale, 1);
  assert(Math.abs(groove.surge - 0.11) < 1e-12);

  const score = roofDance(0, lengths[0]);
  const base = structuredClone(score(2.35, 0.72));
  assert.deepEqual(score(2.35, 0.72, idle), base);
});

test('breakdown -> build -> drop -> groove transitions stay planted, smooth, and inside cabin bounds', () => {
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(company.bind, 3 * i).multiplyScalar(0.0001));
  const { position, joints, weights } = company.mesh.attributes;
  const vertexCount = position.count;
  const fps = 60, bpm = 124;
  const k = 1 - Math.exp(-(1 / fps) * 4.2);

  for (const [id, length] of lengths.entries()) {
    const score = roofDance(id, length);
    const breakdownMood = musicalCue({ playing: true, phase: 'breakdown', confidence: 1, energy: 0.35 });
    const dropMood = musicalCue({ playing: true, phase: 'drop', confidence: 1, dropPulse: 1, energy: 0.9 });
    let minBreak = Infinity, maxBreak = -Infinity, minDrop = Infinity, maxDrop = -Infinity;
    let prevContacts = contacts(score(-1 / 24, 0.6, breakdownMood));
    for (let frame = 0; frame < Math.ceil(length * 24); frame++) {
      const beat = frame / 24;
      const bPose = score(beat, 0.6, breakdownMood);
      const bHeading = bPose.heading;
      const bSink = bPose.sink;
      const bBase = structuredClone(contacts(bPose));
      const dPose = score(beat, 0.6, dropMood);
      const dHeading = dPose.heading;
      const dSink = dPose.sink;
      const dBase = contacts(dPose);
      assert.equal(bHeading, dHeading);
      assert(bBase.some((foot, s) =>
        foot.y < 1e-8 && Object.keys(foot).every((key) => Math.abs(foot[key] - prevContacts[s][key]) < 1e-8)
      ), `sliding support in breakdown at dancer ${id}, frame ${frame}`);
      assert(bBase.every((foot, s) =>
        Object.keys(foot).every((key) => Math.abs(foot[key] - dBase[s][key]) < 1e-8)
      ), `music shifted planted foot at dancer ${id}, frame ${frame}`);
      prevContacts = bBase;

      minBreak = Math.min(minBreak, bSink);
      maxBreak = Math.max(maxBreak, bSink);
      minDrop = Math.min(minDrop, dSink);
      maxDrop = Math.max(maxDrop, dSink);
    }
    assert(maxBreak - minBreak < maxDrop - minDrop, `breakdown bounce not calmer than drop for dancer ${id}`);

    const time = { value: 0 }, actor = dancer(id, company, { time });
    const at = (i) => rest[i].clone().applyMatrix4(actor.rig[i]);
    const wrist = [13, 26].map((index) => ({
      index, rest: rest[index], point: new Vector3(), last: new Vector3(), velocity: new Vector3(),
    }));
    const delta = new Vector3();
    const acceleration = [];
    const smooth = { ...musicalCue(undefined) };
    const totalFrames = 16 * fps;
    let maxY = -Infinity, minY = Infinity, maxR2 = 0;

    for (let frame = 0; frame < totalFrames; frame++) {
      const sec = frame / fps;
      time.value = sec;
      const beat = sec * bpm / 60;
      let music;
      if (sec < 4) music = { playing: true, phase: 'breakdown', confidence: 1, energy: 0.3 };
      else if (sec < 8) music = { playing: true, phase: 'build', confidence: 1, timeToDrop: 0.2 + 1.8 * (1 - (sec - 4) / 4), energy: 0.7 };
      else if (sec < 12) music = { playing: true, phase: 'drop', confidence: 1, dropAge: sec - 8, energy: 0.95 };
      else music = { playing: true, phase: 'groove', confidence: 1, dropPulse: 0, energy: 0.7 };
      const target = musicalCue(music);
      if (frame === 0) Object.assign(smooth, target);
      else {
        for (const key of ['bounceScale', 'swayScale', 'armScale', 'jumpScale', 'buildProgress', 'dropImpact', 'chamber', 'surge']) {
          smooth[key] += (target[key] - smooth[key]) * k;
        }
        smooth.phase = target.phase;
        smooth.confidence = target.confidence;
        smooth.active = target.active;
      }
      const kick = Math.cos(2 * Math.PI * beat);
      const energy = Math.min(1, 0.7 * (0.55 + 0.4 * (0.5 + 0.5 * kick) ** 4) + 0.33 * (0.65 + 0.25 * Math.sin(Math.PI * beat)));
      actor.update(beat, energy, Math.max(0, kick) ** 3 * (0.16 + 0.84 * energy), 0, 1, 3, 0, 0, smooth);
      for (let side = 0; side < 2; side++) {
        const i = 6 + 13 * side;
        const angle = at(i + 1).sub(at(i)).angleTo(at(i + 2).sub(at(i + 1)));
        assert(angle > 0.3 && angle < 1, `knee out of range (${angle}) at dancer ${id}, frame ${frame}`);
      }
      for (const w of wrist) {
        w.point.copy(w.rest).applyMatrix4(actor.rig[w.index]);
        delta.subVectors(w.point, w.last).multiplyScalar(fps);
        if (frame > 0) assert(delta.length() < 3, `wrist jump at dancer ${id}, frame ${frame}`);
        if (frame > 1) acceleration.push(delta.distanceTo(w.velocity) * fps);
        w.last.copy(w.point);
        w.velocity.copy(delta);
      }
      if (frame % 30 === 0 || (sec >= 8 && sec < 9.5 && frame % 10 === 0)) {
        const sx = actor.mesh.scale.x, sy = actor.mesh.scale.y, sz = actor.mesh.scale.z;
        const ry = actor.mesh.rotation.y, cy = Math.cos(ry), sny = Math.sin(ry);
        const rigElems = actor.rig.map((m) => m.elements);
        for (let v = 0; v < vertexCount; v += 4) {
          const px = position.getX(v) * 0.0001;
          const py = position.getY(v) * 0.0001;
          const pz = position.getZ(v) * 0.0001;
          let dx = 0, dy = 0, dz = 0;
          for (let lane = 0; lane < 4; lane++) {
            const wgt = weights.getComponent(v, lane);
            if (!wgt) continue;
            const e = rigElems[joints.getComponent(v, lane)];
            dx += wgt * (e[0] * px + e[4] * py + e[8] * pz + e[12]);
            dy += wgt * (e[1] * px + e[5] * py + e[9] * pz + e[13]);
            dz += wgt * (e[2] * px + e[6] * py + e[10] * pz + e[14]);
          }
          const wx = (dx * sx) * cy + (dz * sz) * sny;
          const wy = dy * sy;
          const wz = -(dx * sx) * sny + (dz * sz) * cy;
          if (wy < minY) minY = wy;
          if (wy > maxY) maxY = wy;
          const r2 = wx * wx + wz * wz;
          if (r2 > maxR2) maxR2 = r2;
        }
      }
    }
    actor.dispose();
    acceleration.sort((a, b) => a - b);
    assert(acceleration[Math.floor(acceleration.length * 0.95)] < 14, `abrupt wrist accel at dancer ${id}`);
    assert(minY > -0.005, `vertex below floor (${minY}) for dancer ${id}`);
    assert(maxY < clearance - 0.04, `vertex near ceiling (${maxY}) for dancer ${id}`);
    assert(maxR2 < 1.32 ** 2, `vertex outside radius (${Math.sqrt(maxR2)}) for dancer ${id}`);
  }
});
