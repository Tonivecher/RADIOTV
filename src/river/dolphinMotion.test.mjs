import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Group, PerspectiveCamera, Scene, Vector3, Vector4 } from 'three';
import { dolphinGeometry } from './dolphinModel.js';
import { breaches, crossing, dolphinContactProbes, dolphinWaterline, jumpPose, trailLifetime } from './dolphinMotion.js';
import { illumination } from './illumination.js';
import { createRiver } from './river.js';
import { sequence } from './travelling.js';
import { backgroundSwell } from './scooterMotion.js';
import { lane, voyage, voyagePeriod } from './voyage.js';

const run = sequence(0);
const waterY = -9.6;
const viewports = [[360, 900], [390, 844], [1280, 720], [1440, 900]];
const route = (t, aspect = 16 / 9) => voyage(run, t, aspect, 0, t, waterY);
const wake = (t, origin = 0) => new Vector4(route(t).shipX - origin, lane, -1, 43);
const close = (x, y) => assert(Math.abs(x - y) < 1e-7, `${x} != ${y}`);

for (const cue of breaches) {
  const sample = crossing(cue);
  for (const lap of [0, 1, 8, 41]) {
    const apex = lap * voyagePeriod + cue.at;
    const anchor = route(apex).shipX + cue.x;
    let prev;
    for (let frame = -120; frame < 420; frame++) {
      const age = frame / 120,
        t = apex + age;
      // Force a rebase in mid-air even on laps where the camera does not.
      const origin = frame < 0 ? 0 : 3200;
      const state = sample(t, t + 6, wake(t, origin), origin);
      if (!state) continue;
      close(state.x + origin, anchor + age * cue.vx);
      close(state.z, lane + cue.z + age * cue.vz);
      for (const hit of state.hits) {
        close(hit.x + origin, anchor + hit.dt * cue.vx);
        close(hit.z, lane + cue.z + hit.dt * cue.vz);
        close(jumpPose(cue, hit.dt).y, 0);
      }
      if (!state.pose) continue;
      const { y, pitch, kick } = state.pose;
      assert(Number.isFinite(kick));
      close(y, cue.height - 4.905 * age * age);
      close(Math.tan(pitch) * Math.hypot(cue.vx, cue.vz), -9.81 * age);
      if (prev) assert(pitch < prev.pitch && Math.abs(y - prev.y) < 0.09);
      prev = state.pose;
      if (y > -1.5) {
        // Include nose and flukes in the clearance, even alongside the ferry.
        assert(Math.abs(state.z - lane) > 9.9 + 1.9, 'liner clearance');
        assert(state.z - 57 > 4.35 + 1.9, 'ferry clearance');
      }
    }
    assert(prev?.y < -1.5, 'tail must be submerged before culling');
  }
}

// The first two pairs must clear the channel selector at the apex.
for (const aspect of [16 / 9, 390 / 844]) {
  for (const cue of breaches.slice(0, 4)) {
    const s = route(cue.at, aspect);
    const camera = new PerspectiveCamera(s.fov, aspect, 0.95, 4500);
    camera.position.set(s.cameraX, s.eye, s.cameraZ);
    camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
    camera.setViewOffset(aspect, 1, 0, 0.5 - s.horizon, aspect, 1);
    camera.updateMatrixWorld();
    const p = new Vector3(s.shipX + cue.x, waterY + cue.height, lane + cue.z).project(camera);
    assert(Math.abs(p.x) < 0.85 && p.y > -0.51 && p.y < 0 && p.z < 1, 'jump out of shot');
  }
}

test('all seven jumps keep the above-water silhouette in the panorama through entry and dive', () => {
  const geometry = dolphinGeometry();
  const vertices = geometry.getAttribute('position');
  const camera = new PerspectiveCamera(38, 1, 0.95, 4500);
  const point = new Vector3();
  const orientation = new Euler(0, 0, 0, 'YZX');
  const liner = new Vector4();
  const course = sequence(21);
  for (const [width, height] of viewports) {
    const aspect = width / height;
    for (const [index, cue] of breaches.entries()) {
      for (const lap of [0, 1, 8]) {
        const sample = crossing(cue);
        for (let frame = -60; frame <= 84; frame++) {
          const age = frame / 60;
          const t = lap * voyagePeriod + cue.at + age;
          const s = voyage(course, t, aspect, 0, t, waterY);
          const origin = 3200 * Math.floor((s.cameraX + 1600) / 3200);
          const state = sample(t, t, liner.set(s.shipX - origin, lane, -1, 43), origin);
          if (!state?.pose) continue;

          camera.position.set(s.cameraX - origin, s.eye, s.cameraZ);
          camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
          camera.near = s.near;
          camera.fov = s.fov;
          camera.setViewOffset(width, height, 0, height * (0.5 - s.horizon), width, height);
          camera.updateMatrixWorld(true);

          const { bend, kick, fluke, roll, yaw, pitch, y } = state.pose;
          orientation.set(roll, yaw, pitch);
          const label = `${cue.at}s + ${age.toFixed(3)}s, ${width}×${height}, lap ${lap}`;
          const lowerEdge = index >= 4 ? -0.48 : -0.72;
          for (let i = 0; i < vertices.count; i++) {
            // Apply the vertex shader's axial bend to the nose, tail and fins.
            const x = vertices.getX(i), localY = vertices.getY(i);
            const tail = Math.max(0, -0.13 - x), tip = Math.max(0, -1.29 - x);
            const b = -bend * x * x + kick * tail * tail + fluke * tip * tip;
            const slope = -2 * (bend * x + kick * tail + fluke * tip);
            const normalY = localY / Math.hypot(1, slope);
            point.set(x - slope * normalY, b + normalY, vertices.getZ(i));
            point.multiplyScalar(cue.scale).applyEuler(orientation);
            point.x += state.x;
            point.y += waterY + y;
            point.z += state.z;
            if (point.y < waterY - 0.12) continue;
            const { x: worldX, y: worldY, z: worldZ } = point;
            point.project(camera);
            assert(Math.abs(point.x) < 0.98 && point.y > lowerEdge &&
              point.y < 0.75 && point.z > 0 && point.z < 1, label);
            point.set(worldX, 2 * waterY - worldY, worldZ).project(camera);
            assert(Math.abs(point.x) < 0.98 && point.y > lowerEdge && point.y < 0.75, label);
          }
          for (const hit of state.hits) {
            if (hit.age <= 0 || hit.age > 0.42) continue;
            const radius = 0.34 + 2.14 * hit.age;
            for (let i = 0; i < 12; i++) {
              const angle = i * Math.PI / 6;
              point.set(hit.x + radius * Math.cos(angle), waterY, hit.z + radius * Math.sin(angle)).project(camera);
              assert(Math.abs(point.x) < 0.98 && point.y > lowerEdge && point.y < 0.75, `contact ring at ${label}`);
            }
          }
        }
      }
    }
  }
  geometry.dispose();
});

const hero = breaches[3];
const stopped = crossing(hero);
const t = hero.at,
  liner = wake(t);
const peak = stopped(t, t, liner, 0);
assert.deepEqual(peak, stopped(t, t, liner, 0), 'reduced motion');
const dive = stopped(t, t + 0.5, liner, 0);
assert(dive.pose.pitch < 0 && dive.pose.y < peak.pose.y && dive.x < peak.x);
assert.equal(stopped(t, t + 1.1, liner, 0).pose, null);
assert.equal(stopped(t, t + 1.1 + trailLifetime, liner, 0), null, 'paused train replayed jump');

const { u } = illumination(0);
const scene = new Scene(),
  camera = new PerspectiveCamera(43, 16 / 9, 0.95, 4500);
camera.position.set(-96, 7, 126);
camera.rotation.set(-0.18, 0.74, 0, 'YXZ');
const skipped = new Group(),
  hidden = new Group();
skipped.userData.skipReflection = hidden.userData.skipReflection = true;
hidden.visible = false;
scene.add(skipped, hidden);
const wakes = [new Vector4(), new Vector4(), liner];
const river = createRiver(scene, u, wakes);
const water = scene.getObjectByName('River'),
  pod = scene.getObjectByName('Dolphins');
const uniforms = water.material.uniforms;
const bodies = pod.children.filter(c => c.material.uniforms.flex);
assert.equal(bodies.length, breaches.length);
assert.equal(uniforms.ships.value, wakes);
const saved = {};
const renderer = {
  target: saved,
  autoClear: false,
  getRenderTarget() {
    return this.target;
  },
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  setRenderTarget(target) {
    this.target = target;
  },
  render(world, mirror) {
    assert(!water.visible && !skipped.visible && !hidden.visible);
    assert.equal(this.target.texture, uniforms.planar.value);
    close(mirror.position.y, 2 * u.waterY.value - camera.position.y);
    const depth = (dy) => new Vector3(-123, u.waterY.value + dy, 99).project(mirror).z;
    assert(depth(-0.2) < -1 && depth(0.2) > -1, 'mirror sees underwater geometry');
  },
};
let maxImpacts = 0, shifted = false;
let prior = new Map();
const spray = pod.getObjectByName('Breach spray');
const sheets = pod.getObjectByName('Dolphin water sheets');
for (let frame = 0; frame < 76 * 60; frame++) {
  const time = frame / 60;
  u.time.value = time;
  liner.copy(wake(time));
  river.reflect(renderer, camera, 1600, 900, time);
  maxImpacts = Math.max(maxImpacts, uniforms.impactCount.value);
  const count = uniforms.impactCount.value;
  const impacts = new Map();
  for (let slot = 0; slot < count; slot++) {
    const hit = uniforms.impacts.value[slot];
    const parts = [uniforms.shoulderContacts.value[slot], uniforms.flukeContacts.value[slot]];
    const key = `${hit.x} ${hit.y}`;
    const old = prior.get(key);
    if (old) {
      close(hit.z - old.age, 1 / 60);
      shifted ||= slot !== old.slot;
      parts.forEach((value,i) => {
        if (old.parts[i].z < 0) return;
        close(value.x, old.parts[i].x);
        close(value.y, old.parts[i].y);
        close(value.z - old.parts[i].z, 1 / 60);
        close(value.w, old.parts[i].w);
      });
    }
    impacts.set(key, { age: hit.z, slot, parts: parts.map(part => part.clone()) });
  }
  prior = impacts;
  if (time === 7.5) {
    assert(!spray.visible && !sheets.visible, 'no late aerial spray in the mirror');
    assert(count > 0, 'surface wash outlives the spray');
  }
  if (time === t) assert.equal(bodies.filter(c => c.visible).length, 2);
  if (time === 6.4) assert(!bodies.some(c => c.visible));
}
assert.equal(maxImpacts, 4);
assert(shifted, 'an active effect moved to an earlier slot');
assert(!pod.visible && !uniforms.impactCount.value);
renderer.render = () => {
  throw Error('interrupted pass');
};
assert.throws(() => river.reflect(renderer, camera, 800, 600), /interrupted pass/);
assert(water.visible && skipped.visible && !hidden.visible && !renderer.autoClear);
assert.equal(renderer.target, saved);
const owned = new Set([water.geometry, water.material, uniforms.ripples.value]);
for (const child of pod.children) owned.add(child.geometry).add(child.material);
for (const object of owned) object.addEventListener('dispose', () => owned.delete(object));
river.dispose();
assert.equal(owned.size, 0);
assert.deepEqual(scene.children, [skipped, hidden]);
console.log(
  breaches.length,
  'breaches, 4 laps, rebase, framing, pause, mirror, wakes and disposal checked'
);

test('spray anchors reach the deformed waterline and survive a rebase, pause and seek', () => {
  const mesh = dolphinGeometry();
  const probes = dolphinContactProbes(mesh);
  const camera = new Vector3();
  const point = new Vector3();
  const rotation = new Euler(0, 0, 0, 'YZX');
  const course = sequence(21);
  const smooth = x => Math.max(0, Math.min(1, x)) ** 2 * (3 - 2 * Math.max(0, Math.min(1, x)));
  for (const [lap, distance, offset] of [[0, 12, 0], [1, 81, 5], [8, 118, 43]]) {
    for (const cue of breaches) {
      const sample = crossing(cue);
      const waterline = dolphinWaterline(cue, probes);
      const cueTime = cue.at + lap * voyagePeriod;
      const liner = new Vector4();
      const stateAt = (age, origin, paused = false) => {
        const rail = cueTime + (paused ? 0 : age);
        const shipX = voyage(course, rail, 1, 0, rail + offset, waterY).shipX;
        return sample(rail, cueTime + age + offset, liner.set(shipX - origin, lane, -1, 43), origin);
      };
      const start = stateAt(-.99, 0);
      camera.set(start.worldX + distance, 2, start.anchorZ);
      assert(waterline(start, camera, 0).flat().every(hit => hit.age === Infinity));
      let events;
      for (let frame = -239; frame <= 204; frame++)
        events = waterline(stateAt(frame / 240, 0), camera, 0);
      const frozen = events.map(group => group.map(event => ({ ...event })));
      for (const [entry, group] of frozen.entries()) {
        for (const [part, hit] of group.entries()) {
          const label = `cue ${cue.at}, entry ${entry}, part ${part}, lap ${lap}`;
          assert(Number.isFinite(hit.age), label);
          const contactState = stateAt(hit.age, 0);
          const { roll, yaw, pitch, bend, kick, fluke, y } = contactState.pose;
          rotation.set(roll, yaw, pitch);
          const lowest = entry || part === 2;
          let gap = lowest ? Infinity : -Infinity;
          let contactDistance;
          for (const v of probes[part]) {
            const bendY = -bend * v.x ** 2 + kick * v.tail ** 2 + fluke * v.tip ** 2;
            const slope = -2 * (bend * v.x + kick * v.tail + fluke * v.tip);
            const normalY = v.y / Math.hypot(1, slope);
            point.set(v.x - slope * normalY, bendY + normalY, v.z).multiplyScalar(cue.scale).applyEuler(rotation);
            point.x += contactState.x;
            point.z += contactState.z;
            const swell = backgroundSwell(point.x, point.z, cueTime + hit.age + offset) *
              (1 - smooth((Math.hypot(point.x - camera.x, point.z - camera.z) - 54) / 50));
            const delta = point.y + y - swell;
            if (lowest ? delta < gap : delta > gap) {
              gap = delta;
              contactDistance = Math.hypot(point.x - hit.x, point.z - hit.z, swell - hit.height);
            }
          }
          assert(Math.abs(gap) < .001, label);
          assert(contactDistance < .001, label);
        }
        assert(group[0].age < group[1].age && group[1].age < group[2].age, `contact order at ${cue.at}`);
      }
      camera.x -= 3200;
      const rebased = waterline(stateAt(.94, 3200, true), camera, 3200);
      assert.deepEqual(rebased, frozen);
      const rewind = waterline(stateAt(-.99, 3200), camera, 3200);
      assert(rewind.flat().every(hit => hit.age === Infinity));
      const seek = waterline(stateAt(.94, 3200), camera, 3200);
      for (const [i, hit] of seek.flat().entries()) {
        assert(Math.abs(hit.age - frozen.flat()[i].age) < .00002);
        assert(Math.hypot(hit.x - frozen.flat()[i].x, hit.z - frozen.flat()[i].z) < .001);
      }
    }
  }
  mesh.dispose();
});

test('distant spray air passes cull without restarting the surface contact', () => {
  const { u } = illumination(0);
  const scene = new Scene(), camera = new PerspectiveCamera(38, 1, .95, 4500);
  const t = 5.86;
  const ship = wake(t);
  const water = createRiver(scene, u, [new Vector4(), new Vector4(), ship]);
  const hits = scene.getObjectByName('River').material.uniforms;
  const spray = scene.getObjectByName('Breach spray');
  const sheets = scene.getObjectByName('Dolphin water sheets');
  u.time.value = t;
  camera.position.set(ship.x + 25, -5, lane + 25);
  water.reflect(rendererForCull(), camera, 900, 900, t);
  assert(spray.visible && sheets.visible && hits.impactCount.value > 0);
  const anchors = hits.impacts.value.slice(0, hits.impactCount.value).map(hit => hit.clone());
  camera.position.z += 160;
  water.reflect(rendererForCull(), camera, 900, 900, t);
  assert(!spray.visible && !sheets.visible && hits.impactCount.value > 0);
  assert.deepEqual(hits.impacts.value.slice(0, hits.impactCount.value), anchors);
  water.dispose();

  function rendererForCull() {
    return {
      getRenderTarget: () => null,
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      setRenderTarget() {},
      render() {},
    };
  }
});
