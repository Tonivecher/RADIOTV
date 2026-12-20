import assert from 'node:assert/strict';
import test from 'node:test';
import { Euler, Group, PerspectiveCamera, Scene, Vector3, Vector4 } from 'three';
import { dolphinGeometry } from './dolphinModel.js';
import { breaches, crossing, jumpPose, trailLifetime } from './dolphinMotion.js';
import { illumination } from './illumination.js';
import { createRiver } from './river.js';
import { sequence } from './travelling.js';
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
let maxImpacts = 0;
for (let frame = 0; frame < 76 * 60; frame++) {
  const time = frame / 60;
  u.time.value = time;
  liner.copy(wake(time));
  river.reflect(renderer, camera, 1600, 900, time);
  maxImpacts = Math.max(maxImpacts, uniforms.impactCount.value);
  if (time === t) assert.equal(pod.children.filter((c) => c.isMesh && c.visible).length, 2);
  if (time === 6.4) assert(!pod.children.some((c) => c.isMesh && c.visible));
}
assert.equal(maxImpacts, 4);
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
