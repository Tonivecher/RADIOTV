import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Group, Matrix4, Vector3 } from 'three';
import { readPortrait } from './djPortrait.js';
import { armStart, fingers, performance, surface, crowdResponse, setTime } from './djSet.js';
import { resident } from './resident.js';
import { deckParty, guestList } from './deck.js';
import { illumination } from './illumination.js';

const matrices = () => Array.from({ length: 42 }, () => new Matrix4());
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

test('a booth seek restores the same head, hands and desk and frees the scan with the cast', () => {
  const model = scan(),
    clock = { value: 54.3 };
  const artist = resident({ time: clock, night: { value: 0.4 } }, model);
  const radio = { beat: 112, mid: 0.7, bass: 0.7 };
  const draw = (t) => artist.update(t, radio, 0.6, -17.8, 0, 7.44);
  draw(54.3);
  const all = [...artist.motion.poses, ...artist.motion.desk];
  const sample = all.map((m) => m.clone());
  draw(57.7);
  assert(!sample[2].equals(all[2]));
  draw(54.3);
  for (const [i, m] of all.entries()) assert(m.equals(sample[i]));
  assert(artist.anchor.y > 1.7);
  let released = 0;
  for (const part of artist.mesh.children) {
    part.geometry.addEventListener('dispose', () => released++);
    part.material.addEventListener('dispose', () => released++);
  }
  model.texture.addEventListener('dispose', () => released++);
  artist.dispose();
  assert.equal(released, 7);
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
