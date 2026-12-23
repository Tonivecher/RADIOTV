import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Group, Matrix4, Vector3 } from 'three';
import { readPortrait } from './djPortrait.js';
import { handSkin, readHand } from './djHands.js';
import { armStart, fingers, performance, surface, crowdResponse, setTime } from './djSet.js';
import { resident } from './resident.js';
import { deckParty, guestList } from './deck.js';
import { illumination } from './illumination.js';

const matrices = () => Array.from({ length: 42 }, () => new Matrix4());
const handData = () =>
  Uint8Array.from(gunzipSync(readFileSync(new URL('./cast/hand.bin', import.meta.url)))).buffer;
const scan = () =>
  readPortrait(
    Uint8Array.from(gunzipSync(readFileSync(new URL('./cast/resident.bin', import.meta.url)))).buffer
  );

test('the portrait has its own moving eyelids, UVs and a shaded, closed jawline', () => {
  const { geometry, texture } = scan();
  const { position, normal, uv, eyelid } = geometry.attributes;
  assert(position.count > 600);
  assert(geometry.index.array.every((i) => i < position.count));
  assert(normal.array.every(Number.isFinite));
  assert(uv.array.every((v) => v >= 0 && v <= 1));
  assert(eyelid.array.some((x) => x < -0.001) && eyelid.array.some((x) => x > 0.001));
  assert.throws(() => readPortrait(new ArrayBuffer(16)), /Bad portrait/);
  texture.dispose();
  geometry.dispose();
});

test('both hands keep reach, knob grip, moving caps and key travel at six different tempos', () => {
  const m = performance(matrices(), matrices());
  const actions = new Set(),
    pressed = new Set();
  const thumb = new Vector3(),
    tip = new Vector3(),
    mid = new Vector3(),
    base = new Vector3();
  for (const hz of [1.32, 1.9, 2, 2.1, 2.29, 2.56]) {
    const old = m.hands.map(() => new Vector3());
    for (let i = 0; i < 16 * 60; i++) {
      const time = 48 + i / 60;
      m.update(time, hz * time, 0.85, time);
      assert(m.hands[0].wrist.distanceTo(m.hands[1].wrist) > 0.135);
      for (const [j, h] of m.hands.entries()) {
        const first = armStart(h.side);
        const palm = tip.set(0, 0, 1).transformDirection(m.poses[first + 2]);
        const flexion = palm.angleTo(base.subVectors(h.wrist, h.elbow)) * 180 / Math.PI;
        assert(flexion < (m.controls[h.action] ? 45 : 55), `wrist angle ${flexion} at ${time}`);
        assert(Math.abs(h.root.distanceTo(h.elbow) - 0.321) < 1e-6);
        assert(Math.abs(h.elbow.distanceTo(h.wrist) - 0.281) < 1e-6);
        assert(h.elbow.x * h.side > 0.18);
        if (i) assert(h.wrist.distanceTo(old[j]) < 0.05);
        old[j].copy(h.wrist);
        for (let digit = 0; digit < 5; digit++) {
          const idx = first + 3 + digit * 3;
          for (let k = 0; k < 3; k++) {
            tip.set(0, 0, fingers[digit][k]).applyMatrix4(m.poses[idx + k]);
            if (k < 2) assert(tip.distanceTo(base.setFromMatrixPosition(m.poses[idx + k + 1])) < 1e-6);
          }
          if (tip.z > 0.197) assert(tip.y >= surface + 0.006);
        }
        if (h.action === null) continue;
        actions.add(h.action);
        const c = m.controls[h.action];
        if (!c) continue;
        base.set(0, c.top, 0).applyMatrix4(m.desk[c.joint]);
        assert(base.distanceTo(c.position) < 1e-6);
        if (c.type === 'gain' || c.type === 'filter') {
          thumb.set(0, 0, fingers[4][2]).applyMatrix4(m.poses[first + 17]);
          mid.lerpVectors(h.tip, thumb, 0.5);
          assert(Math.abs(thumb.distanceTo(h.tip) - 0.04) < 1e-5);
          assert(Math.hypot(mid.x - base.x, mid.z - base.z) < 1e-5);
          assert(mid.y < base.y && mid.y > base.y - 0.015);
        } else {
          const radius = c.type === 'jog' ? 0.059 : 0;
          assert(Math.abs(Math.hypot(base.x - h.tip.x, base.z - h.tip.z) - radius) < 1e-5);
          assert(Math.abs(h.tip.y - base.y - 0.0075) < 1e-6);
        }
        if (c.press > 0.99) pressed.add(h.action);
      }
    }
  }
  assert.deepEqual(pressed, new Set([3, 10, 11, 13]));
  for (const id of ['ear', 'point', 'raise', 0, 1, 2, 5, 7, 8, 9, 14]) assert(actions.has(id));
});

test('both skinned hands keep fingertips on the controls and thumbs above the platter', () => {
  const data = handData();
  const geometry = readHand(data);
  const skin = handSkin(geometry, {});
  const { position, joints, weights } = geometry.attributes;
  const palette = skin.mesh.material.uniforms.palette.value;
  const m = performance(matrices(), matrices());
  const rest = new Vector3(), point = new Vector3(), part = new Vector3();
  const touched = new Set();
  for (const t of [50.6, 52.6, 54.2, 55.9, 61.3]) {
    m.update(t, 2 * t, 0.8, t);
    skin.update(m.poses);
    for (const h of m.hands) {
      const control = m.controls[h.action];
      if (!control) continue;
      const half = position.count / 2;
      const offset = h.side > 0 ? 0 : half;
      let nearest = Infinity;
      for (let i = offset; i < offset + half; i++) {
        const bone = joints.getX(i) % 17;
        if (bone < 2) continue;
        rest.fromBufferAttribute(position, i);
        point.setScalar(0);
        for (let j = 0; j < 4; j++) {
          const transform = palette[joints.getComponent(i, j)];
          point.addScaledVector(part.copy(rest).applyMatrix4(transform), weights.getComponent(i, j));
        }
        assert(point.y > surface);
        point.sub(control.position);
        const radius = Math.hypot(point.x, point.z);
        if (control.type === 'jog' && radius < 0.137) assert(point.y >= -0.001);
        if (bone > 4) continue;
        const knob = control.type === 'filter' || control.type === 'gain';
        nearest = Math.min(nearest, knob ? Math.max(point.y, radius - 0.013) : point.y);
      }
      assert(Math.abs(nearest) < 0.002, `${control.type} contact gap ${nearest}`);
      touched.add(control.type);
    }
  }
  assert.equal(touched.size, 8);
  skin.dispose();
  assert.throws(() => readHand(new ArrayBuffer(4)), /Bad hand header/);
  new DataView(data).setUint16(8, 65535, true);
  assert.throws(() => readHand(data), /Bad hand index/);
});

test('a booth seek restores the same head, hands and desk and frees the scan with the cast', async () => {
  const model = scan(),
    clock = { value: 54.3 };
  const artist = resident({ time: clock, night: { value: 0.4 } }, model,
    new AbortController().signal, null, { hands: Promise.resolve(handData()) });
  await Promise.resolve();
  const radio = { beat: 112, mid: 0.7, bass: 0.7 };
  const draw = (t) => artist.update(t, radio, 0.6, -1, 0, 1.7);
  artist.update(54.3, radio, 0.6, -18, 0, 7.44);
  const detailed = artist.mesh.getObjectByName('Resident hands');
  const simple = artist.mesh.getObjectByName('Distant hands');
  assert(simple.visible && !detailed.visible);
  draw(54.3);
  assert(!simple.visible && detailed.visible);
  const all = [...artist.motion.poses, ...artist.motion.desk, ...detailed.material.uniforms.palette.value];
  const sample = all.map((m) => m.clone());
  draw(57.7);
  assert(!sample[2].equals(all[2]));
  draw(54.3);
  for (const [i, m] of all.entries()) assert(m.equals(sample[i]));
  assert(artist.anchor.y > 1.7);
  const resources = new Set([model.texture]);
  for (const part of artist.mesh.children) {
    resources.add(part.geometry);
    resources.add(part.material);
  }
  const released = new Map();
  for (const r of resources)
    r.addEventListener('dispose', () => released.set(r, (released.get(r) ?? 0) + 1));
  artist.dispose();
  for (const r of resources) assert.equal(released.get(r), 1);
});

test('a late hand download cannot attach to a closed booth', async () => {
  const artist = resident({ time: { value: 2 }, night: { value: 0 } }, scan(),
    new AbortController().signal, null, { hands: Promise.resolve(handData()) });
  artist.dispose();
  await Promise.resolve();
  assert(!artist.mesh.getObjectByName('Resident hands'));
});

test('the resident is present with the lightweight cast and calls for a staggered crowd response', () => {
  const cast = guestList();
  const active = (t) => cast.filter((g) => crowdResponse(setTime(t), g) > 0.5);
  assert.equal(active(56.4).length, 0);
  assert(active(57.9).length > 0 && active(57.9).length < active(59).length);
  assert(active(59).length > 20 && active(59).every((g) => g.role === 'dance'));
  assert(active(64).length > 0 && active(64).length < active(59).length);
  const group = new Group(),
    { u } = illumination();
  const party = deckParty(group, u);
  const draw = (t) => party.update(null, 18, { beat: 2 * t, mid: 0.7, bass: 0.8 }, -18, 0, t);
  draw(56.4);
  const booth = group.getObjectByName('DJ');
  assert(booth.getObjectByName('Two players and four channel mixer'));
  assert(booth.getObjectByName('Resident outfit'));
  const mixer = booth.getObjectByName('Two players and four channel mixer');
  const fader = mixer.material.uniforms.pose.value[10];
  const held = fader.clone();
  party.update(null, 18, { beat: 112.8 }, -18, 0, 56.4, 7, 54.2);
  assert(!fader.equals(held), 'channel fader stalled while camera was stopped');
  draw(58.8);
  assert.equal(group.getObjectByName('DJ'), booth);
  party.dispose();
  assert.equal(group.children.length, 0);
});
