import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { buildLiner } from './linerModel.js';
import { passengers } from './passengers.js';
import { passengerShadowLight } from './passengerShadows.js';
import { stair, stairSurface } from './passengerRoutes.js';
import { shoeHeel, shoeToe, soleY } from './passengerSole.js';
import { shipMotion } from './voyage.js';

const tolerance = 0.00002;
const close = (a, b) => assert(Math.abs(a - b) < tolerance, `${a} vs ${b}`);

function setup(t, sky, camera = [0, 15, 0]) {
  const boat = new Group();
  boat.position.set(312, -9.6, -17);
  const lights = illumination(0);
  const crowd = passengers(boat, lights.u);
  const batch = boat.getObjectByName('Passenger shadows');
  const texture = batch.material.uniforms.poses.value;
  const receivers = batch.geometry.attributes.receiver;
  const rowLength = texture.image.width;
  function update(time, phase, eye = camera, active = true) {
    const { pitch, roll } = shipMotion(time);
    boat.rotation.set(pitch, Math.PI, roll, 'YXZ');
    lights.advance(1 / 60, time, 0, 0, phase);
    const world = boat.localToWorld(new Vector3(...eye));
    crowd.update(time, world.x, world.y, world.z, active, { bass: .49, mid: .31, beat: 2*time+.021 });
  }
  function point(row, column) {
    return new Vector3().fromArray(texture.image.data, (row * rowLength + column) * 4);
  }
  function stamps(actor) {
    const found = [];
    for (let i = 0; i < batch.count; i++) {
      const row = receivers.getX(i);
      if (point(row, rowLength-1).distanceTo(actor.position) > tolerance) continue;
      const quad = new Matrix4();
      batch.getMatrixAt(i, quad);
      found.push({ row, id: receivers.getY(i), cast: receivers.getZ(i), fade: receivers.getW(i), quad });
    }
    return found;
  }
  update(t, sky);
  return { boat, crowd, batch, texture, update, point, stamps };
}

test('live shoe extrema, head and hands go into the shadow after walk and gesture posing', () => {
  const scene = setup(99.85, 94, [37, 10, -5]);
  try {
    let differentArms = false, lifts = 0, plants = 0, pitched = 0;
    for (const [from, to, name] of [[93.62, 96.12, 'Walking passenger 5'],
      [99.15, 101.05, 'Bow spectator'], [49.3, 51.8, 'Walking passenger 15']]) {
      const actor = scene.boat.getObjectByName(name);
      const positions = [];
      for (let t = from; t <= to; t += 1/30) {
        const eye = name.endsWith('15') ? [9, 22, 6] : [37, 10, -5];
        scene.update(t, 94, eye);
        const [stamp] = scene.stamps(actor);
        assert(stamp);
        const rig = actor.material.uniforms.rig.value;
        for (const [column, joint, y, z] of [[3, 2, .133, -.015],
          [6, 6, -.116, .005], [12, 12, -.116, .005],
          [16, 9, soleY, shoeHeel], [17, 9, soleY, shoeToe],
          [18, 15, soleY, shoeHeel], [19, 15, soleY, shoeToe]]) {
          const expected = new Vector3(0, y, z).applyMatrix4(rig[joint])
            .multiply(actor.scale).applyQuaternion(actor.quaternion);
          assert(scene.point(stamp.row, column).distanceTo(expected) < tolerance);
        }
        positions.push(scene.point(stamp.row, 12));
        for (const start of [16, 18]) {
          const heel = scene.point(stamp.row, start), toe = scene.point(stamp.row, start+1);
          const height = Math.min(heel.y, toe.y);
          lifts += Number(height > .075);
          plants += Number(Math.abs(height) < .008);
          pitched += Number(Math.abs(heel.y-toe.y) > .035);
        }
      }
      differentArms ||= positions.some(point => point.distanceTo(positions[0]) > .12);
    }
    assert(differentArms && lifts > 8 && plants > 40 && pitched > 5);
  } finally {
    scene.crowd.dispose();
  }
});

test('the solar direction follows yaw, roll and pitch, fades and stays out when the moon rises', () => {
  const boat = new Group(), lights = illumination(0);
  const inverse = new Quaternion(), key = new Vector3();
  const time = 50.53;
  const vector = (sky) => {
    lights.advance(1/60, time, 0, 0, sky);
    return passengerShadowLight(boat, lights.u, key, inverse);
  };
  const { pitch, roll } = shipMotion(time);
  boat.rotation.set(pitch, Math.PI, roll, 'YXZ');
  const daylight = vector(94);
  assert(daylight > .39);
  const expected = lights.u.solar.value.clone().applyQuaternion(boat.quaternion.clone().invert());
  assert(key.distanceTo(expected) < 1e-10);
  boat.rotation.set(0, Math.PI, 0, 'YXZ');
  vector(94);
  assert(key.distanceTo(expected) > .004);
  assert(vector(68) > .18 && vector(68) < daylight);
  const dusk = [1.8, 2.2, 2.6, 3, 3.4, 3.8].map(vector);
  assert(dusk[0] > 0 && dusk.at(-1) === 0);
  assert(dusk.slice(1).every((v, i) => v <= dusk[i] && dusk[i] - v < .004));
  assert.equal(vector(32), 0);
  assert(lights.u.sun.value.y > .18);
});

test('daylight changes the actual draw bounds, while night retains only sole contact', () => {
  const scene = setup(50.53, 94, [13.33, 24.38, 10.38]);
  try {
    const actor = scene.boat.getObjectByName('Walking passenger 15');
    const poseAndDraw = (sky) => {
      scene.update(50.53, sky);
      const [stamp] = scene.stamps(actor);
      return { bounds: stamp.quad.elements, cast: stamp.cast,
        hand: scene.point(stamp.row, 12), shoe: scene.point(stamp.row, 16) };
    };
    const noon = poseAndDraw(94), dawn = poseAndDraw(68), night = poseAndDraw(32);
    assert(noon.cast && dawn.cast && !night.cast);
    assert(noon.hand.equals(night.hand) && dawn.shoe.equals(night.shoe));
    assert(Math.abs(noon.bounds[12] - dawn.bounds[12]) > .15);
    assert(noon.bounds[0] > night.bounds[0] + .7);
    assert(scene.batch.material.uniforms.shadowStyle.value.z > .7);
  } finally {
    scene.crowd.dispose();
  }
});

test('sampled rim and gallery contours agree with the timber geometry, including the bowl cutout', () => {
  const scene = setup(91.65, 94);
  const hull = buildLiner();
  try {
    const { data, width } = scene.batch.material.uniforms.contours.value.image;
    const { position } = hull[0].attributes, index = hull[0].index.array;
    function supported(x, z, y) {
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i], b = index[i+1], c = index[i+2];
        if ([a, b, c].some(j => Math.abs(position.getY(j)-y) > .0001)) continue;
        const sign = (p, q) => (position.getX(q)-position.getX(p))*(z-position.getZ(p))
          - (position.getZ(q)-position.getZ(p))*(x-position.getX(p));
        const values = [sign(a,b), sign(b,c), sign(c,a)];
        if (values.every(v => v > 0) || values.every(v => v < 0)) return true;
      }
      return false;
    }
    for (const [row, y] of [5, 8.79, 12.13, 15.37, 18.35, 5].entries()) {
      const begin = row * width * 4;
      const last = data[begin+2];
      assert(last < width - 1);
      const hole = row === 5;
      for (let i = 0; i < last; i += 2) {
        const j = begin + 4*i;
        const x = (data[j]+data[j+4])/2, beam = (data[j+1]+data[j+5])/2;
        if (beam < .25) continue;
        for (const side of [-1, 1]) {
          assert.equal(supported(x, side*(beam-.06), y), !hole, `inner ${row}, ${x}`);
          assert.equal(supported(x, side*(beam+.06), y), hole, `outer ${row}, ${x}`);
        }
      }
    }
  } finally {
    for (const mesh of hull) mesh.dispose();
    scene.crowd.dispose();
  }
});

test('each stair stamp is carried by the landing, a tread, or the bridge on either flight', () => {
  const scene = setup(91.65, 94);
  const steps = new Set();
  let landing = 0, top = 0, transfers = 0;
  try {
    const base = stair.firstX - .155;
    for (const [from, to] of [[20, 33], [87, 100]]) {
      for (let time = from; time <= to; time += .1) {
        scene.update(time, 94, [-39, 5, 6]);
        for (const name of ['Walking passenger 17', 'Walking passenger 18']) {
          const actor = scene.boat.getObjectByName(name);
          const stamps = scene.stamps(actor);
          assert(stamps.length);
          for (const { id, quad } of stamps) {
            const [x, y, z] = new Vector3().setFromMatrixPosition(quad);
            const sx = quad.elements[0], sz = quad.elements[10];
            const height = y - .003;
            if (id === 0) {
              close(height, 5);
              assert(x - sx/2 >= stair.bridgeStart - tolerance);
              top++;
            } else if (id === 5) {
              close(height, stair.landingY);
              assert(x - sx/2 >= -40.5205 - tolerance && Math.abs(z) + sz/2 <= 7 + tolerance);
              landing++;
            } else {
              assert(id >= 6);
              const j = id-6;
              close(height, stairSurface(base+(j+.5)*stair.run));
              assert(x - sx/2 >= base + j*stair.run - tolerance);
              assert(x + sx/2 <= Math.min(base+(j+1)*stair.run, stair.bridgeStart)+tolerance);
              assert(Math.abs(z-Math.sign(actor.position.z)*stair.sideZ)+sz/2 <= 1.09+tolerance);
              steps.add(j);
            }
          }
          if (stamps.some(s => s.id >= 6) && stamps.some(s => s.id === 0 || s.id === 5)) transfers++;
        }
      }
    }
    assert(steps.size >= 18 && landing > 10 && top > 10 && transfers > 10);
  } finally {
    scene.crowd.dispose();
  }
});

test('distance fades continuously, seeks clear inactive stamps and resources are freed once', () => {
  const scene = setup(50.53, 94);
  const actor = scene.boat.getObjectByName('Walking passenger 15');
  const from = actor.position.clone();
  const { batch, texture } = scene;
  const matrix = batch.instanceMatrix, attribute = batch.geometry.attributes.receiver;
  const resources = [batch, batch.geometry, batch.material, texture, batch.material.uniforms.contours.value];
  const disposals = new Set();
  for (const resource of resources) resource.addEventListener('dispose', () => {
    assert(!disposals.has(resource));
    disposals.add(resource);
  });
  const eye = (distance) => [from.x, from.y+distance, from.z];
  const opacity = (distance) => {
    scene.update(50.53, 94, eye(distance));
    return scene.stamps(actor)[0]?.fade ?? 0;
  };
  const values = [43, 44, 44.1, 50, 54, 60, 63.9, 64, 65].map(opacity);
  assert.deepEqual(values.slice(0, 2), [1, 1]);
  assert.deepEqual(values.slice(-2), [0, 0]);
  assert(values.slice(2, 7).every((v, i) => v < values[i+1] && v > 0));
  close(values[4], .5);
  const first = opacity(50);
  const initial = scene.stamps(actor).map(({ quad }) => quad.toArray());
  scene.update(113.58, 68);
  scene.update(113.58, 68, eye(50), false);
  assert.equal(batch.count, 0);
  assert.equal(opacity(50), first);
  assert.deepEqual(scene.stamps(actor).map(({ quad }) => quad.toArray()), initial);
  assert.equal(batch.instanceMatrix, matrix);
  assert.equal(batch.geometry.attributes.receiver, attribute);
  assert.equal(batch.material.uniforms.poses.value, texture);
  scene.crowd.dispose();
  scene.crowd.dispose();
  assert.equal(disposals.size, resources.length);
});

test('expanded shadow varyings fit the WebGL 2 minimum', () => {
  const scene = setup(99.85, 94);
  try {
    const { vertexShader, fragmentShader } = scene.batch.material;
    function varyingInterface(source, direction) {
      // ShaderMaterial has expanded the generated sizes and declarations.
      // Charge whole rows, including one row per vector in an array.
      const declaration = new RegExp(
        `^\\s*(?:(?:flat|smooth|centroid)\\s+)*${direction}\\s+(?:(?:lowp|mediump|highp)\\s+)?(.+);$`, 'gm');
      return [...source.matchAll(declaration)].flatMap(([, statement]) => {
        const match = /^(\w+)\s+([^;]+)$/.exec(statement);
        assert(match, statement);
        const [, type, variables] = match;
        const vector = /^(?:[iub]?vec)([234])$/.exec(type);
        const width = vector ? Number(vector[1]) : 1;
        assert(vector || /^(float|int|uint|bool)$/.test(type), type);
        return variables.split(',').map(variable => {
          const field = /^(\w+)(?:\[(\d+)\])?$/.exec(variable.trim());
          assert(field, variable);
          const [, name, count = '1'] = field;
          return { name, rows: Number(count), components: Number(count) * width };
        });
      });
    }
    const outputs = varyingInterface(vertexShader, 'out');
    assert.deepEqual(varyingInterface(fragmentShader, 'in'), outputs);
    const components = outputs.reduce((total, field) => total + field.components, 0);
    const rows = outputs.reduce((total, field) => total + field.rows, 0);
    assert(rows <= 15 && components <= 60,
      `Passenger shadow interface uses ${rows}/15 rows and ${components}/60 components`);
    assert(rows > 0 && components > 0);
  } finally {
    scene.crowd.dispose();
  }
});
