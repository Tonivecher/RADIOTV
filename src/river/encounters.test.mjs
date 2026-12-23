import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Euler, Group, Quaternion, Vector3 } from 'three';
import { danceTrack, readCompany } from './company.js';
import { guestList } from './deck.js';
import { dialogue, resolveDialogueBucket, thoughtAt } from './deckDialogue.js';
import { deckEncounters, meetings } from './encounters.js';
import { partyMotion } from './partyMotion.js';
import { musicalCue } from './roofDance.js';
import { deckActivities, socialGuests } from './socialDeck.js';
import { sequence } from './travelling.js';
import { lane, shipMotion, voyage, voyagePeriod } from './voyage.js';

test('six brief cues per pass, with a matching reply and twenty different passes in both languages', () => {
  const cast = guestList(), arrange = deckEncounters(cast);
  const cues = new Set();
  let active = 0;
  for (let tick = 0; tick < 700; tick++) {
    const cue = thoughtAt(tick / 10);
    if (!cue) continue;
    active++;
    cues.add(cue);
  }
  assert(active < 140);
  assert.equal(new Set([...cues].map(c => c.id)).size, 6);
  let end = 0;
  for (const cue of cues) {
    assert(cue.start > end && cast[cue.id]);
    end = cue.start + cue.duration;
    arrange(cue.start + 1);
    if (cue.slot > 1) continue;
    const [a, b] = meetings[cue.slot];
    assert.equal(cue.id, cue.reply ? b : a);
    assert.equal(cast[cue.id].meeting.say, 1);
    const other = cast[cue.reply ? a : b].meeting;
    assert.equal(other.hear, 1);
    assert.equal(other.say, 0);
  }
  const saved = new Map(), ru = new Set(), en = new Set();
  const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  let line = dialogue(storage);
  for (let lap = 0; lap < 20; lap++) {
    if (lap === 9) line = dialogue(storage); // Reload, preserving just the four counters.
    for (const cue of cues) {
      const russian = line(cue, lap, false);
      const english = line(cue, lap, true);
      assert(russian && english && russian !== english);
      assert.equal(line(cue, lap, false), russian);
      ru.add(russian);
      en.add(english);
    }
  }
  assert.equal(ru.size, 120);
  assert.equal(en.size, 120);
  assert.equal(saved.size, 4);
  const [first, reply] = cues;
  assert.equal(line(reply, 20, false), [...ru][1]);
  assert.equal(line(first, 20, false), [...ru][0]);
});

test('eleven couples meet face to face, clear the camera and other guests, and return home', () => {
  const cast = guestList(), arrange = deckEncounters(cast), run = sequence(21);
  const partners = cast.filter(p => p.meeting);
  const activities = deckActivities(voyagePeriod);
  assert.equal(partners.length, 22);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  for (const [a, b, start, end] of meetings) {
    arrange(start + 1);
    const left = cast[a].meeting, right = cast[b].meeting;
    assert.equal(left.chat, 1);
    assert.equal(right.chat, 1);
    assert(distance(left, right) < 1.3);
    assert(Math.cos(left.yaw - right.yaw) < -0.999);
    assert((right.x - left.x) * Math.sin(left.yaw) + (right.z - left.z) * Math.cos(left.yaw) > 1);
    arrange(start + 5);
    assert.equal(left.duet, 1);
    assert.equal(right.duet, 1);
    arrange(end + 6);
    for (const guest of [cast[a], cast[b]]) {
      assert.equal(distance(guest, guest.meeting), 0);
      assert.equal(guest.meeting.amount, 0);
      assert.equal(guest.meeting.touch, 0);
    }
  }
  for (let frame = 8 * 30; frame < 50 * 30; frame++) {
    const t = frame / 30;
    arrange(t);
    const s = voyage(run, t, 1.6, 0, t, -9.6), m = shipMotion(t);
    const eye = new Vector3(s.cameraX - s.shipX, s.eye + 9.6 - m.heave, s.cameraZ - lane)
      .applyQuaternion(new Quaternion().setFromEuler(new Euler(m.pitch, Math.PI, m.roll, 'YXZ')).invert());
    const visitors = socialGuests.slice(0, 3).map(guest => activities.sample(guest, t, {}));
    for (const guest of partners) {
      const p = guest.meeting;
      assert(distance(p, eye) > 1.08, 'camera at ' + t);
      for (const other of cast) {
        if (guest === other || other.role === 'balcony') continue;
        assert(distance(p, other.meeting ?? other) > 1.02, 'deck at ' + t);
      }
      for (const visitor of visitors) assert(distance(p, visitor) > 0.9, 'visitor at ' + t);
    }
  }
});

test('the supporting shoe stays planted through a turn and partners reach the same handhold', () => {
  const bytes = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
  const company = readCompany(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const cast = guestList(), arrange = deckEncounters(cast), motion = partyMotion(company.bind);
  let joined = 0;
  for (const [a, b, start] of meetings) {
    const partners = [cast[a], cast[b]].map(guest => {
      const mesh = new Group();
      mesh.scale.multiplyScalar(guest.scale * (guest.style >= 4 ? 1.054 : 1));
      if (guest.style >= 4) mesh.scale.x *= 1.023;
      const p = guest.meeting;
      p.scaleX = mesh.scale.x;
      p.scaleZ = mesh.scale.z;
      const { rig, sample } = danceTrack(company, guest.take);
      const world = j => new Vector3().fromArray(company.bind, j * 3)
        .multiplyScalar(0.0001).applyMatrix4(rig[j]).applyMatrix4(mesh.matrix);
      const planted = [];
      return beat => {
        if (p.amount !== 1) return;
        mesh.position.set(p.x, guest.y, p.z);
        mesh.rotation.y = p.yaw;
        sample(beat + guest.phase);
        const pose = motion.step(rig, guest, beat, 0.65, 0.3, 2.1);
        motion.dance(rig, mesh, guest, beat, 0.65, 0.3, pose);
        mesh.updateMatrix();
        for (const [k, j] of [8, 21].entries()) {
          const shoe = pose.feet[k].y < 1e-8 ? world(j) : null;
          if (shoe && planted[k]) assert(shoe.distanceTo(planted[k]) < 1e-6);
          planted[k] = shoe;
        }
        assert(planted.some(Boolean));
        if (p.touch === 1) return world(p.hand > 0 ? 16 : 29);
      };
    });
    let held = false;
    for (let frame = -240; frame <= 360; frame++) {
      const t = start + frame / 60;
      arrange(t);
      const [left, right] = partners.map(pose => pose(t * 2.1));
      if (!left && !right) continue;
      assert(left && right && left.distanceTo(right) < 0.09);
      held = true;
    }
    if (held) joined++;
  }
  assert.equal(joined, 8);
});

test('dialogue with live music context matches phase, avoids repeats, and swaps drop lines on pause', () => {
  assert.equal(resolveDialogueBucket(undefined), 'paused');
  assert.equal(resolveDialogueBucket({ playing: false, phase: 'drop', lowRatio: 1, bass: 1 }), 'paused');
  assert.equal(resolveDialogueBucket({ playing: true, phase: 'drop', lowRatio: 0.5, bass: 0.2 }), 'drop');
  assert.equal(resolveDialogueBucket({ playing: true, phase: 'groove', lowRatio: 0.95, bass: 0.55 }), 'drop');
  assert.equal(resolveDialogueBucket({ playing: true, phase: 'breakdown', lowRatio: 0.3, bass: 0.1 }), 'breakdown');
  assert.equal(resolveDialogueBucket({ playing: true, phase: 'build', lowRatio: 0.5, bass: 0.2 }), 'breakdown');
  assert.equal(resolveDialogueBucket({ playing: true, phase: 'groove', lowRatio: 0.8, bass: 0.4 }), 'neutral');

  const cues = [];
  for (let tick = 0; tick < 700; tick++) {
    const cue = thoughtAt(tick / 10);
    if (cue && !cues.includes(cue)) cues.push(cue);
  }
  const floorAsk = cues.find((c) => c.slot === 1 && !c.reply);
  const floorReply = cues.find((c) => c.slot === 1 && c.reply);
  const djCue = cues.find((c) => c.slot === 3);
  const dropLines = new Set([
    'А теперь бас',
    'Проверим сабы',
    'Вот тут хлопаем!',
    'Слышно на носу?',
    'Сейчас будет хаус',
    'Чего улыбаешься?',
    'Ты поёшь басами!',
  ]);
  const breakLines = new Set([
    'Люблю этот брейк',
    'Ловите переход',
    'Сведу на слух',
    'Узнали вступление?',
    'Слышите саксофон?',
    'Готовы петь?',
    'А если медленнее?',
    'Давай в полтемпа',
  ]);

  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) };
  const line = dialogue(storage);

  const phases = [
    { playing: false, phase: 'drop', confidence: 1, lowRatio: 1, bass: 0.9 },
    { playing: true, phase: 'breakdown', confidence: 1, lowRatio: 0.3, bass: 0.2 },
    { playing: true, phase: 'drop', confidence: 1, lowRatio: 0.96, bass: 0.7 },
    { playing: true, phase: 'groove', confidence: 1, lowRatio: 0.8, bass: 0.4 },
  ];
  let prevDj = null, prevFloor = null;
  for (let lap = 0; lap < 40; lap++) {
    const ctx = phases[lap % phases.length];
    const djRu = line(djCue, lap, false, ctx);
    const djEn = line(djCue, lap, true, ctx);
    assert(djRu !== djEn);
    assert.equal(line(djCue, lap, false, ctx), djRu);
    assert.notEqual(djRu, prevDj, `repeated DJ line on lap ${lap}`);
    prevDj = djRu;

    const flRu = line(floorAsk, lap, false, ctx);
    const flReplyRu = line(floorReply, lap, false, ctx);
    assert.notEqual(flRu, prevFloor, `repeated floor line on lap ${lap}`);
    prevFloor = flRu;

    if (!ctx.playing) {
      assert(!dropLines.has(djRu) && !breakLines.has(djRu));
      assert(!dropLines.has(flRu) && !dropLines.has(flReplyRu));
      assert(!breakLines.has(flRu) && !breakLines.has(flReplyRu));
    } else if (ctx.phase === 'breakdown') {
      assert(breakLines.has(djRu), `expected breakdown DJ line, got ${djRu}`);
      assert(!dropLines.has(flRu) && !dropLines.has(flReplyRu));
      if (lap === 1) assert(breakLines.has(flRu) && breakLines.has(flReplyRu));
    } else if (ctx.phase === 'drop') {
      assert(dropLines.has(djRu), `expected drop DJ line, got ${djRu}`);
      if (lap === 2) assert(dropLines.has(flRu) && dropLines.has(flReplyRu));
    } else {
      assert(!dropLines.has(djRu) && !breakLines.has(djRu));
      assert(!dropLines.has(flRu) && !dropLines.has(flReplyRu));
    }
  }

  // Consecutive drop laps on floor never repeat its single drop line.
  const floorSaved = new Map();
  const floorLine = dialogue({ getItem: (k) => floorSaved.get(k), setItem: (k, v) => floorSaved.set(k, v) });
  const dropCtx = { playing: true, phase: 'drop', confidence: 1, lowRatio: 0.96, bass: 0.8 };
  const firstDropFloor = floorLine(floorAsk, 0, false, dropCtx);
  const secondDropFloor = floorLine(floorAsk, 1, false, dropCtx);
  assert(dropLines.has(firstDropFloor));
  assert.notEqual(secondDropFloor, firstDropFloor);
  assert(!dropLines.has(secondDropFloor));

  // Pausing mid-bubble swaps cached drop line immediately to a deterministic neutral line.
  const pauseSaved = new Map();
  const pauseLine = dialogue({ getItem: (k) => pauseSaved.get(k), setItem: (k, v) => pauseSaved.set(k, v) });
  const pausedCtx = { playing: false, phase: 'drop', confidence: 1, lowRatio: 1, bass: 0.8 };
  const liveDj = pauseLine(djCue, 5, false, dropCtx);
  assert(dropLines.has(liveDj));
  const swappedDj = pauseLine(djCue, 5, false, pausedCtx);
  assert(!dropLines.has(swappedDj) && !breakLines.has(swappedDj));
  assert.equal(pauseLine(djCue, 5, false, pausedCtx), swappedDj);
  assert.notEqual(pauseLine(djCue, 5, true, pausedCtx), swappedDj);

  const liveFloor = pauseLine(floorAsk, 5, false, dropCtx);
  assert(dropLines.has(liveFloor));
  const swappedFloorReply = pauseLine(floorReply, 5, false, pausedCtx);
  assert(!dropLines.has(swappedFloorReply) && !breakLines.has(swappedFloorReply));
  assert.equal(pauseLine(floorReply, 5, false, pausedCtx), swappedFloorReply);

  // Cache bounded <= 32 laps: after inserting laps 10..45, lap 10 is evicted while lap 45 stays cached.
  const evictSaved = new Map();
  const evictLine = dialogue({ getItem: (k) => evictSaved.get(k), setItem: (k, v) => evictSaved.set(k, v) });
  const grooveCtx = { playing: true, phase: 'groove', confidence: 1, lowRatio: 0.7, bass: 0.4 };
  const lap10First = evictLine(djCue, 10, false, grooveCtx);
  let lastLapText;
  for (let lap = 11; lap <= 45; lap++) lastLapText = evictLine(djCue, lap, false, grooveCtx);
  assert.equal(evictLine(djCue, 45, false, grooveCtx), lastLapText);
  const lap10AfterEvict = evictLine(djCue, 10, false, grooveCtx);
  assert(typeof lap10First === 'string' && typeof lap10AfterEvict === 'string');
});

test('partyMotion scales bounce and jumps by mood while keeping planted feet locked', () => {
  const bytes = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
  const company = readCompany(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const motion = partyMotion(company.bind);
  const spot = guestList().find((s) => s.role === 'dance');
  const { rig, sample } = danceTrack(company, spot.take);
  const breakdown = musicalCue({ playing: true, phase: 'breakdown', confidence: 1, energy: 0.3 });
  const drop = musicalCue({ playing: true, phase: 'drop', confidence: 1, dropPulse: 1, energy: 0.9 });
  const elbowBendLimit = (145 * Math.PI) / 180;
  const frameFlipLimit = Math.PI / 4;
  const rest = Array.from({ length: 42 }, (_, i) =>
    new Vector3().fromArray(company.bind, 3 * i).multiplyScalar(0.0001));
  const upper = new Vector3(), lower = new Vector3(), elbow = new Vector3();
  const prevRot = [new Quaternion(), new Quaternion(), new Quaternion(), new Quaternion()];
  const curRot = new Quaternion();

  for (const mood of [breakdown, drop]) {
    let maxJump = 0;
    for (let frame = 0; frame < 60 * 16; frame++) {
      const beat = frame / 30;
      sample(beat + spot.phase);
      const basePose = structuredClone(motion.step(rig, spot, beat, 0.7, 0.3, 2));
      sample(beat + spot.phase);
      const pose = motion.step(rig, spot, beat, 0.7, 0.3, 2, mood);
      motion.dance(rig, new Group(), spot, beat, 0.7, 0.3, pose);
      maxJump = Math.max(maxJump, pose.jump);
      for (let k = 0; k < 2; k++) {
        for (const key of ['x', 'z', 'y', 'yaw', 'pitch']) {
          assert(Math.abs(pose.feet[k][key] - basePose.feet[k][key]) < 1e-12);
        }
        const i = 11 + 13 * k;
        elbow.copy(rest[i + 1]).applyMatrix4(rig[i + 1]);
        upper.copy(rest[i]).applyMatrix4(rig[i]).negate().add(elbow);
        lower.copy(rest[i + 2]).applyMatrix4(rig[i + 2]).sub(elbow);
        assert(upper.angleTo(lower) < elbowBendLimit, 'elbow fold exceeded 145 deg under mood');
        for (let link = 0; link < 2; link++) {
          curRot.setFromRotationMatrix(rig[i + 1 + link]);
          if (frame) assert(curRot.angleTo(prevRot[k * 2 + link]) < frameFlipLimit, 'wrist/elbow flip under mood');
          prevRot[k * 2 + link].copy(curRot);
        }
      }
    }
    if (mood === breakdown) assert.equal(maxJump, 0);
    else assert(maxJump > 0.04);
  }
});
