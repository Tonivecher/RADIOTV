import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Group, MathUtils, Matrix4, Quaternion, Triangle, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { passengerWalk } from './passengerNavigation.js';
import { passengerPhone } from './passengerPhone.js';
import { passengerPoser } from './passengerPose.js';
import { boardingPause, foredeckGuest, passengerReactions, photoVisit } from './passengerReactions.js';
import { stair, stairSurface } from './passengerRoutes.js';
import { passengers } from './passengers.js';
import { skateSample, skaters } from './skateMotion.js';
import { parkRadius } from './skateTerrain.js';
import { deckActivities, socialGuests } from './socialDeck.js';
import { lane, scooterCourse, voyagePeriod } from './voyage.js';

const up = new Vector3(0, 1, 0);
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const buildRig = () => Array.from({ length: 16 }, () => new Matrix4());
const closeTo = (actual, expected, tolerance) => assert(Math.abs(actual - expected) < tolerance, `${actual} ≈ ${expected}`);

test('one stair passenger waits off the treads to follow and wave at the real scooter', () => {
  const walk = passengerWalk(voyagePeriod, true, { boardingPause, foredeckId: foredeckGuest.id });
  const reactions = passengerReactions();
  const pose = passengerPoser(), rig = buildRig();
  const rider = walk.agents.at(-1), other = walk.agents.at(-2);
  let turned = false, firstWave, extrema = 0, lastStroke = 0, released = false, before;
  for (let frame = 0; frame <= 8 * 120; frame++) {
    const t = 80 + frame / 120;
    const local = walk.at(t);
    const state = walk.sample(rider, local, {});
    const passing = walk.sample(other, local, {});
    state.yaw += state.turn;
    reactions.wave(rider, t, state);
    assert(Math.hypot(state.x - passing.x, state.z - passing.z) > 7.5);
    assert.equal(walk.agents.filter(person => {
      const probe = walk.sample(person, local, {});
      reactions.wave(person, t, probe);
      return probe.waveLift > 0;
    }).length, Number(state.waveLift > 0));
    const feet = pose(rig, walk, rider, state, local);
    if (t < 83 && Math.abs(state.look) > 0.49 && !state.hand) turned = true;
    if (state.waveLift > 0.04) {
      firstWave ??= t;
      assert(turned);
      assert(state.wait && state.speed < 0.004);
      assert(state.x < stair.firstX - 0.4 && state.z < 4.0);
      assert(feet.every(f => f.planted && Math.abs(f.sole.y) < 1e-6));
      const contacts = feet.map(({ sole }) => sole.clone().multiplyScalar(rider.scale)
        .applyAxisAngle(up, state.yaw).add(state));
      assert(contacts.every(p => Math.abs(p.y - stairSurface(p.x)) < 1e-6));
      if (before) assert(contacts.every((p, i) => p.distanceTo(before[i]) < 0.002));
      before = contacts;
      const boat = scooterCourse.contact(0, t - 0.18, 0, {});
      const heading = Math.atan2(-boat.x - state.x, lane - boat.z - state.z);
      if (state.waveLift > 0.9) assert(Math.abs(wrap(heading - state.yaw - state.look)) < 0.62);
      if (Math.abs(state.wave) > 0.6 && Math.sign(state.wave) !== lastStroke) {
        extrema++;
        lastStroke = Math.sign(state.wave);
      }
    }
    if (t > 87 && state.speed > 0.40 && !state.waveLift) released = true;
  }
  assert(firstWave > 83 && firstWave < 84 && extrema >= 4 && released);
});

test('photo pose tracks the flip, holds articulated contact, and clears both the rim and the spectator', () => {
  const reactions = passengerReactions(), activities = deckActivities(voyagePeriod);
  const skate = skateSample(), pose = passengerPoser(), rig = buildRig();
  const guest = foredeckGuest, spectator = socialGuests.at(-1), previous = {};
  const frameCount = 24 * 120;
  let shots = 0, response = 0, walking = 0;
  for (let frame = 0; frame < frameCount; frame++) {
    const t = 88 + frame / 120;
    const state = reactions.visit(t, {});
    const other = activities.sample(spectator, t, {});
    assert(parkRadius(state.x, state.z) > 1.12);
    assert(Math.hypot(other.x - state.x, other.z - state.z) > 1.18);
    const feet = pose(rig, photoVisit, guest, state, t);
    const yaw = new Quaternion().setFromAxisAngle(up, state.yaw);
    const shipPosition = (v) => v.multiplyScalar(guest.scale).applyQuaternion(yaw).add(state);
    const points = [6, 12, 9, 15].map(i => shipPosition(new Vector3().setFromMatrixPosition(rig[i])));
    const head = new Quaternion().setFromRotationMatrix(rig[2]).premultiply(yaw);
    const chest = new Quaternion().setFromRotationMatrix(rig[1]).premultiply(yaw);
    if (frame) {
      assert(head.angleTo(previous.head) < 0.024);
      assert(chest.angleTo(previous.chest) < 0.024);
      assert(points.every((p, i) => p.distanceTo(previous.points[i]) < 0.045));
    }
    Object.assign(previous, { head, chest, points });
    for (let i = 0; i < 2; i++) {
      const origin = (bone) => new Vector3().setFromMatrixPosition(rig[bone + 6 * i]);
      assert(Math.abs(origin(4).distanceTo(origin(5)) - 0.32) < 1e-6);
      assert(Math.abs(origin(5).distanceTo(origin(6)) - 0.264) < 1e-6);
      assert(Math.abs(origin(8).distanceTo(origin(9)) - 0.434) < 0.002);
      const footMark = shipPosition(feet[i].sole.clone());
      const key = 2 * Math.floor((state.pace - i) / 2) + i;
      const planted = feet[i].planted && state.footBlend >= 0.999;
      if (planted && previous[i]?.key === key) assert(footMark.distanceTo(previous[i].footMark) < 0.001);
      previous[i] = planted ? { key, footMark } : undefined;
      for (const z of [-0.087, 0.046, 0.178]) {
        const point = shipPosition(new Vector3(0, -0.084, z).applyMatrix4(rig[9 + 6 * i]));
        assert(point.y > 4.991 && parkRadius(point.x, point.z) > 1.065);
      }
    }
    if (state.speed > 0.7) walking++;
    if (state.phone > 0.99) {
      const live = skate(t - 0.12, skaters[0]);
      const palm = points[1];
      assert(palm.y > 6.56);
      const optical = new Vector3(-1, 0, 0).transformDirection(rig[12]).applyQuaternion(yaw);
      const target = new Vector3(live.x, live.y + 0.9, live.z).sub(palm).normalize();
      assert(optical.angleTo(target) < 0.54);
      assert(feet.every(f => f.planted && f.sole.y === 0));
      shots++;
    }
    if (state.hand < -0.36) {
      const lead = skate(t, skaters[0]);
      assert(t > 100.18 && lead.flight === 0);
      response++;
    }
  }
  assert(walking > 575 && shots > 115 && response > 48);
});

test('the photographer raises and lowers a rigid phone and tracks the live flip', () => {
  const reactions = passengerReactions(), pose = passengerPoser(), rig = buildRig();
  const phone = passengerPhone(), skate = skateSample();
  const radians = (degrees) => degrees * Math.PI / 180;
  const fingerDirection = (joint) => new Vector3(0, -1, 0).transformDirection(rig[joint]);
  const lensDirection = new Vector3(-1, 0, 0);
  const lens = new Vector3();
  const geometry = phone.mesh.geometry;
  geometry.computeBoundingBox();
  const { position, normal } = geometry.attributes;
  let vertices = 0;
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getX(i) - geometry.boundingBox.min.x) > 1e-6 || normal.getX(i) > -0.999) continue;
    lens.add(new Vector3().fromBufferAttribute(position, i));
    vertices++;
  }
  assert.equal(vertices, 4);
  lens.divideScalar(vertices);

  const state = {}, guest = foredeckGuest;
  const [lengthA, lengthB] = [0, 2].map(i => new Vector3().fromBufferAttribute(position, i));
  closeTo(lengthA.distanceTo(lengthB), 0.162, 1e-6);
  let previous, lifting = 0, lowering = 0, aimSamples = 0, airborne = 0;
  for (let i = 0; i <= 540; i++) {
    const time = 97.5 + i / 120;
    reactions.visit(time, state);
    pose(rig, photoVisit, guest, state, time);
    const lower = fingerDirection(11), palm = fingerDirection(12);
    const flex = lower.angleTo(fingerDirection(10));
    const wrist = new Quaternion().setFromRotationMatrix(rig[12]);
    const forearm = new Quaternion().setFromRotationMatrix(rig[11]);
    assert(palm.angleTo(lower) < radians(30), `wrist alignment at ${time}`);
    phone.update(rig[12]);
    const matrix = phone.mesh.matrix;
    assert(phone.mesh.visible && matrix.equals(rig[12]));
    const inShip = (v) => v.clone().applyMatrix4(matrix).multiplyScalar(guest.scale)
      .applyAxisAngle(up, state.yaw).add(state);
    const a = inShip(lengthA), b = inShip(lengthB);
    const center = a.clone().lerp(b, 0.5);
    closeTo(a.distanceTo(b), 0.17172, 1e-6);
    if (previous) {
      assert(wrist.angleTo(previous.wrist) < radians(2.4), `wrist rotation at ${time}`);
      assert(forearm.angleTo(previous.forearm) < radians(2.4), `forearm rotation at ${time}`);
      assert(Math.abs(flex - previous.flex) < radians(1.5), `elbow flex at ${time}`);
      assert(center.distanceTo(previous.center) < 0.022, `phone travel at ${time}`);
      if (center.y > previous.center.y + 0.002 && time < 99) lifting++;
      if (center.y < previous.center.y - 0.002 && time > 100.40) lowering++;
    }
    previous = { wrist, forearm, flex, center };
    if (state.phoneReady > 0.95) assert(flex > radians(15));
    if (state.phone < 0.99) continue;
    const optical = lensDirection.clone().transformDirection(phone.mesh.matrix).applyAxisAngle(up, state.yaw);
    const origin = inShip(lens);
    const rider = skate(time - 0.12, skaters[0]);
    const target = new Vector3(rider.x, rider.y + 0.90, rider.z).sub(origin);
    assert(optical.angleTo(target) < radians(16), `phone lens at ${time}`);
    aimSamples++;
    const live = skate(time, skaters[0]);
    if (live.trick === 'flip' && live.flight > 0) {
      const actual = new Vector3(live.x, live.y + 0.90, live.z);
      assert(optical.angleTo(actual.clone().sub(origin)) < radians(12), `live target at ${time}`);
      const head = new Vector3(0, 0, 1).transformDirection(rig[2]).applyAxisAngle(up, state.yaw);
      const eye = new Vector3(0, 0.035, 0.12).applyMatrix4(rig[2]).multiplyScalar(guest.scale)
        .applyAxisAngle(up, state.yaw).add(state);
      assert(head.angleTo(actual.sub(eye)) < radians(28), `gaze at ${time}`);
      airborne++;
    }
  }
  assert(lifting > 40 && lowering > 40 && aimSamples > 115 && airborne >= 88);
  phone.dispose();
});

test('live passenger props remain in the grip through pause, seeking and later voyages', () => {
  const mount = () => {
    const liner = new Group();
    liner.position.set(20, -9.5, 84);
    liner.rotation.y = Math.PI;
    const cast = passengers(liner, illumination(0).u);
    const actor = liner.getObjectByName('Walking passenger 5');
    const watcher = liner.getObjectByName('Walking passenger 18');
    const phone = actor.getObjectByName('Passenger phone');
    return { liner, cast, actor, watcher, phone };
  };
  const instance = mount();
  const frame = (entry, t, view = 1) => {
    const { cast, actor, watcher, phone } = entry;
    cast.update(t, 6, 2, 84 + 12 * view, true);
    const { rig, digitRig } = actor.material.uniforms;
    assert(phone.visible && phone.matrix.equals(rig.value[12]));
    const row = (mesh) => [...mesh.position, mesh.rotation.y,
      ...mesh.material.uniforms.rig.value.flatMap(m => m.elements)];
    return [phone.visible, ...phone.matrix.elements, ...row(actor), ...row(watcher),
      ...digitRig.value.slice(10).flatMap(matrix => matrix.elements)];
  };
  const photo = frame(instance, 99.85);
  assert(photo[0]);
  assert.deepEqual(frame(instance, 99.85, -1), photo);
  instance.cast.update(101, 0, 0, 0, false);
  assert(frame(instance, 101.8)[0]);
  assert.deepEqual(frame(instance, 99.85), photo);
  for (const lap of [1, 2, 4, 50]) {
    const later = frame(instance, 99.85 + lap * voyagePeriod);
    assert(later[0] && later.slice(1, 13).every((v, i) => Math.abs(v - photo[i + 1]) < 0.07));
    const state = passengerReactions().visit(99.85 + lap * voyagePeriod, {});
    assert(state.phone > 0.99 && Math.abs(state.x - 40.3) < 1e-8);
  }
  const disposed = [];
  for (const resource of [instance.phone.geometry, instance.phone.material])
    resource.addEventListener('dispose', () => disposed.push(resource));
  instance.cast.dispose();
  instance.cast.update(99.85, 6, 2, 96, true);
  instance.cast.dispose();
  assert.equal(instance.liner.children.length, 0);
  assert.equal(disposed.length, 2);
  const fresh = mount();
  assert.deepEqual(frame(fresh, 99.85), photo);
  fresh.cast.dispose();
});

function photographerSurface(actor) {
  const { position, joint, armSurface, digitSkin } = actor.geometry.attributes;
  const { rig, digitRig } = actor.material.uniforms;
  const vertices = new Map(), groups = Array.from({ length: 7 }, () => []);
  const index = actor.geometry.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const ids = [index[i], index[i + 1], index[i + 2]];
    const finger = ids.map(j => digitSkin.getX(j)).find(digit => digit >= 6);
    const palm = ids.every(j => joint.getX(j) === 10 && armSurface.getX(j));
    const clothing = ids.every(j => {
      const bone = joint.getX(j);
      return !armSurface.getX(j) && !digitSkin.getX(j) && (bone <= 1 || [7, 8, 13, 14].includes(bone));
    });
    if (!finger && !palm && !clothing) continue;
    const points = ids.map(j => {
      if (!vertices.has(j)) vertices.set(j, {
        rest: new Vector3().fromBufferAttribute(position, j), point: new Vector3(),
        bone: joint.getX(j), arm: armSurface.getX(j), digit: digitSkin.getX(j),
        first: digitSkin.getY(j), second: digitSkin.getZ(j),
      });
      return vertices.get(j).point;
    });
    groups[finger ? finger - 6 : palm ? 5 : 6].push(new Triangle(...points));
  }
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), radial = new Vector3();
  const wristOffset = new Vector3(0, 0.584, 0), elbowOffset = new Vector3(0, 0.32, 0);
  return {
    groups,
    deform(toCase) {
      // Reproduce DECK_HANDS from the vertex shader, including the shared
      // palm rings and the two successive mixes at each articulated finger.
      for (const { rest, point, bone, arm, digit, first, second } of vertices.values()) {
        const transform = rig.value[bone];
        if (digit) {
          const i = 2 * (digit - 1);
          a.copy(rest).add(wristOffset);
          point.copy(a).applyMatrix4(transform).lerp(b.copy(a).applyMatrix4(digitRig.value[i]), first)
            .lerp(b.copy(a).applyMatrix4(digitRig.value[i + 1]), second);
        } else if (arm) {
          const lower = rig.value[bone + 1], wrist = rig.value[bone + 2];
          const bend = 1 - MathUtils.smoothstep(rest.y, -0.390, -0.247);
          const flex = 1 - MathUtils.smoothstep(rest.y, -0.629, -0.541);
          c.set(0, rest.y, 0);
          radial.copy(rest).sub(c);
          const radius = radial.length();
          a.copy(radial).transformDirection(transform);
          b.copy(radial).transformDirection(lower);
          radial.copy(a).lerp(b, bend).setLength(radius);
          point.copy(c).applyMatrix4(transform).lerp(c.add(elbowOffset).applyMatrix4(lower), bend).add(radial)
            .lerp(a.copy(rest).add(wristOffset).applyMatrix4(wrist), flex);
        } else if (bone > 0 && bone < 1) {
          point.copy(rest).applyMatrix4(rig.value[0]).lerp(a.copy(rest).applyMatrix4(rig.value[1]), bone);
        } else point.copy(rest).applyMatrix4(transform);
        point.applyMatrix4(toCase);
      }
    },
  };
}

test('the skinned fingers support opposite faces of the phone without penetrating the clothes', () => {
  const liner = new Group(), cast = passengers(liner, illumination(0).u);
  const actor = liner.getObjectByName('Walking passenger 5');
  const phone = actor.getObjectByName('Passenger phone');
  const surface = photographerSurface(actor);
  assert(surface.groups.every(triangles => triangles.length > 50));
  const vertex = i => new Vector3().fromBufferAttribute(phone.geometry.attributes.position, i);
  const x = vertex(0).sub(vertex(5)).normalize(), y = vertex(0).sub(vertex(2)).normalize();
  const caseAxes = new Matrix4().makeBasis(x, y, x.clone().cross(y)).invert();
  const bounds = (start, end) => new Box3().setFromPoints(Array.from({ length: end - start },
    (_, i) => vertex(i + start).applyMatrix4(caseAxes)));
  const shell = bounds(0, 24), whole = bounds(0, phone.geometry.attributes.position.count);
  const front = shell.clone().expandByScalar(-0.001);
  front.min.x = shell.max.x - 0.001;
  front.max.x = shell.max.x + 0.001;
  const back = shell.clone().expandByScalar(-0.001);
  back.max.y -= 0.002;
  back.min.x = shell.min.x - 0.001;
  back.max.x = shell.min.x + 0.001;
  const interior = shell.clone().expandByScalar(-0.0015), air = whole.clone().expandByScalar(0.024);
  const transform = new Matrix4(), inverse = new Matrix4();
  const { rig, digitRig } = actor.material.uniforms;
  const skinIn = (box, group) => surface.groups[group].some(triangle => box.intersectsTriangle(triangle));
  let carried, filming;
  const times = Array.from({ length: 541 }, (_, i) => 97.5 + i / 120);
  for (let i = 0; i <= 21 * 30; i++) times.push(89 + i / 30);
  for (const time of times) {
    cast.update(time, 33, 7, -4, true);
    transform.copy(phone.matrix).invert().premultiply(caseAxes);
    surface.deform(transform);
    for (let i = 0; i < 4; i++) assert(skinIn(back, i), `finger ${i} rear pad at ${time}`);
    assert(skinIn(front, 4), `thumb pad at ${time}`);
    for (let i = 0; i < 6; i++) assert(!skinIn(interior, i), `skin inside the case at ${time}`);
    assert(!skinIn(air, 6), `phone and clothing at ${time}`);
    if (time === 97.5 || Math.abs(time - 99.85) < 1e-8) {
      inverse.copy(rig.value[12]).invert();
      const local = digitRig.value.slice(10).map(matrix => matrix.clone().premultiply(inverse));
      if (time === 97.5) carried = local;
      else filming = local;
    }
  }
  assert(filming.every((matrix, i) => matrix.elements.some((value, j) =>
    Math.abs(value - carried[i].elements[j]) > 0.001)));
  cast.dispose();
});
