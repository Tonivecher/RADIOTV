import assert from 'node:assert/strict';
import test from 'node:test';
import { MathUtils, PerspectiveCamera, Scene, Vector4 } from 'three';
import { DAY_SECONDS, illumination } from './illumination.js';
import { createRiver } from './river.js';

function reflectionHarness(t) {
  const { u } = illumination(0);
  const scene = new Scene();
  const river = createRiver(scene, u, [new Vector4(), new Vector4(), new Vector4()]);
  t.after(() => river.dispose());
  const water = scene.getObjectByName('River');
  const { mirrorVP, planar } = water.material.uniforms;
  const renders = [];
  let activeTarget = null;
  const renderer = {
    autoClear: false,
    getRenderTarget: () => activeTarget,
    setRenderTarget(target) { activeTarget = target; },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    render(_scene, mirror) {
      renders.push({
        target: activeTarget,
        mirrorPos: mirror.position.clone(),
        vp: mirrorVP.value.elements.slice(),
      });
    },
  };
  const camera = new PerspectiveCamera(38, 16 / 9, 0.95, 4500);
  camera.position.set(10, 8, 25);
  camera.setViewOffset(1000, 600, 0, 0, 1000, 600);
  return { u, river, water, mirrorVP, planar, renders, renderer, camera };
}

test('only the two wide reflection taps drop out, on distant water in full daylight', t => {
  const { u, advance } = illumination(0);
  const scene = new Scene();
  const river = createRiver(scene, u, [new Vector4(), new Vector4(), new Vector4()]);
  t.after(() => river.dispose());
  const { fragmentShader, uniforms } = scene.getObjectByName('River').material;
  assert.equal(uniforms.planar.value.generateMipmaps, false);

  const shader = fragmentShader.replace(/\s+/g, '');
  const branch = shader.match(/if\(glow>0\.\)\{([^}]+)\}/);
  const taps = s => s.match(/texture(?:2D|Lod)\(planar,[^)]*\)/g);
  assert.deepEqual(taps(shader.slice(0, branch.index)), [
    'texture2D(planar,uv)', 'texture2D(planar,uv+delta)', 'texture2D(planar,uv-delta)',
  ]);
  assert.deepEqual(taps(branch[1]), [
    'textureLod(planar,uv+delta*3.1,0.)', 'textureLod(planar,uv-delta*3.1,0.)',
  ]);
  assert.equal(taps(shader).length, 5);
  assert.match(branch[1], /mirror\+=[^;]+\*glow;/);

  // Read the transition bands from the actual shader and exercise the
  // day/night blend, including when the key light follows a high moon.
  const [, low, high] = shader.match(/highSun=smoothstep\(([\d.]+),([\d.]+),sun\.y\*\(1\.-night\)\)/).map(Number);
  const [, near, far] = shader.match(/glow=1\.-highSun\*smoothstep\(([\d.]+),([\d.]+),d\)/).map(Number);
  assert.ok(high > low && near >= 54 && far > near && far < 170);
  const glow = d => 1 - MathUtils.smoothstep(u.sun.value.y * (1 - u.night.value), low, high)
    * MathUtils.smoothstep(d, near, far);
  for (const portrait of [0, 1]) {
    for (let time = 0; time < DAY_SECONDS; time += 0.125) {
      advance(0.125, time, 0, portrait);
      assert.equal(glow(near), 1);
      if (u.night.value > 0 || u.sun.value.y < 0.08) assert.equal(glow(500), 1);
      if (u.night.value === 0 && u.sun.value.y > 0.3) {
        assert.equal(glow((near + far) / 2), 0.5);
        assert.equal(glow(far), 0);
      }
    }
  }
});

test('stride = 1 renders every frame while stride = 2 skips alternating frames with locked mirrorVP', t => {
  const { u, river, water, mirrorVP, planar, renders, renderer, camera } = reflectionHarness(t);

  for (let i = 0; i < 4; i++) {
    camera.position.x = 10 + i * 0.4;
    river.reflect(renderer, camera, 1000, 600, i, 1);
  }
  assert.equal(renders.length, 4);

  // Fresh harness for stride = 2 so frame indices start clean.
  const h = reflectionHarness(t);
  h.u.waterY.value = -2;
  h.camera.position.set(0, 8, 20);
  h.river.reflect(h.renderer, h.camera, 1000, 600, 0, 2);
  assert.equal(h.renders.length, 1);
  const vp0 = h.mirrorVP.value.elements.slice();
  assert.deepEqual(h.renders[0].vp, vp0);
  assert.equal(h.renders[0].target.texture, h.planar.value);
  assert.deepEqual([h.water.position.x, h.water.position.y, h.water.position.z], [0, -2, 20]);

  // Small camera movement within cut thresholds -> skipped, water follows camera, mirrorVP stays locked.
  h.camera.position.set(0.9, 8.1, 20.5);
  h.river.reflect(h.renderer, h.camera, 1000, 600, 1, 2);
  assert.equal(h.renders.length, 1);
  assert.deepEqual(h.mirrorVP.value.elements.slice(), vp0);
  assert.deepEqual([h.water.position.x, h.water.position.y, h.water.position.z], [0.9, -2, 20.5]);

  // Next frame reaches stride = 2 -> renders fresh reflection and updates mirrorVP.
  h.camera.position.set(1.2, 8.1, 20.5);
  h.river.reflect(h.renderer, h.camera, 1000, 600, 2, 2);
  assert.equal(h.renders.length, 2);
  const vp2 = h.mirrorVP.value.elements.slice();
  assert.deepEqual(h.renders[1].vp, vp2);
  assert.notDeepEqual(vp2, vp0);

  // Fourth frame skips again while locking mirrorVP to frame 2.
  h.camera.position.set(1.5, 8.1, 20.5);
  h.river.reflect(h.renderer, h.camera, 1000, 600, 3, 2);
  assert.equal(h.renders.length, 2);
  assert.deepEqual(h.mirrorVP.value.elements.slice(), vp2);
  assert.deepEqual([h.water.position.x, h.water.position.y, h.water.position.z], [1.5, -2, 20.5]);

  // Verify stride = 1 still forces render right after a rendered frame.
  h.river.reflect(h.renderer, h.camera, 1000, 600, 4, 1);
  assert.equal(h.renders.length, 3);
  assert.deepEqual(water.position.toArray(), [11.2, u.waterY.value, 25]);
  assert.equal(planar.value, renders[0].target.texture);
  assert.deepEqual(mirrorVP.value.elements.slice(), renders[3].vp);
});

test('camera cuts, state changes, resize and invalidate force an immediate reflection render', t => {
  const cases = [
    ['position jump', h => { h.camera.position.x += 1.9; }],
    ['angle cut', h => { h.camera.rotation.y += 0.1; }],
    ['fov change', h => { h.camera.fov += 0.6; h.camera.updateProjectionMatrix(); }],
    ['origin rebase', h => { h.u.origin.value += 3200; }],
    ['waterY change', h => { h.u.waterY.value += 0.06; }],
    ['horizon offset change', h => { h.camera.setViewOffset(1000, 600, 0, 12, 1000, 600); }],
    ['resize', () => {}, 1020, 600],
    ['invalidate', h => { h.river.invalidate(); }],
  ];
  for (const [name, mutate, nextW = 1000, nextH = 600] of cases) {
    const h = reflectionHarness(t);
    h.river.reflect(h.renderer, h.camera, 1000, 600, 0, 2);
    assert.equal(h.renders.length, 1, `${name}: initial render`);
    mutate(h);
    h.river.reflect(h.renderer, h.camera, nextW, nextH, 1, 2);
    assert.equal(h.renders.length, 2, `${name}: expected immediate re-render`);
  }
});
