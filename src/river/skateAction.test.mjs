import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, PerspectiveCamera, Ray, Triangle, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { skateSample, skatePose, skaters } from './skateMotion.js';
import { skatepark } from './skatepark.js';
import { sequence } from './travelling.js';
import { lane, shipMotion, voyage } from './voyage.js';

const makeRig = () => Array.from({ length: 16 }, () => new Matrix4());

test('the left fingers hook under the actual deck edge for consecutive film frames', () => {
  const parent = new Group();
  const park = skatepark(parent, illumination(0).u);
  const lead = parent.getObjectByName('Foredeck skaters').children[0];
  const board = lead.getObjectByName('Skateboard');
  const actor = lead.children.find(({ material }) => material?.uniforms?.digitRig);
  const { rig, digitRig } = actor.material.uniforms;
  const { position, digitSkin } = actor.geometry.attributes;
  const deck = board.children[0].geometry.attributes.position;
  const triangles = [];
  for (let i = 0; i < deck.count; i += 3) {
    const points = [i, i + 1, i + 2].map((j) => new Vector3().fromBufferAttribute(deck, j));
    if (points.every(({ x }) => x > -0.07) ||
        points.every(({ z }) => z < -0.19) || points.every(({ z }) => z > 0.19)) continue;
    triangles.push(new Triangle(...points));
  }

  const ray = new Ray(new Vector3(), new Vector3(-1, 0, 0));
  const p = new Vector3(), rest = new Vector3(), base = new Vector3(), tip = new Vector3();
  const closest = new Vector3(), intersection = new Vector3();
  let hold = 0, longest = 0;
  try {
    for (let f = 0; f <= 144; f++) {
      const t = 94.2 + f / 120;
      park.update(t, 15, true);
      const inverse = board.quaternion.clone().invert();
      let edgeGap = Infinity;
      for (let i = 0; i < position.count; i++) {
        const digit = digitSkin.getX(i);
        if (digit < 1 || digit > 5) continue;
        // The finger vertices use the same two weighted hinges as the wardrobe shader.
        rest.fromBufferAttribute(position, i).y += 0.584;
        base.copy(rest).applyMatrix4(digitRig.value[2 * (digit - 1)]);
        tip.copy(rest).applyMatrix4(digitRig.value[2 * (digit - 1) + 1]);
        p.copy(rest).applyMatrix4(rig.value[6]).lerp(base, digitSkin.getY(i))
          .lerp(tip, digitSkin.getZ(i)).applyQuaternion(inverse);
        if (p.x < -0.23 || p.x > -0.065 || p.y < 0.067 || p.y > 0.14 || Math.abs(p.z) > 0.15) continue;
        ray.origin.copy(p);
        for (const triangle of triangles) {
          const hit = ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, intersection);
          assert(!hit || hit.x >= p.x - 0.00005, `finger ${digit} enters the deck at ${t}: ${p.toArray()} → ${hit?.x}`);
          if (digit < 5 && p.y < 0.092) {
            triangle.closestPointToPoint(p, closest);
            edgeGap = Math.min(edgeGap, p.distanceTo(closest));
          }
        }
      }
      hold = edgeGap < 0.002 ? hold + 1 : 0;
      longest = Math.max(longest, hold);
      if (t > 95.05) assert(edgeGap > 0.045, 'fingers released before landing');
    }
    assert(longest >= 25, 'at least five consecutive frames at 24 fps');
  } finally {
    park.dispose();
  }
});

test('the spin has a continuous aerial knee path and fixed limb lengths at three sample rates', () => {
  const sample = skateSample();
  const rig = makeRig();
  const root = new Vector3(), up = new Vector3(0, 1, 0);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const knees = [8, 14];
  for (const hz of [60, 120, 240]) {
    const last = knees.map(() => new Vector3());
    const velocity = knees.map(() => new Vector3());
    const angle = [0, 0];
    for (let f = 0; f <= 16 * hz; f++) {
      const t = 91 + f / hz, state = sample(t, skaters[0]);
      skatePose(rig, state, skaters[0]);
      root.set(state.x, state.y, state.z);
      for (const shoulder of [4, 10]) {
        a.setFromMatrixPosition(rig[shoulder]);
        b.setFromMatrixPosition(rig[shoulder + 1]);
        c.setFromMatrixPosition(rig[shoulder + 2]);
        assert(Math.abs(a.distanceTo(b) - 0.32) < 1e-6);
        assert(Math.abs(b.distanceTo(c) - 0.264) < 1e-6);
      }
      for (const [i, knee] of knees.entries()) {
        a.setFromMatrixPosition(rig[knee - 1]);
        b.setFromMatrixPosition(rig[knee]);
        c.setFromMatrixPosition(rig[knee + 1]);
        assert(Math.abs(a.distanceTo(b) - 0.448) < 1e-6);
        assert(Math.abs(b.distanceTo(c) - 0.434) < 1e-6);
        const flexion = a.sub(b).angleTo(c.sub(b));
        b.applyAxisAngle(up, state.yaw).add(root);
        c.subVectors(b, last[i]).multiplyScalar(hz);
        if (f > 1 && t > 94.24 && t < 95.38) {
          assert(c.distanceTo(velocity[i]) < 160 / hz, `knee impulse at ${t}, ${hz} Hz`);
          assert(Math.abs(flexion - angle[i]) < 13 / hz, `knee bend at ${t}, ${hz} Hz`);
        }
        last[i].copy(b);
        velocity[i].copy(c);
        angle[i] = flexion;
      }
    }
  }
});

test('the lead and white torso silhouettes stay apart around the landing in the stock camera', () => {
  const sample = skateSample(), run = sequence(21), ship = new Group(), rig = makeRig();
  const up = new Vector3(0, 1, 0);
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844], [360, 900]]) {
    const aspect = width / height, camera = new PerspectiveCamera(38, aspect, 0.085, 4500);
    for (let f = 0; f <= 216; f++) {
      const t = 94.16 + f / 120, shot = voyage(run, t, aspect, 0, t, -9.6);
      const { heave, pitch, roll } = shipMotion(t);
      camera.position.set(shot.cameraX, shot.eye, shot.cameraZ);
      camera.rotation.set(shot.pitch, shot.angle, shot.roll, 'YXZ');
      camera.fov = shot.fov;
      camera.setViewOffset(aspect, 1, 0, 0.5 - shot.horizon, aspect, 1);
      camera.updateMatrixWorld(true);
      ship.position.set(shot.shipX, -9.6 + heave, lane);
      ship.rotation.set(pitch, Math.PI, roll, 'YXZ');
      ship.updateMatrixWorld(true);
      const centres = [skaters[0], skaters[2]].map((kit) => {
        const state = sample(t, kit);
        skatePose(rig, state, kit);
        const root = new Vector3(state.x, state.y, state.z);
        const chest = new Vector3(0, 0.25, 0).applyMatrix4(rig[1]).applyAxisAngle(up, state.yaw).add(root);
        const head = new Vector3(0, 0.19, 0).applyMatrix4(rig[2]).applyAxisAngle(up, state.yaw).add(root);
        const deck = ship.localToWorld(root).project(camera);
        const face = ship.localToWorld(head).project(camera);
        const centre = ship.localToWorld(chest).project(camera);
        return new Vector3(centre.x * aspect, centre.y, face.y - deck.y);
      });
      const [lead, white] = centres;
      assert(Math.hypot(lead.x - white.x, lead.y - white.y) > 0.48 * Math.max(lead.z, white.z),
        `torso separation at ${t}, ${width}×${height}`);
    }
  }
});
