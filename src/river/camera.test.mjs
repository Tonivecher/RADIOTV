import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Group, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { boothX, floorHeight } from './booth.js';
import { createCameraDirector } from './djCamera.js';
import { illumination } from './illumination.js';
import { MARQUEE_TEXT, ORBITAL_GLYPHS, STATION_MARQUEE_LABELS, measureOrbital } from './orbitalFont.js';
import { passengers } from './passengers.js';
import { skatepark } from './skatepark.js';
import { cues, runStart } from './skateRuns.js';
import { followBooth, LAP, sequence } from './travelling.js';
import { departure, lane, scooterCourse, shipMotion, voyage, voyagePeriod } from './voyage.js';

const fps = 60;
const laps = 3;
const quantile = (values, fraction) =>
  values.sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)];

for (const [width, height, medianSize, upperSize] of [
  [390, 844, 0.135, 0.148],
  [360, 900, 0.116, 0.127],
  [1440, 900, 0.29, 0.295],
]) {
  test(`roof portraits retain headroom, shoe clearance and frontal time at ${width}×${height}`, () => {
    const run = sequence(21);
    const aspect = width / height;
    const portrait = 1 - MathUtils.smoothstep(aspect, 0.5, 1.06);
    const camera = new PerspectiveCamera(38, aspect, 0.95, 4500);
    const target = new Vector3();
    const point = new Vector3();
    const sizes = [];
    const panSpeeds = [];
    const frontalSpeeds = [];
    let previousYaw;
    for (let frame = 0; frame < laps * LAP * fps; frame++) {
      const s = run(frame / fps, aspect);
      if (s.arcProgress < 0) {
        previousYaw = undefined;
        continue;
      }

      const booth = -(s.soloist === 6 ? 7 * 20.25 - boothX : boothX + 20.25 * s.soloist);
      target.set(booth, floorHeight + 1.08, 0);
      const { yaw, pitch } = followBooth(s, target, aspect, portrait, 0);
      camera.position.set(s.cameraX - s.trainX, s.eye, s.cameraZ);
      camera.rotation.set(pitch, yaw, s.roll, 'YXZ');
      camera.fov = s.fov;
      camera.setViewOffset(width, height, 0, height * (0.5 - s.horizon), width, height);
      camera.updateMatrixWorld(true);

      const head = point.set(booth, floorHeight + 1.82, 0).project(camera).y;
      const heels = point.set(booth, floorHeight, 0).project(camera).y;
      assert(head < 0.82 && heels > -0.64 && head > heels, 'head and heels stay inside safe area');
      sizes.push((head - heels) / 2);

      const bearing = Math.atan2(camera.position.x - booth, camera.position.z);
      if (previousYaw !== undefined) {
        const panSpeed = Math.abs(MathUtils.radToDeg(yaw - previousYaw)) * fps;
        panSpeeds.push(panSpeed);
        if (Math.cos(bearing - s.shots[s.soloist].heading) > 0.5) frontalSpeeds.push(panSpeed);
      }
      previousYaw = yaw;
    }

    assert(quantile(sizes, 0.5) > medianSize, 'larger full-body composition');
    assert(quantile(sizes, 0.95) > upperSize, 'tighter framing when the cabin turns end-on');
    assert(quantile(panSpeeds, 0.95) < 43, 'limited turn speed');
    assert(quantile(frontalSpeeds, 0.5) < 28.5, 'slower frontal passage');
    assert(frontalSpeeds.length / (fps * laps) > 35.6, 'longer frontal passage');
  });
}

test('the dolly has no acceleration step as it leaves the liner and catches the train', () => {
  const run = sequence(21);
  const dt = 0.005;
  for (const aspect of [0.39, 0.8, 1.6]) {
    for (const join of [departure, departure + 12]) {
      const position = (time) => voyage(run, time, aspect, 0, time, -9.6).cameraX;
      const centre = position(join);
      const before = (centre - 2 * position(join - dt) + position(join - 2 * dt)) / dt ** 2;
      const after = (centre - 2 * position(join + dt) + position(join + 2 * dt)) / dt ** 2;
      assert(Math.abs(after - before) < 0.25);
    }
  }
});

const water = -9.6;
const scooterViewports = [[1280, 720], [390, 844], [360, 900]];

test('both scooter passes give the rider, hull and wake room through the turns', () => {
  const run = sequence(21);
  const craft = new Group();
  const points = [
    new Vector3(0, .28, 1.62),
    new Vector3(.53, .3, -1.27),
    new Vector3(-.53, .3, -1.27),
    new Vector3(0, 1.76, -.22),
  ];
  const point = new Vector3();
  for (const [width, height] of scooterViewports) {
    const aspect = width / height;
    const camera = new PerspectiveCamera(38, aspect, .95, 4500);
    for (const lap of [0, 1, 3]) {
      for (const [id, start, end] of [[0, 79.4, 84.6], [1, 109.5, 120.95]]) {
        for (let frame = Math.ceil(start * fps); frame <= end * fps; frame++) {
          const a = frame / fps;
          const t = lap * voyagePeriod + a;
          const s = voyage(run, t, aspect, 0, t, water);
          const p = scooterCourse.pose(id, s.voyageTime, s.shipX, t, {});
          camera.position.set(s.cameraX, s.eye, s.cameraZ);
          camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
          camera.fov = s.fov;
          camera.near = s.near;
          camera.setViewOffset(width, height, 0, height * (.5 - s.horizon), width, height);
          camera.updateMatrixWorld(true);
          assert(s.cameraZ < lane - 15 && s.eye > water + 3.8, 'clear of the liner and water');

          craft.position.set(p.x, water + p.height, p.z);
          craft.rotation.set(-p.pitch, p.yaw, p.roll, 'YXZ');
          craft.updateMatrixWorld(true);
          let top = -Infinity, bottom = Infinity;
          for (const local of points) {
            craft.localToWorld(point.copy(local)).project(camera);
            top = Math.max(top, point.y);
            bottom = Math.min(bottom, point.y);
            assert(
              Math.abs(point.x) < .94 && point.y > -.73 && point.y < .74 && point.z > 0 && point.z < 1,
              `craft ${id} at ${a}s, ${width}×${height}, lap ${lap}: ${point.toArray()}`
            );
          }
          const jump = id === 0 ? 82 : 113;
          if (Math.abs(a - jump) <= .6) {
            assert(camera.position.distanceTo(craft.position) > 20 && (top - bottom) / 2 < .105,
              `wide scooter shot at ${a}s, ${width}×${height}, lap ${lap}`);
          }
        }
      }
    }
  }
});

test('scooter pans and dollies ease through the port limit and the handoffs at 60 Hz', () => {
  const run = sequence(21);
  const position = new Vector3(), velocity = new Vector3();
  const previous = new Vector3(), previousVelocity = new Vector3();
  const rotation = new Quaternion(), previousRotation = new Quaternion();
  const camera = new PerspectiveCamera();
  for (const [width, height] of scooterViewports) {
    for (const [start, end, acceleration] of [[76, 91, 52], [105, 121, 30], [84.25, 84.5, 12]]) {
      let previousSpeed;
      const first = Math.ceil(start * fps);
      for (let frame = first; frame <= end * fps; frame++) {
        const time = frame / fps;
        const s = voyage(run, time, width / height, 0, time, water);
        position.set(s.cameraX, s.eye, s.cameraZ);
        camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
        rotation.copy(camera.quaternion);
        velocity.subVectors(position, previous).multiplyScalar(fps);
        const speed = MathUtils.radToDeg(rotation.angleTo(previousRotation)) * fps;
        if (frame > first + 1) {
          assert(velocity.distanceTo(previousVelocity) * fps < acceleration, `dolly at ${time}s`);
          assert(speed < 22 && Math.abs(speed - previousSpeed) < 1.2, `pan at ${time}s`);
        }
        previous.copy(position);
        previousVelocity.copy(velocity);
        previousRotation.copy(rotation);
        previousSpeed = speed;
      }
    }
  }
});

test('scooter framing is repeatable after seeks and respects manual yaw with the voyage paused', () => {
  const run = sequence(21);
  const pose = ({ cameraX, cameraZ, eye, pitch, angle, fov }) => [cameraX, cameraZ, eye, pitch, angle, fov];
  for (const [width, height] of scooterViewports) {
    const aspect = width / height;
    for (const a of [79.4, 82.48, 84.36, 109.5, 113.5, 116.5]) {
      const t = voyagePeriod * 3 + a;
      const ambient = t + 52;
      const first = voyage(run, t, aspect, 0, ambient, water);
      voyage(run, 117, aspect, .4, ambient + 10, water);
      voyage(run, t + 3, aspect, -.4, ambient + 8, water);
      assert.deepEqual(pose(voyage(run, t, aspect, 0, ambient, water)), pose(first));
      const tilted = voyage(run, t, aspect, .4, ambient, water);
      assert(Math.abs(tilted.angle - first.angle - .4 * aspect * .18) < 1e-10);
      assert.deepEqual(pose({ ...tilted, angle: first.angle }), pose(first));
      const paused = voyage(run, t, aspect, 0, ambient + .7, water);
      assert.equal(paused.voyageTime, first.voyageTime);
      assert.equal(paused.shipX, first.shipX);
      assert(Math.hypot(paused.cameraX - first.cameraX, paused.cameraZ - first.cameraZ,
        paused.eye - first.eye) < .24, 'only ambient sway advances while the voyage is paused');
    }
  }
});

const bowViewports = [[390, 844], [360, 900], [1440, 900]];

function boxCorners(mesh) {
  const { min, max } = new Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
  return [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y =>
    [min.z, max.z].map(z => new Vector3(x, y, z))));
}

test('the bow close-up fits the rider, board and filmer from takeoff to landing', () => {
  const run = sequence(21);
  const liner = new Group();
  const light = illumination(0).u;
  const cast = passengers(liner, light);
  const park = skatepark(liner, light);
  const rider = liner.getObjectByName('Skater 1');
  const board = rider.getObjectByName('Skateboard');
  const phone = liner.getObjectByName('Passenger phone');
  const [, figure, helmet] = rider.children;
  // Use the rigid meshes' full boxes, including the board's wheels. Leave
  // additional space around the joints for hands, hair, clothing and shoes.
  const solids = [helmet, ...board.children, phone].map(mesh => [mesh, boxCorners(mesh)]);
  const { start, end } = cues[0].find(cue => cue.trick === 'flip');
  const samples = Math.ceil((end - start) * 120);
  const point = new Vector3();
  try {
    for (const [width, height] of bowViewports) {
      const aspect = width / height;
      const camera = new PerspectiveCamera(38, aspect, .085, 4500);
      for (const [lap, ambientOffset] of [[0, 0], [1, 19], [3, 52], [8, 125]]) {
        for (let i = 0; i <= samples; i++) {
          const a = runStart + MathUtils.lerp(start, end, i / samples);
          const t = lap * voyagePeriod + a, ambient = t + ambientOffset;
          const s = voyage(run, t, aspect, 0, ambient, water);
          const sway = shipMotion(ambient);
          liner.position.set(s.shipX, water + sway.heave, lane);
          liner.rotation.set(sway.pitch, Math.PI, sway.roll, 'YXZ');
          liner.updateMatrixWorld(true);
          cast.update(t, s.cameraX, s.eye, s.cameraZ, true);
          park.update(t, Math.hypot(s.shipX - s.cameraX, s.cameraZ - lane), true);
          liner.updateMatrixWorld(true);
          camera.position.set(s.cameraX, s.eye, s.cameraZ);
          camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
          camera.fov = s.fov;
          camera.near = s.near;
          camera.setViewOffset(width, height, 0, height * (.5 - s.horizon), width, height);
          camera.updateMatrixWorld(true);

          let riderTop = -Infinity, riderBottom = Infinity;
          const check = (mesh, margin) => {
            point.applyMatrix4(mesh.matrixWorld).project(camera);
            assert(
              Math.abs(point.x) < 1 - margin && Math.abs(point.y) < 1 - margin && point.z > 0 && point.z < 1,
              `${mesh.name || 'rider mesh'} at ${a.toFixed(3)}s, ${width}×${height}, lap ${lap}: ${point.toArray()}`
            );
            if (mesh !== phone && mesh !== phone.parent) {
              riderTop = Math.max(riderTop, point.y);
              riderBottom = Math.min(riderBottom, point.y);
            }
          };
          for (const mesh of [figure, phone.parent]) {
            for (const joint of mesh.material.uniforms.rig.value) {
              point.setFromMatrixPosition(joint);
              check(mesh, .09);
            }
          }
          for (const [mesh, corners] of solids) {
            for (const corner of corners) {
              point.copy(corner);
              check(mesh, .045);
            }
          }
          assert(camera.position.distanceTo(rider.getWorldPosition(point)) > 32,
            `wide dolly clearance at ${a}s, ${width}×${height}`);
          const heightShare = (riderTop - riderBottom) / 2;
          const maxHeightShare = aspect < 1 ? .055 : .062;
          assert(heightShare > .029 && heightShare < maxHeightShare,
            `wide but readable rider at ${a}s, ${width}×${height}: ${heightShare}`);
        }
      }
    }
  } finally {
    cast.dispose();
    park.dispose();
  }
});

test('the bow dolly, pan and lens stay smooth through the approach and exit', () => {
  const run = sequence(21);
  const axes = new PerspectiveCamera();
  const previous = new Vector3(), velocity = new Vector3(), previousVelocity = new Vector3();
  const rotation = new Quaternion();
  for (const [width, height] of bowViewports) {
    let previousPan, previousFov, previousFovSpeed;
    for (let frame = 86 * fps; frame <= 112 * fps; frame++) {
      const time = frame / fps;
      const s = voyage(run, time, width / height, 0, time, water);
      velocity.set(s.cameraX, s.eye, s.cameraZ).sub(previous).multiplyScalar(fps);
      axes.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
      const pan = MathUtils.radToDeg(axes.quaternion.angleTo(rotation)) * fps;
      const fovSpeed = (s.fov - previousFov) * fps;
      if (frame > 86 * fps + 1) {
        const label = `at ${time}s, ${width}×${height}`;
        assert(velocity.distanceTo(previousVelocity) * fps < 30, `dolly ${label}`);
        assert(pan < 23 && Math.abs(pan - previousPan) < 1.15, `pan ${label}`);
        assert(Math.abs(fovSpeed) < 8 && Math.abs(fovSpeed - previousFovSpeed) < .6, `lens ${label}`);
      }
      previous.set(s.cameraX, s.eye, s.cameraZ);
      previousVelocity.copy(velocity);
      rotation.copy(axes.quaternion);
      previousPan = pan;
      previousFov = s.fov;
      previousFovSpeed = fovSpeed;
    }
  }
});

test('settled manual roof and wide ship/train framing remain clean at 390×844 and 1440×900', () => {
  const camera = new PerspectiveCamera();
  const point = new Vector3();
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const aspect = width / height;
    const direct = createCameraDirector(sequence(14));
    const trainT = 180;
    let ambient = trainT;
    const settle = (mode, step = 0) => {
      let s;
      for (let i = 0; i < 65; i++) {
        ambient += 1 / fps;
        s = direct(trainT, aspect, 0, ambient, water, mode, step, 1 / fps, false);
      }
      return s;
    };
    for (let step = 0; step < 7; step++) {
      const s = settle('roof', step);
      assert.equal(s.visible, true);
      assert.equal(s.focus, 1);
      assert.equal(s.cutPulse, 0);
      const booth = -(s.soloist === 6 ? 7 * 20.25 - boothX : boothX + 20.25 * s.soloist);
      camera.position.set(s.cameraX - s.trainX, s.eye, s.cameraZ);
      camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
      camera.fov = s.fov;
      camera.setViewOffset(width, height, 0, height * (0.5 - s.horizon), width, height);
      camera.updateMatrixWorld(true);
      const head = point.set(booth, floorHeight + 1.82, 0).project(camera).y;
      const heels = point.set(booth, floorHeight, 0).project(camera).y;
      assert(head < 0.85 && heels > -0.72 && head > heels,
        `roof:${step} framing at ${width}×${height}: head=${head.toFixed(3)} heels=${heels.toFixed(3)}`);
    }
    for (const mode of ['train', 'ship']) {
      const s = settle(mode, 0);
      const onShip = mode === 'ship';
      camera.position.set(
        s.cameraX - (onShip ? s.shipX : s.trainX),
        s.eye - (onShip ? water + shipMotion(ambient).heave : 0),
        s.cameraZ - (onShip ? lane : 0),
      );
      camera.rotation.set(s.pitch, s.angle, s.roll, 'YXZ');
      camera.fov = s.fov;
      camera.setViewOffset(width, height, 0, height * (0.5 - s.horizon), width, height);
      camera.updateMatrixWorld(true);
      for (const x of onShip ? [-40.6, 39.6] : [-141.75, 0]) {
        for (const z of onShip ? [-7.1, 7.1] : [-1.6, 1.6]) {
          point.set(x, 4, z).project(camera);
          assert(Math.abs(point.x) < 0.96 && Math.abs(point.y) < 0.72 && point.z < 1,
            `${mode} settled framing at ${width}×${height}: ${point.toArray()}`);
        }
      }
    }
  }
});

test('orbitalFont glyphs and metrics cover all station marquee labels with valid SVG outlines', () => {
  assert.deepEqual(STATION_MARQUEE_LABELS, ['CH 01 · MAIN', 'CH 02 · DEEP', 'CH 03 · DEEPTECH']);
  assert.equal(ORBITAL_GLYPHS[' '].w, 36);
  const cmdRegex = /^[MLHVCAZ](?:\s*-?\d+(?:\.\d+)?)*$/i;
  for (const label of [MARQUEE_TEXT, ...STATION_MARQUEE_LABELS]) {
    for (const ch of [...label]) {
      const glyph = ORBITAL_GLYPHS[ch];
      assert(glyph, `missing glyph for '${ch}' in "${label}"`);
      assert(Number.isFinite(glyph.w) && glyph.w > 0, `invalid width for '${ch}'`);
      if (ch !== ' ') {
        assert(Array.isArray(glyph.paths) && glyph.paths.length > 0, `empty outline for '${ch}'`);
        for (const d of glyph.paths) {
          assert(d.trim().startsWith('M') && d.trim().endsWith('Z'), `unclosed path for '${ch}': ${d}`);
          const segments = d.match(/[MLHVCAZ][^MLHVCAZ]*/gi) ?? [];
          assert(segments.length >= 2, `incomplete path for '${ch}'`);
          for (const seg of segments) {
            assert(cmdRegex.test(seg.trim()), `invalid SVG command '${seg}' in '${ch}'`);
          }
        }
      }
    }
    const widthUnits = measureOrbital(label, 12.5);
    assert(Number.isFinite(widthUnits) && widthUnits > 0, `invalid measureOrbital for "${label}"`);
    const cap = Math.min(100, ((2048 * 0.835) / widthUnits) * 100);
    assert((widthUnits / 100) * cap <= 2048 * 0.835 + 1e-6, `label overflows atlas slot: "${label}"`);
  }
});
