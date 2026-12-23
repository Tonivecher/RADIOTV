import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Euler, Group, Quaternion, Vector3 } from 'three';
import { danceTrack, readCompany } from './company.js';
import { guestList } from './deck.js';
import { dialogue, thoughtAt } from './deckDialogue.js';
import { deckEncounters, meetings } from './encounters.js';
import { partyMotion } from './partyMotion.js';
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
