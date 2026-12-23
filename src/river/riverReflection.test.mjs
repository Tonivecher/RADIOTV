import assert from 'node:assert/strict';
import test from 'node:test';
import { MathUtils, Scene, Vector4 } from 'three';
import { DAY_SECONDS, illumination } from './illumination.js';
import { createRiver } from './river.js';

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
