import { buildLiner, floor as deckHeight } from './linerModel.js';
import { departure, lane, shipMotion, voyage, voyagePeriod } from './voyage.js';
import { readDeck, guestList, deckParty } from './deck.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { partyMotion } from './partyMotion.js';
import { smokingGesture } from './gesture.js';
import { readCompany, danceTrack, dancer } from './company.js';
import { Group, Mesh, Vector3 } from 'three';
import { harbourTraffic } from './traffic.js';
import { pulseGrid, beatClock } from './beat.js';
import { boothX, clearance, floorHeight, roofStudios } from './booth.js';
import { wheelSparks } from './sparks.js';
import { sequence, LAP, GAP, STRIDE, trackingTime, followBooth } from './travelling.js';
import { illumination, DAY_SECONDS } from './illumination.js';
assert.equal(GAP, 7);
// Last coach is mirrored. Measure against its physical floor, independently of the camera path.
const carDistance = (i) => (i === 6 ? 7 * 20.25 - boothX : boothX + i * 20.25);
for (const ratio of [0.39, 0.462, 0.84, 1, 1.33, 1.6, 1.78, 2.38]) {
  const cycle = sequence();
  let t = 0;
  const first = cycle(t, ratio);
  for (let i = 0; i < 9; i++) {
    const exit = t + (LAP - GAP) - (i ? 0 : first.age);
    const end = cycle(exit - 0.0001, ratio);
    assert.equal(end.index, i % 3);
    assert(end.visible);
    const left = cycle(exit + 0.0001, ratio);
    assert(!left.visible);
    const pause = cycle(exit + 2, ratio);
    assert.deepEqual(pause, cycle(exit + 2, ratio));
    assert(!cycle(exit + 6.9999, ratio).visible);
    t = exit + 7;
    const next = cycle(t + 0.0001, ratio);
    assert(next.visible);
    assert.equal(next.index, (i + 1) % 3);
    assert(Math.abs(next.age - 0.0001) < 1e-6);
    assert(next.cameraX - next.trainX > 230);
    const side = cycle(t + trackingTime(7.86), ratio);
    assert(Math.hypot(side.cameraX - side.trainX, side.cameraZ) < 48);
  }
  console.log(
    ratio,
    'gap',
    GAP,
    '9 passes + pauses checked; first tail clears at',
    (LAP - GAP - first.age).toFixed(3)
  );
}

// Follow the projection through multiple cycles and both rendering-origin seams.
for (const aspect of [0.39, 0.462, 0.84, 1, 1.33, 1.6, 1.78, 2.38]) {
  const cycle = sequence();
  let prior = cycle(0, aspect),
    lastSpeed,
    slow = Infinity,
    fast = 0,
    peakYaw = 0,
    passages = 0;
  const fps = 60;
  let crossings = 0,
    low = 0,
    previousYaw;
  const opening = prior;
  const lap = cycle(LAP, aspect);
  assert(Math.abs(lap.angle - opening.angle + 6 * Math.PI) < 0.006);
  assert(Math.abs(lap.cameraX - opening.cameraX - STRIDE) < 0.14);
  assert.equal(opening.trainX, cycle(0, 1 / aspect).trainX, 'resize must not teleport train');
  for (let i = 1; i <= Math.ceil(10 * LAP * fps); i++) {
    const now = cycle(i / fps, aspect);
    const v = (now.cameraX - prior.cameraX) * fps;
    const fullTurn = now.arcProgress >= 0 && now.shots[now.soloist].sweep === 2;
    slow = Math.min(v, slow);
    fast = Math.max(v, fast);
    // A wider orbit covers more metres in the same take. Limit its angular
    // speed independently of the viewing distance. Keep transfer limits fixed.
    const relative =
      now.arcProgress < 0
        ? 3.6
        : Math.hypot(now.cameraX - now.trainX + carDistance(now.soloist), now.cameraZ) *
          (fullTurn ? 0.87 : 0.61);
    assert(
      v > 2.5 && v < (now.reveal || prior.reveal ? 88 : now.speed + relative),
      'tracking speed must remain positive and close to line speed on the forward arcs'
    );
    if (lastSpeed !== undefined)
      assert(
        Math.abs(v - lastSpeed) * fps < (now.reveal || prior.reveal ? 22 : 13),
        'sudden change of camera velocity'
      );
    lastSpeed = v;
    peakYaw = Math.max(peakYaw, Math.abs(now.angle - prior.angle) * fps);
    const yaw = (now.angle - prior.angle) * fps;
    if (!fullTurn) assert(Math.abs(yaw) < 0.61, 'keep half turns and transfers slow');
    if (previousYaw !== undefined) assert(Math.abs(yaw - previousYaw) * fps < 0.88, 'abrupt pan');
    previousYaw = yaw;
    assert(Math.abs(now.roll) < 0.008);
    assert(Math.abs(now.pitch - prior.pitch) * fps < 0.145);
    assert(now.eye > -7, 'water clearance');
    if (Math.abs(now.cameraZ) < 4) {
      if (now.arcProgress >= 0) {
        const endWindow = now.cameraX - now.trainX + carDistance(now.soloist);
        const glass = Math.hypot(
          Math.max(0, Math.abs(endWindow) - 4.58 / 2),
          Math.max(0, Math.abs(now.cameraZ) - 2.73 / 2)
        );
        assert(glass > 4.5 && now.focus === 1, 'camera too close to the glass');
        assert(now.eye > floorHeight && now.eye < floorHeight + clearance, 'roof clearance');
      } else {
        const pier = Math.abs(now.cameraX - 32 * Math.round(now.cameraX / 32));
        assert(now.eye < -3.4 && pier > 8, 'underpass clearance');
      }
    }
    if (prior.cameraZ > 0 !== now.cameraZ > 0) {
      if (now.visible) {
        crossings++;
        assert(now.arcProgress >= 0);
        // Both cab shots must pass between the two collectors.
        if (now.soloist === 0 || now.soloist === 6) {
          const x = now.trainX - now.cameraX;
          assert(x > boothX && x < carDistance(6), 'camera crossed a pantograph');
        }
        assert(now.trainX > now.cameraX && now.trainX - 141.75 < now.cameraX);
      } else {
        low++;
        assert(now.eye < -5 && prior.cameraZ < 0);
      }
    }
    assert(Math.abs(now.horizon - prior.horizon) * fps < 0.011);
    if (prior.visible && now.visible)
      assert(Math.abs((now.trainX - prior.trainX) * fps - now.speed) < 1e-6);
    if (!prior.visible && now.visible) passages++;
    if (now.visible && now.age <= trackingTime(8.5)) {
      const k = 2 * Math.tan((now.fov * Math.PI) / 360) * aspect;
      const u = 0.5 - Math.tan(Math.atan2(now.cameraX - now.trainX, now.cameraZ) - now.angle) / k;
      assert(u > 0.09 && u < 0.82, 'approaching cab should stay in the shot');
    }
    prior = now;
  }
  assert(peakYaw < 0.87 && passages === 10 && crossings === 90 && low === 10);
  console.log(
    '10 laps',
    aspect,
    'tracking range',
    slow.toFixed(2),
    fast.toFixed(2),
    'peak pan',
    ((peakYaw * 180) / Math.PI).toFixed(2),
    'deg/s'
  );
}
const hold = sequence();
const start = hold(0, 1.6, 0, 0),
  later = hold(0, 1.6, 0, 3.8);
assert(start.visible && later.visible);
assert.equal(later.trainX, start.trainX);
assert.equal(later.age, start.age);
assert.notEqual(later.eye, start.eye);
assert.notEqual(later.roll, start.roll);
assert.deepEqual(hold(0, 1.6, 0, 3.8), later);

// Only two or three short, spatially attached sprays per pass, on both rails.
const group = new Group();
const spray = wheelSparks(group, 20.25);
const [sparks] = group.children;
for (let number = 0; number < 12; number++) {
  let bursts = 0,
    active = 0;
  const sides = new Set();
  for (let frame = 0; frame < LAP * 60; frame++) {
    const age = frame / 60;
    const state = hold(number * LAP + age - start.age, 1.6);
    const wasVisible = sparks.visible;
    spray.update(state, 1);
    if (!sparks.visible) continue;
    if (!wasVisible) bursts++;
    active++;
    const { axle, side } = sparks.material.uniforms;
    sides.add(side.value);
    const wheel = axle.value % 20.25;
    assert([2.11, 4.39, 15.86, 18.14].some((v) => Math.abs(v - wheel) < 1e-6));
    assert(state.visible && state.cameraZ * side.value > 0);
    spray.update(state, 0);
    assert(!sparks.visible);
    spray.update(state, 1);
  }
  assert(bursts === 2 || bursts === 3);
  assert(sides.size === 2 && active / 60 < 1.8);
}
spray.dispose();
assert.equal(group.children.length, 0);
console.log('Wheel sparks: placement, cadence, stop and disposal verified');

// Compare the complete lighting rig across a wrap and across a pause.
// Time continues for the city and the river when only the sky is paused.
const { u, advance } = illumination(0);
const frame = (time, solar, channel = 0) => {
  advance(0.1, time, channel, 0, solar);
  return ['solar', 'moon', 'sun', 'warm', 'zenith', 'haze']
    .flatMap((k) => u[k].value.toArray())
    .concat(u.night.value, u.lamps.value);
};
assert.equal(DAY_SECONDS, 120);
assert.deepEqual(frame(0, 0), frame(DAY_SECONDS, DAY_SECONDS));
const midnight = DAY_SECONDS / 4;
const dark = frame(midnight, midnight);
assert.equal(u.night.value, 1);
assert.deepEqual(frame(175, midnight), dark);
assert.equal(u.time.value, 175);
frame(175, midnight, 1);
assert.deepEqual(u.solar.value.toArray(), dark.slice(0, 3));
frame(175, DAY_SECONDS * 0.75);
assert.equal(u.night.value, 0);
assert.equal(u.lamps.value, 0);
let previous = frame(0, 0);
for (let i = 1; i <= 4800; i++) {
  const t = (i * DAY_SECONDS) / 4800;
  const current = frame(t, t);
  assert(current.every((n, j) => Number.isFinite(n) && Math.abs(previous[j] - n) < 0.035));
  previous = current;
}
console.log('Daylight: 4800 continuous steps, independent pause, channel change and wrap verified');

// Test onsets at the same 25 Hz sampling rate as the spectrum endpoint.
function kickPattern(bpm) {
  const samples = new Uint8Array(4500);
  for (let i = 0; i < 1500; i++) {
    const beat = ((i + 0.5) * bpm) / (25 * 60);
    samples[3 * i] = Math.round(215 * Math.exp(-10 * (beat % 1)));
    samples[3 * i + 1] = Math.round(122 * Math.exp(-8 * ((beat + 0.5) % 1)));
  }
  return samples;
}
assert.equal(pulseGrid(new Uint8Array(4500), 29), null);
const dance = beatClock(),
  audio = { paused: false, readyState: 4, currentTime: 0 };
let previousBeat = 0;
for (const bpm of [96, 125, 128, 144, 107]) {
  const samples = kickPattern(bpm);
  const grid = pulseGrid(samples, 9);
  assert(grid && Math.abs(grid.hz * 60 - bpm) < 0.6);
  const env = { rhythmData: () => samples };
  for (let i = 0; i < 900; i++) {
    audio.currentTime = 12 + i / 60;
    const beat = dance(1 / 60, env, audio);
    assert(beat > previousBeat && beat - previousBeat < 0.052, 'tempo change jumped a frame');
    if (i > 640) {
      const phase = beat - (audio.currentTime * bpm) / 60;
      assert(Math.abs(phase - Math.round(phase)) < 0.055, 'missed the kick');
    }
    previousBeat = beat;
  }
}
console.log('Beat tracking: onsets, changes of station, silence and phase checked');

const cars = Array.from({ length: 7 }, () => new Group());
cars[6].scale.x = -1;
const booths = roofStudios(cars, { arrival: { value: 1 } });
const floor = new Vector3(),
  next = new Vector3();
for (let pass = 0; pass < 7; pass++) {
  const state = { number: pass, arrival: 1, index: pass % 3 };
  booths.update(state, 46, {});
  const cast = new Set();
  for (const coach of cars) {
    const box = coach.children[0];
    assert.equal(box.position.x, -boothX);
    assert.equal(box.position.y, floorHeight);
    assert(floorHeight + clearance + 0.11 < 7.59, 'catenary clearance');
    const actor = box.children.find((obj) => obj.material.uniforms.rig);
    cast.add(actor);
  }
  assert.equal(cast.size, 7);
  if (pass !== 0) continue;
  // Sample the deformed vertices, including wrist jewellery and loose hair.
  for (let sample = 0; sample < 64; sample++) {
    booths.update(state, sample * 0.527, { bass: 1, mid: 1 });
    for (const actor of cast) {
      const rig = actor.material.uniforms.rig.value;
      const { position, joint } = actor.geometry.attributes;
      let low = Infinity;
      for (let i = 0; i < position.count; i++) {
        floor.fromBufferAttribute(position, i);
        const bone = joint.getX(i);
        if (bone > 0 && bone < 1) {
          next.copy(floor).applyMatrix4(rig[1]);
          floor.applyMatrix4(rig[0]).lerp(next, bone);
        } else floor.applyMatrix4(rig[bone]);
        assert(floor.y > -0.005 && floor.y < clearance - 0.03, 'limb crossed the floor or roof');
        assert(floor.x * floor.x + floor.z * floor.z < 1.34 ** 2, 'limb crossed the glass');
        low = Math.min(low, floor.y);
      }
      assert(low < 0.014, 'no foot planted');
    }
  }
}
booths.dispose();
assert(cars.every((c) => c.children.length === 0));
console.log('Seven dancers: glass, footing, equipment, actor changes and disposal checked');

// Exercise the shipped asset separately from the procedural fallback above.
const packed = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
const bytes = packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength);
assert.throws(() => readCompany(bytes.slice(0, 100)), /Truncated/);
const company = readCompany(bytes);
const { position, surface, joints, weights } = company.mesh.attributes;
assert.equal(company.mesh.index, company.distant.index);
assert(company.distant.drawRange.count < company.mesh.index.count * 0.8);
assert(company.distant.drawRange.count % 3 === 0);
const { uv } = company.mesh.attributes;
const locks = new Set();
let nails = 0;
for (let i = 0; i < position.count; i++) {
  const u = (uv.getX(i) & 65535) / 65535;
  if (surface.getX(i) === 0 && u > 0.3) nails++;
  if (surface.getX(i) === 5 || surface.getX(i) === 7) locks.add(Math.floor(u * 256));
}
assert(locks.size >= 200 && nails > 70, 'missing hair groups or nail mask');
const soles = [];
for (let i = 0; i < position.count; i++) {
  const w = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
  assert(Math.abs(w - 1) < 1e-6, 'invalid skin weights');
  if (surface.getX(i) === 4) soles.push(i);
}
assert(soles.length > 0 && company.tracks.length === 7);
const poses = new Set(),
  looks = new Set();
const probe = new Vector3(),
  part = new Vector3();
for (let id = 0; id < 7; id++) {
  const actor = dancer(id, company, {});
  assert.equal(actor.mesh.geometry, company.mesh);
  looks.add(actor.mesh.material.uniforms.portrait.value);
  actor.update(0, 0.8, 0.2, 0);
  poses.add(actor.rig[5].elements.join(','));
  {
    // Include fractional sample times and the closure of every individual take.
    const beats = company.tracks[id].size / company.rate;
    for (let i = 0; i <= beats * 3; i++) {
      const beat = i / 3 + 0.046;
      actor.update(beat, 0.82, 0.4, 0);
      const points = i % 12 === 0 ? null : soles;
      let min = Infinity;
      for (let j = 0; j < (points?.length ?? position.count); j++) {
        const key = points ? points[j] : j;
        probe.set(0, 0, 0);
        const start = key * 22;
        for (let l = 0; l < 4; l++) {
          const w = weights.array[start + 18 + l];
          if (w === 0) break;
          part.fromBufferAttribute(position, key).multiplyScalar(0.0001);
          probe.addScaledVector(
            part.applyMatrix4(actor.rig[joints.array[start + 14 + l]]),
            w / 255
          );
        }
        probe.multiply(actor.mesh.scale);
        assert(
          probe.y < clearance - 0.04 && probe.x ** 2 + probe.z ** 2 < 1.32 ** 2,
          'cast outside cabin'
        );
        min = Math.min(min, probe.y);
      }
      assert(min > -0.006 && min < 0.014, 'heel contact ' + id + ' ' + beat + ' ' + min);
    }
    const lastPose = actor.rig.map((m) => m.clone());
    actor.update(0.046, 0.82, 0.4, 0);
    for (let j = 0; j < actor.rig.length; j++) {
      assert(
        actor.rig[j].elements.every((v, k) => Math.abs(v - lastPose[j].elements[k]) < 1e-5),
        'dance loop seam'
      );
    }
  }
  actor.dispose();
}
assert.equal(looks.size, 7);
assert.equal(poses.size, 7);

// A change of frame rate must not change the length of the swing. A seek
// must leave neither a stale offset nor a trail of smoke at the old pose.
function sampleSwing(fps) {
  const time = { value: 0 };
  const actor = dancer(6, company, { time });
  const { hairEnd, hairMid } = actor.mesh.material.uniforms;
  const samples = [];
  let mid = 0,
    end = 0;
  for (let i = 0; i <= fps * 10; i++) {
    time.value = i / fps;
    actor.update(time.value * 2.08, 0.76, 0.62, 0.18, 1, 6);
    if (i % (fps / 6) === 0) {
      const tip = hairEnd.value[3];
      samples.push(tip.clone());
      assert(tip.length() < 0.124);
      mid += hairMid.value[3].length();
      end += tip.length();
    }
  }
  assert(end > mid * 1.25 && mid > 0.01);
  const { birth, drift } = actor.mesh.getObjectByName('Drifting smoke').geometry.attributes;
  const jets = () =>
    Array.from({ length: birth.count }, (_, i) => i).filter(
      (i) => birth.getW(i) > time.value - 2 && probe.fromBufferAttribute(drift, i).length() > 0.36
    );
  const plume = jets();
  assert(plume.length > 30 && plume.length < 42, 'exhalation density');
  for (const i of plume) {
    assert(birth.getW(i) > 8.78 && birth.getW(i) <= 9.86, 'exhaled before release');
    assert(drift.getZ(i) > 0.8 && drift.getY(i) > 0, 'wrong exhalation direction');
  }
  time.value = 0;
  actor.update(0, 0.76, 0.62, 0.18, 1, 6);
  assert(hairEnd.value.every((v) => v.length() === 0) && jets().length === 0);
  actor.dispose();
  return samples;
}
const lowRate = sampleSwing(24),
  highRate = sampleSwing(60);
assert(
  lowRate.every((v, i) => v.distanceTo(highRate[i]) < 0.009),
  'frame-dependent hair lag'
);

// The arm transitions run on wall time while the body follows the music.
// Only the dancer in burgundy has the prop. Everyone has independent facial motion.
const blinks = new Set();
const profiles = new Set();
for (let id = 0; id < 7; id++) {
  const time = { value: 0 };
  const actor = dancer(id, company, { time });
  const roll = actor.mesh.getObjectByName('Rolled paper');
  const smoke = actor.mesh.getObjectByName('Drifting smoke');
  const { eyes, mouth, breath } = actor.mesh.material.uniforms;
  const { pupils, lipFit, profile } = actor.mesh.material.uniforms;
  profiles.add(profile.value.toArray().join(','));
  const [left, ly, right, ry] = pupils.value.toArray();
  const [cx, cy, width, rise] = lipFit.value.toArray();
  assert(left < cx && cx < right && right - left > 124 && Math.abs(ly - ry) < 14);
  assert(cy - ly > 130 && width >= 56 && rise >= 8);
  assert(
    Math.floor(cx / 443.5) === Math.floor(left / 443.5) &&
      Math.floor(cy / 443.5) === Math.floor(ry / 443.5)
  );
  let firstBlink = -1,
    lowSmile = Infinity,
    highSmile = -Infinity;
  for (let frame = 0; frame < 60 * 10; frame++) {
    time.value = frame / 60;
    actor.update(time.value * 2.08, 0.67, 0.2, 0, 1, 6);
    assert(eyes.value.x >= 0 && eyes.value.x <= 1 && Number.isFinite(mouth.value.length()));
    lowSmile = Math.min(lowSmile, mouth.value.x);
    highSmile = Math.max(highSmile, mouth.value.x);
    if (eyes.value.x > 0.9 && firstBlink < 0) firstBlink = frame;
    if (id !== 6) assert.equal(breath.value.length(), 0);
  }
  assert(firstBlink >= 0 && highSmile - lowSmile > 0.4);
  blinks.add(firstBlink);
  // A turn across the lens changes gaze, never the pose or the blink clock.
  actor.update(7, 0.45, 0.2, 0, 1, 5);
  const head = actor.rig[5].elements;
  const centre = actor.mesh.rotation.y + Math.atan2(head[8], head[10]);
  actor.update(7, 0.45, 0.2, 0, 1, 5, centre - 0.28);
  const glance = eyes.value.clone();
  actor.update(7, 0.45, 0.2, 0, 1, 5, centre + 0.28);
  assert(eyes.value.y > glance.y && eyes.value.x === glance.x);
  assert.equal(centre, actor.mesh.rotation.y + Math.atan2(head[8], head[10]));
  if (id !== 6) {
    assert(!roll && !smoke && actor.mesh.children.length === 0);
    actor.dispose();
    continue;
  }
  const side = -1;
  const prev = new Vector3();
  const wrist = side > 0 ? 13 : 26,
    pinky = side > 0 ? 36 : 41;
  const pivot = new Vector3().fromArray(company.bind, 3 * pinky).multiplyScalar(0.0001);
  let first = -1;
  for (let frame = 0; frame < 60 * 31; frame++) {
    time.value = frame / 60;
    actor.update(time.value * 2.08, 0.69, 0.34, 0, 1, 6);
    assert(roll.visible && smoke.visible);
    if (frame) assert(prev.distanceTo(roll.position) < 0.06, 'wrist jump');
    prev.copy(roll.position);
    if (roll.material.uniforms.heat.value < 0.9) continue;
    if (first < 0) first = frame;
    assert(!actor.rig[pinky].equals(actor.rig[wrist]), 'locked fingers');
    probe.copy(pivot).applyMatrix4(actor.rig[pinky]);
    part.copy(pivot).applyMatrix4(actor.rig[wrist + 5]);
    assert(probe.distanceTo(part) < 1e-6, 'detached finger joint');
    const m = actor.mesh.material.uniforms.motion.value;
    const bend = 0.013 * m.z + (0.45 + 0.55 * m.y) * 0.008 * Math.cos(m.x - 0.33);
    probe.set(0, -0.039, 0).applyQuaternion(roll.quaternion).add(roll.position);
    part.set(side * 0.009, 1.544, 0.062).applyMatrix4(actor.rig[5]);
    part.y -= bend;
    assert(part.distanceTo(probe) < 0.005, 'missed lip contact');
  }
  assert(first > 0);
  actor.update(1, 0, 0, 0, 0, 40);
  assert(!roll.visible && !smoke.visible);
  actor.dispose();
  assert.equal(actor.mesh.children.length, 0);
}
// Exercise the return to captured motion at a higher tempo.
{
  const time = { value: 0 };
  const actor = dancer(6, company, { time });
  const roll = actor.mesh.getObjectByName('Rolled paper');
  for (let i = 8 * 60; i <= 11 * 60; i++) {
    time.value = i / 60;
    actor.update(time.value * 2.43, 0.69, 0.34, 0, 1, 6);
    if (i > 8 * 60) assert(probe.distanceTo(roll.position) < 0.06, 'release snapped to capture');
    probe.copy(roll.position);
  }
  actor.dispose();
}
assert.equal(blinks.size, 7);
assert.equal(profiles.size, 7);
console.log(
  'Gestures: independent faces, one prop, wrist continuity, contact, visibility and disposal'
);

let released = 0;
const ensemble = roofStudios(
  cars,
  { arrival: { value: 1 } },
  {
    castAssets: {
      ...company,
      dispose() {
        released++;
        company.mesh.dispose();
        company.distant.dispose();
      },
    },
  }
);
for (let i = 0; i < 7; i++) {
  ensemble.update({ number: i, arrival: 1 }, 2.75, { bass: 0.8, mid: 0.4 });
  const actors = cars.map((car) =>
    car.children[0].children.find((el) => el.geometry === company.mesh)
  );
  assert(actors.every(Boolean) && new Set(actors).size === 7);
}
ensemble.dispose();
assert.equal(released, 1);
assert(cars.every((c) => !c.children.length));
console.log(
  'Roof portraits: seven looks, seven independent motion loops, shoe contact and shared mesh verified'
);

// Project the entire train on each wide shot, including its height and width.
// Test different starting itineraries as well as a few consecutive arrivals.
const featured = new Set();
const combinations = new Set();
for (let take = 0; take < 12; take++) {
  const run = sequence(take);
  const start = run(0, 1.6);
  const wide = start.shots.filter((shot) => shot.reveal);
  const circles = start.shots.flatMap((shot, i) => (shot.sweep === 2 ? [i] : []));
  combinations.add(circles.join(','));
  for (const i of circles) featured.add((take + i) % 7);
  assert.deepEqual(wide.map((shot) => shot.reveal).sort(), ['high', 'low']);
  assert.deepEqual(run(LAP, 1.6).shots, sequence(take + 1)(0, 1.6).shots);
  for (const aspect of [0.39, 0.462, 0.84, 1, 1.2, 1.6, 1.78, 2.38]) {
    const banks = [];
    for (const shot of wide) {
      const midpoint = shot.end + shot.transfer / 2 - start.age;
      const view = run(midpoint, aspect);
      banks.push(Math.sign(view.cameraZ));
      assert(view.reveal === 1 && (shot.reveal === 'high' ? view.eye > 36 : view.eye < 78));
      assert.deepEqual(run(midpoint, aspect), view);
      for (let j = -15; j <= 15; j++) {
        const s = run(midpoint + j / 10, aspect);
        assert(s.reveal > 0.98 && s.visible && !s.focus);
        for (const end of [0, 7 * 20.25])
          for (const y of [0, 7.6])
            for (const side of [-1.6, 1.6]) {
              const dx = s.cameraX - s.trainX + end,
                dz = s.cameraZ - side;
              const forward = dx * Math.sin(s.angle) + dz * Math.cos(s.angle);
              const depth = forward * Math.cos(s.pitch) + (y - s.eye) * Math.sin(s.pitch);
              const span = 2 * Math.tan((s.fov * Math.PI) / 360) * depth;
              const x = 0.5 + (dz * Math.sin(s.angle) - dx * Math.cos(s.angle)) / (span * aspect);
              const screenY =
                s.horizon - ((y - s.eye) * Math.cos(s.pitch) - forward * Math.sin(s.pitch)) / span;
              assert(
                depth > 0 && x > 0.06 && x < 0.94 && screenY > 0.22 && screenY < 0.8,
                'both ends in the panorama'
              );
            }
      }
    }
    assert.equal(banks[0], -banks[1], 'opposite shores');
  }
}
assert.equal(featured.size, 7);
assert.equal(combinations.size, 6);
console.log(
  'Panoramas: both shores, both ends of all seven coaches, 12 itineraries at eight aspect ratios'
);

// Measure the actual camera sweep rather than trusting its itinerary.
const leads = new Map();
for (const aspect of [0.39, 0.462, 1.6, 2.38]) {
  const run = sequence();
  for (let lap = 0; lap < 7; lap++) {
    let active = false,
      oldZoom = run(lap * LAP, aspect).fov;
    const picks = [];
    const holds = [];
    const sweeps = [];
    const behind = Array(7).fill(0);
    const facing = Array(7).fill(0);
    let priorYaw, firstPan;
    const target = new Vector3();
    for (let frame = 0; frame < 60 * LAP; frame++) {
      const s = run(lap * LAP + frame / 60, aspect);
      target.set(-carDistance(s.soloist), floorHeight + 1.08, 0);
      const { yaw, pitch } = followBooth(s, target, aspect, aspect < 1 ? 1 : 0, 0);
      const shot = s.shots[s.soloist];
      const fullTurn = s.arcProgress >= 0 && shot.sweep === 2;
      if (priorYaw !== undefined)
        assert(
          Math.abs(yaw - priorYaw) * 60 < (fullTurn ? 0.9 : 0.63),
          'sudden correction on hand-off'
        );
      priorYaw = yaw;
      assert(s.fov > 6 && s.fov < (aspect < 1 ? 81 : s.reveal ? 75 : 49));
      assert(Math.abs(s.fov - oldZoom) < (s.reveal ? 0.18 : 0.15), 'abrupt lens change');
      oldZoom = s.fov;
      if (s.arcProgress >= 0 && !active) {
        firstPan = yaw;
        picks.push(s.soloist);
        holds.push(0);
        const actor = (s.number + s.soloist) % 7;
        if (aspect === 1.6) leads.set(actor, (leads.get(actor) || 0) + 1);
      }
      active = s.arcProgress >= 0;
      if (!active) continue;
      // Measure where the camera actually is in the booth frame.
      const bearing = Math.atan2(s.cameraX - s.trainX + carDistance(s.soloist), s.cameraZ);
      const front = Math.cos(bearing - shot.heading);
      if (front < Math.cos((125 * Math.PI) / 180)) behind[s.soloist] += 1 / 60;
      if (front > 0.5) facing[s.soloist] += 1 / 60;
      holds[holds.length - 1] += 1 / 60;
      sweeps[holds.length - 1] = firstPan - yaw;
      const depth = Math.hypot(s.cameraX - s.trainX + carDistance(s.soloist), s.cameraZ);
      const span = 2 * depth * Math.tan((s.fov * Math.PI) / 360);
      const yAtHeight = (height) =>
        s.horizon -
        (Math.tan(Math.atan2(floorHeight + height - s.eye, depth) - pitch) * depth) / span;
      assert(yAtHeight(1.82) > 0.09 && yAtHeight(0) < 0.82, 'head and heels in frame');
      assert(
        depth > 7.1 && span > 6 && span < (aspect < 1 ? 16.4 : 6.8) && s.visible && s.arrival === 1
      );
      // A portrait should show the near corners of the glass, including at a diagonal.
      for (const x of [-2.29, 2.29])
        for (const z of [-1.365, 1.365]) {
          const lateral = x * Math.cos(yaw) - z * Math.sin(yaw);
          const near = depth - x * Math.sin(yaw) - z * Math.cos(yaw);
          const centre = Math.tan(bearing - yaw);
          assert(
            Math.abs(lateral / near - centre) < (0.5 * span * aspect) / depth,
            'booth corner cropped'
          );
        }
      assert(yAtHeight(clearance) > 0.21 && yAtHeight(0) < 0.76, 'space around the whole booth');
    }
    assert.deepEqual(picks, [0, 1, 2, 3, 4, 5, 6]);
    const arcs = sweeps.map((a) => Math.round(Math.abs(a) / Math.PI));
    assert(
      behind.every((seconds, i) => (arcs[i] === 1 ? seconds === 0 : seconds < 2.8)),
      'clear the rear sector promptly'
    );
    assert(
      facing.every((seconds, i) => seconds > holds[i] * 0.48),
      'favour the front and three-quarter views'
    );
    assert.deepEqual([...arcs].sort(), [1, 1, 1, 1, 1, 2, 2]);
    assert(arcs[0] === 1 && arcs[6] === 1 && sweeps[0] > 0 && sweeps[6] < 0);
    assert(
      sweeps.every((a, i) => Math.abs(Math.abs(a) - arcs[i] * Math.PI) < 0.1),
      'complete half or full turns'
    );
    assert(
      holds.every((duration, i) => duration >= 6 * arcs[i] && duration < 8 * arcs[i]),
      'full-length tracking time'
    );
  }
}
assert.equal(leads.size, 7);
assert([...leads.values()].every((count) => count === 7));
console.log('Tracking shots: two full and five half-orbits per lap at four aspect ratios');

const port = new Group();
const traffic = harbourTraffic(port, u);
const aircraft = port.getObjectByName('River helicopter');
const ships = ['Night ferry', 'Launch'].map((name) => port.getObjectByName(name));
const run = sequence();
let flightCount = 0,
  airborne = false;
for (let tick = 0; tick < 6 * LAP * 10; tick++) {
  const t = tick / 10,
    s = run(t, 1.6);
  u.time.value = t;
  u.origin.value = 3200 * Math.floor((s.cameraX + 1600) / 3200);
  traffic.update(s);
  if (!airborne && aircraft.visible) flightCount++;
  airborne = aircraft.visible;
  if (airborne) assert(aircraft.position.y > 20);
  for (const [i, boat] of ships.entries()) {
    const wake = traffic.wakes[i];
    assert.equal(wake.x, boat.position.x);
    assert.equal(wake.y, boat.position.z);
    assert(Math.abs(boat.position.z) > 34 && Math.abs(boat.position.z) < 150);
    assert(Math.abs(boat.position.y - u.waterY.value) < 0.09);
  }
}
assert.equal(flightCount, 3);
traffic.dispose();
assert(!port.children.length);
console.log('Traffic: flight intervals, waterline, wake positions, origin shifts and disposal');

const places = guestList();
assert(departure >= 70);
// Cross the scene boundary in both directions. The shot must stay clear
// of the banks and deck fittings, including on the next floating origin.
for (const aspect of [0.39, 0.8, 1.6, 2.38]) {
  const cameraRun = sequence(0);
  for (const lap of [0, 1, 3]) {
    let previous;
    const left = new Set(),
      right = new Set();
    for (let frame = lap === 0 ? 0 : -361; frame <= (departure + 13) * 30; frame++) {
      const a = frame / 30,
        t = lap * voyagePeriod + a;
      const s = voyage(cameraRun, t, aspect, 0, t, -9.6);
      assert(s.cameraZ < 164 && s.eye > -8, 'vessel or bank collision');
      assert(Number.isFinite(s.angle + s.fov + s.shipX + s.pitch));
      if (a >= 0 && a <= departure) {
        if (a <= 24)
          assert(s.eye > -3.01 && s.cameraX - s.shipX > 28.85, 'lens clearance over stern');
        assert.equal(s.focus, 0);
        assert.equal(s.reveal, 1);
      }
      if (a >= 29 && a <= 59) {
        // Undo the same ship transform used by the renderer before measuring
        // clearances to the dancers, seats, subwoofers and mixing desk.
        const { pitch, roll, heave } = shipMotion(t);
        const point = new Vector3(s.cameraX - s.shipX, s.eye + 9.6 - heave, s.cameraZ - lane)
          .applyAxisAngle(new Vector3(0, 1, 0), -Math.PI)
          .applyAxisAngle(new Vector3(1, 0, 0), -pitch)
          .applyAxisAngle(new Vector3(0, 0, 1), -roll);
        assert(point.y > deckHeight + 1.43 && point.y < deckHeight + 2.8 && s.near < 0.12);
        assert(point.x < -17.51, 'stage and bar clearance');
        for (const p of places) {
          const d = Math.hypot(point.x - p.x, point.z - p.z);
          if (point.y < deckHeight + 2.45) assert(d > 1.08, 'lens entered a guest');
          if (a < 40 && p.role === 'dance' && d < 1.6) (p.z > point.z ? left : right).add(p.index);
        }
        if (a === 46) assert(Math.hypot(point.x + 16.18, point.z - 5.88) < 2.55, 'pass the bar');
        if (a === 55)
          assert(
            Math.hypot(point.x + 15.93, point.z) < 2.3 && Math.abs(Math.cos(s.angle)) < 0.1,
            'face the DJ'
          );
        if (previous) {
          const dx = s.cameraX - s.shipX - (previous.cameraX - previous.shipX);
          assert(Math.hypot(dx, s.cameraZ - previous.cameraZ) < 0.045, 'fast step across deck');
        }
      }
      if (previous) {
        assert(
          Math.abs(s.pitch - previous.pitch) < 0.005 && Math.abs(s.fov - previous.fov) < 0.14,
          'abrupt tilt or zoom'
        );
        assert(Math.abs(s.angle - previous.angle) < 0.012, 'cut in ship pan');
        assert(
          Math.hypot(
            s.cameraX - previous.cameraX,
            s.cameraZ - previous.cameraZ,
            s.eye - previous.eye
          ) < 2.13,
          'cut in ship dolly'
        );
      }
      previous = s;
    }
    assert(left.size >= 4 && right.size >= 4, 'pass through the crowd on both sides');
    for (const offset of [13, 34, 70, 102, 144]) {
      const at = departure + offset;
      const t = lap * voyagePeriod + at;
      const actual = voyage(cameraRun, t, aspect, 0, t, -9.6);
      const original = cameraRun(lap * LAP + offset - trackingTime(7.24), aspect, 0, t);
      assert(Math.abs(actual.cameraX - original.cameraX) < 1e-6);
      assert.equal(actual.soloist, original.soloist);
      assert.equal(actual.near, undefined);
    }
  }
}
const deckBytes = gunzipSync(readFileSync(new URL('./cast/deck.bin', import.meta.url)));
const buffer = deckBytes.buffer.slice(
  deckBytes.byteOffset,
  deckBytes.byteOffset + deckBytes.byteLength
);
assert.throws(() => readDeck(buffer.slice(0, 40)), /Bad guest/);
const guests = readDeck(buffer);
assert.equal(places.length, 66);
assert.equal(places.filter((p) => p.style >= 4).length, 33);
assert.equal(places.filter((p) => p.seat).length, 8);
assert.equal(places.filter((p) => p.role === 'lounge').length, 16);
assert.equal(new Set(places.map((p) => p.style)).size, 7);
assert.equal(new Set(places.map((p) => p.take)).size, 7);
for (const [i, p] of places.entries()) {
  for (const other of places.slice(i + 1)) {
    assert(Math.hypot(p.x - other.x, p.y - other.y, p.z - other.z) > 1.02, 'guest spacing');
  }
}
assert.equal(places.filter((p) => p.smoking).length, 1);
assert.equal(places.filter((p) => p.partner).length, 16);
assert.equal(places.filter((p) => p.role === 'dance').length, 43);
const movement = partyMotion(company.bind);
const positionAt = (rig, i) =>
  new Vector3()
    .fromArray(company.bind, 3 * i)
    .multiplyScalar(0.0001)
    .applyMatrix4(rig[i]);
for (const spot of places.filter((p) => p.role === 'lounge')) {
  const { rig } = danceTrack(company, spot.take);
  const model = new Mesh(guests[spot.style], { uniforms: {} });
  model.position.set(spot.x, spot.y + 0.008, spot.z);
  model.scale.setScalar(spot.scale * (spot.style >= 4 ? 1.054 : 1));
  if (spot.style >= 4) model.scale.x *= 1.061;
  const smoke = spot.smoking ? smokingGesture(model, company.bind, rig, 16, 5.25) : null;
  const straw = new Vector3(),
    lip = new Vector3();
  let sips = 0,
    toasts = 0;
  let previous;
  for (let n = 0; n <= 32 * 30; n++) {
    const t = n / 30,
      clock = (t + spot.offset + 16) % 16;
    const cup = movement.lounge(rig, model, spot, t, t * 2);
    smoke?.update(t, 7, 0, 0);
    const age = clock - (spot.second ? 2.04 : 0);
    if (age >= 7.3 && age < 8.9) {
      lip.set(0, 1.544, 0.066).applyMatrix4(rig[5]);
      straw.set(0, 0.207, -0.063).add(cup);
      assert(straw.distanceTo(lip) < 0.002, 'missed drink');
      sips++;
    }
    if (!spot.seat && clock >= 5.41 && clock < 5.76) {
      assert(
        straw.copy(cup).applyMatrix4(model.matrix).distanceTo(spot.toast) < 0.002,
        'missed toast'
      );
      toasts++;
    }
    const wrist = positionAt(rig, spot.hand === 1 ? 13 : 26);
    assert(
      Math.abs(wrist.distanceTo(cup) - Math.hypot(0.049, 0.008, 0.078)) < 1e-5,
      'detached glass'
    );
    const free = positionAt(rig, spot.hand === 1 ? 26 : 13);
    if (previous) assert(previous.distanceTo(free) < 0.088, 'gesture jump');
    previous = free;
  }
  assert(sips && (spot.seat || toasts));
  smoke?.dispose();
  assert.equal(model.children.length, 0);
}
for (const spot of places.slice(0, 7)) {
  const { rig, sample } = danceTrack(company, spot.take);
  const model = new Group();
  let highest = 0,
    previous,
    hop = 0;
  for (let n = 0; n < 60 * 9; n++) {
    const beat = n / 30;
    sample(beat + spot.phase);
    const foot = positionAt(rig, 8);
    movement.dance(rig, model, spot, beat, 0.78, 0.26);
    const hand = positionAt(rig, spot.index % 2 ? 13 : 26);
    highest = Math.max(highest, hand.y);
    hop = Math.max(hop, model.position.y - spot.y);
    if (previous) assert(hand.distanceTo(previous) < 0.134, 'arm snapped between gestures');
    previous = hand;
    assert(foot.distanceTo(positionAt(rig, 8)) < 0.00001, 'sliding foot');
    assert(Number.isFinite(positionAt(rig, 7).length()), 'non-finite knee');
  }
  assert(hop > 0.04 && highest > 1.615, 'missing celebration');
}
for (const g of guests) {
  const { position, weights, joints } = g.attributes;
  assert(g.index.array.every((v) => v < position.count));
  for (let i = 0; i < position.count; i++) {
    let total = 0;
    for (let j = 0; j < 4; j++) {
      total += weights.getComponent(i, j);
      assert(joints.getComponent(i, j) < 42);
    }
    assert(Math.abs(1 - total) < 1e-5);
  }
  g.dispose();
}
for (const model of buildLiner()) {
  assert(model.attributes.normal.array.every(Number.isFinite));
  assert(model.index.array.every((v) => v < model.attributes.position.count));
  model.dispose();
}
const party = deckParty(port, u);
party.update(null, 14, { beat: 2, bass: 0.6 });
const crowdGroup = port.getObjectByName('Stern dance floor');
const guest = port.getObjectByName('Deck guest 1');
assert(guest && crowdGroup.visible && port.getObjectByName('DJ'));
assert.equal(crowdGroup.getObjectByName('Cocktails').visible, false);
assert.equal(crowdGroup.getObjectByName('Stage foil').visible, true);
const old = guest.material.uniforms.rig.value[1].clone();
party.update(null, 14, { beat: 3.47, mid: 0.4 });
assert(!guest.material.uniforms.rig.value[1].equals(old));
party.update(null, 320, { beat: 3.51 });
assert(!crowdGroup.visible);
party.dispose();
assert.equal(port.children.length, 0);
console.log('Liner: orbit, handoff, hull, 66 people, fallback and disposal');
