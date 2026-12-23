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

test('live musical dramaturgy keeps anatomical invariants across phase transitions and tempos', () => {
  const m = performance(matrices(), matrices());
  const thumb = new Vector3(),
    tip = new Vector3(),
    mid = new Vector3(),
    base = new Vector3();
  const leftAllowed = new Set([0, 1, 2, 3, 5, 14, 'point', null]);
  const rightAllowed = new Set([7, 8, 9, 10, 11, 13, 'ear', 'raise', null]);
  const timeline = [
    ['breakdown', 4.5, 0.25, null],
    ['build', 3.0, 0.55, 1.5],
    ['drop', 4.0, 0.92, null],
    ['groove', 4.0, 0.68, null],
    ['paused', 1.5, 0.0, null],
  ];
  const seenPhases = new Set();
  const breakdownActions = new Set();
  let sawDropRaise = false;

  for (const hz of [1.4, 2.0, 2.35]) {
    let clock = 10;
    let dropAge = Infinity;
    const old = m.hands.map(() => new Vector3());
    let firstFrame = true;
    for (const [phase, dur, energy, startTtd] of timeline) {
      const steps = Math.round(dur * 60);
      for (let i = 0; i < steps; i++) {
        const secInPhase = i / 60;
        clock += 1 / 60;
        const playing = phase !== 'paused';
        if (phase === 'drop') dropAge = secInPhase;
        else if (phase === 'groove') dropAge = 4.0 + secInPhase;
        else dropAge = Infinity;
        const timeToDrop = phase === 'build' ? Math.max(0.05, startTtd * (1 - secInPhase / dur)) : null;
        const music = playing
          ? {
              playing: true,
              phase,
              confidence: 0.9,
              energy,
              lowRatio: phase === 'breakdown' ? 0.35 : phase === 'build' ? 0.55 : 1.1,
              timeToDrop,
              dropAge,
              dropPulse: Number.isFinite(dropAge) ? Math.exp(-dropAge / 1.4) : 0,
            }
          : { playing: false, phase: 'groove', confidence: 0, energy: 0, dropAge: Infinity, dropPulse: 0 };

        m.update(clock, hz * clock, energy, clock, music);
        if (playing) seenPhases.add(phase);
        assert(m.hands[0].wrist.distanceTo(m.hands[1].wrist) > 0.135, `wrist crossing in ${phase} at ${hz}Hz`);
        for (const [j, h] of m.hands.entries()) {
          const allowed = j === 0 ? leftAllowed : rightAllowed;
          assert(allowed.has(h.action), `unexpected action ${h.action} on hand ${j}`);
          if (playing && phase === 'breakdown') breakdownActions.add(h.action);
          if (playing && phase === 'drop' && h.action === 'raise') sawDropRaise = true;
          const first = armStart(h.side);
          const palm = tip.set(0, 0, 1).transformDirection(m.poses[first + 2]);
          const flexion = (palm.angleTo(base.subVectors(h.wrist, h.elbow)) * 180) / Math.PI;
          assert(flexion < (m.controls[h.action] ? 45 : 55), `wrist angle ${flexion} in ${phase}`);
          assert(Math.abs(h.root.distanceTo(h.elbow) - 0.321) < 1e-6);
          assert(Math.abs(h.elbow.distanceTo(h.wrist) - 0.281) < 1e-6);
          assert(h.elbow.x * h.side > 0.18);
          // Only assert per-frame wrist step within live playback (mode switch from live->paused resets to 16s loop)
          if (!firstFrame && playing && i > 0) {
            assert(h.wrist.distanceTo(old[j]) < 0.05, `wrist jump ${h.wrist.distanceTo(old[j])} in ${phase} at ${hz}Hz`);
          }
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
        }
        firstFrame = false;
      }
    }
  }
  assert.deepEqual(seenPhases, new Set(['breakdown', 'build', 'drop', 'groove']));
  assert(!breakdownActions.has('raise') && !breakdownActions.has('point'));
  assert(sawDropRaise, 'expected right hand raise during drop');

  // Verify live crowdResponse gating and staggered drop wave
  const cast = guestList();
  const bdMusic = { playing: true, phase: 'breakdown', confidence: 0.9, energy: 0.3, dropAge: Infinity };
  const buildMusic = { playing: true, phase: 'build', confidence: 0.9, energy: 0.6, dropAge: Infinity };
  assert.equal(cast.filter((g) => crowdResponse(0, g, bdMusic) > 0).length, 0);
  assert.equal(cast.filter((g) => crowdResponse(0, g, buildMusic) > 0).length, 0);
  const earlyDrop = { playing: true, phase: 'drop', confidence: 0.95, energy: 0.95, dropAge: 0.6 };
  const fullDrop = { playing: true, phase: 'drop', confidence: 0.95, energy: 0.95, dropAge: 1.9 };
  const tailGroove = { playing: true, phase: 'groove', confidence: 0.9, energy: 0.75, dropAge: 5.5 };
  const earlyCount = cast.filter((g) => crowdResponse(0, g, earlyDrop) > 0.5).length;
  const fullCount = cast.filter((g) => crowdResponse(0, g, fullDrop) > 0.5).length;
  const tailCount = cast.filter((g) => crowdResponse(0, g, tailGroove) > 0.5).length;
  assert(earlyCount > 0 && earlyCount < fullCount);
  assert(fullCount > 20);
  assert(tailCount > 0 && tailCount < fullCount);
});

test('djConsole meters reflect live bands when playing and drop to standby when paused', () => {
  const clock = { value: 1 };
  const artist = resident({ time: clock, night: { value: 0.4 } }, scan(), new AbortController().signal, null, null);
  const mixer = artist.mesh.getObjectByName('Two players and four channel mixer');
  const { meters, master, deckActive, waveTex, trackSpin } = mixer.material.uniforms;
  const trackData = new Uint8Array(25 * 4 * 3);
  for (let i = 0; i < 100; i++) {
    trackData[i * 3] = 220;
    trackData[i * 3 + 1] = 160;
    trackData[i * 3 + 2] = 110;
  }
  const playingRadio = {
    playing: true,
    beat: 4,
    beatHz: 2,
    bass: 0.85,
    mid: 0.6,
    top: 0.45,
    music: {
      playing: true,
      phase: 'groove',
      confidence: 0.9,
      energy: 0.75,
      progress: 0.42,
      localTime: 2.0,
      data: trackData,
      nextData: null,
      dropAge: Infinity,
      dropPulse: 0,
    },
  };
  for (let i = 0; i < 60; i++) {
    clock.value += 1 / 60;
    artist.update(clock.value, playingRadio, 0.75, -1, 0, 1.7);
  }
  assert(deckActive.value > 0.95);
  assert(meters.value.y > 0.3 && meters.value.z > 0.3);
  assert(master.value.x > 0.4 && master.value.y > 0.4);
  assert(waveTex.value.image.data.some((v) => v > 0));
  const spinPlaying = trackSpin.value;
  assert(spinPlaying > 1);

  const pausedRadio = { playing: false, beat: 4, bass: 0.85, mid: 0.6, top: 0.45, music: { playing: false, confidence: 0 } };
  for (let i = 0; i < 90; i++) {
    clock.value += 1 / 60;
    artist.update(clock.value, pausedRadio, 0, -1, 0, 1.7);
  }
  assert(deckActive.value < 0.05);
  assert(meters.value.x < 0.05 && meters.value.y < 0.05 && meters.value.z < 0.05 && meters.value.w < 0.05);
  assert(master.value.x < 0.05 && master.value.y < 0.05);
  const spinPaused = trackSpin.value;
  clock.value += 1 / 60;
  artist.update(clock.value, pausedRadio, 0, -1, 0, 1.7);
  assert(Math.abs(trackSpin.value - spinPaused) < 0.001, 'jog platter kept spinning while paused');
  artist.dispose();
});
