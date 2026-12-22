import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4, OrthographicCamera, PerspectiveCamera, Scene, Vector4 } from 'three';
import { createCity } from './city.js';
import { paintStreets } from './cityArchitecture.js';
import { illumination } from './illumination.js';
import { createRiver } from './river.js';

function buildTestCity(light = {}) {
  const scene = new Scene();
  const previousDocument = globalThis.document;
  const context = { save() {}, restore() {}, translate() {}, fillRect() {} };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    return { scene, city: createCity(scene, light) };
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

test('the waterfront shares one ground mesh, atlas and anchored light layer', () => {
  const { scene, city } = buildTestCity();
  try {
    assert.equal(scene.children.length, 2);
    const [mesh, lights] = scene.children;
    assert.ok(mesh.isMesh && lights.isPoints);
    assert.equal(mesh.material.uniforms.facades.value, lights.material.uniforms.facades.value);
    const { info, station, normal, position, uv } = mesh.geometry.attributes;
    const byBank = new Map([[-1, new Set()], [1, new Set()]]);
    const contactPatches = [];
    for (let i = 0; i < position.count; i++) {
      const mode = info.getX(i);
      if (mode === 4 && normal.getY(i) > 0) {
        assert.equal(station.getX(i), -20000, 'continuous stone at the quay');
        assert.ok(Math.abs(position.getY(i) + 5.84) < 1e-5);
      }
      if (mode === 6 || mode === 7) {
        assert.ok(Math.abs(position.getX(i) - station.getX(i)) < 56);
        assert.ok(Math.abs(position.getZ(i)) > 170);
        byBank.get(Math.sign(position.getZ(i))).add(mode);
      }
      if (mode === 6) {
        assert.equal(normal.getY(i), 1);
        assert.ok(position.getY(i) > -5.84 && position.getY(i) < -5.73);
        assert.equal(Math.abs(uv.getX(i)), 1);
        assert.equal(Math.abs(uv.getY(i)), 1);
        if (uv.getX(i) === -1 && uv.getY(i) === 1) {
          contactPatches.push({
            left: position.getX(i), right: position.getX(i + 1),
            near: position.getZ(i + 2), far: position.getZ(i),
            y: position.getY(i),
          });
        }
      }
    }
    for (const modes of byBank.values()) assert.deepEqual([...modes].sort(), [6, 7]);
    for (const [i, a] of contactPatches.entries()) {
      for (const b of contactPatches.slice(i + 1)) {
        if (a.y !== b.y || a.near >= b.far || b.near >= a.far) continue;
        for (const shift of [-1664, 0, 1664]) {
          assert.ok(a.left >= b.right + shift || b.left + shift >= a.right,
            'coplanar contact patches must stay inside their lots, including the wrap');
        }
      }
    }
    const indices = mesh.geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const lot = station.getX(indices[i]);
      assert.equal(station.getX(indices[i + 1]), lot);
      assert.equal(station.getX(indices[i + 2]), lot);
    }
  } finally {
    city.dispose();
  }
  assert.equal(scene.children.length, 0);
});

test('facade triangles sample their own upright canvas tiles after the upload flip', () => {
  const { scene, city } = buildTestCity();
  try {
    const [mesh] = scene.children;
    const texture = mesh.material.uniforms.facades.value;
    const { width, height } = texture.image;
    assert.equal(texture.flipY, true);
    const { info, position, station, uv } = mesh.geometry.attributes;
    const indices = mesh.geometry.index.array;
    const towerColumns = new Map([[8, 0], [461, 3]]);
    const sampled = new Set();
    const tile = (texel) => Math.floor(texel / 512);

    for (let i = 0; i < indices.length; i += 3) {
      const start = indices[i];
      const mode = info.getX(start);
      const tower = mode === 3 && info.getZ(start) > 0;
      if (mode !== 1 && mode !== 7 && !tower) continue;

      const lot = station.getX(start);
      const kind = tower ? `tower ${lot}` : mode === 1 ? 'inland' : 'frontage';
      sampled.add(kind);
      let firstTile;
      let low = start;
      let high = start;
      for (let j = i; j < i + 3; j++) {
        const index = indices[j];
        const x = uv.getX(index) * width - 0.5;
        const gpuY = uv.getY(index) * height - 0.5;
        // Use the entire bilinear footprint at mip level zero, in source
        // canvas texels. Uploading with flipY reverses the texel indices.
        const left = tile(Math.floor(x));
        const top = tile(height - 1 - Math.ceil(gpuY));
        assert.equal(tile(Math.ceil(x)), left, `${kind} crosses a tile column`);
        assert.equal(tile(height - 1 - Math.floor(gpuY)), top, `${kind} crosses a tile row`);
        if (mode === 1) assert.ok(top >= 0 && top < 3, `inland samples canvas row ${top}`);
        else assert.equal(top, 3, `${kind} samples canvas row ${top}`);
        if (tower) assert.equal(left, towerColumns.get(lot), `${kind} samples canvas column ${left}`);
        assert.ok(left >= 0 && left < 4);
        const currentTile = top * 4 + left;
        firstTile ??= currentTile;
        assert.equal(currentTile, firstTile, `${kind} straddles two tiles`);

        if (position.getY(index) < position.getY(low)) low = index;
        if (position.getY(index) > position.getY(high)) high = index;
      }
      if (position.getY(high) > position.getY(low)) {
        const canvasY = (index) => height * (1 - uv.getY(index));
        assert.ok(canvasY(high) < canvasY(low), `${kind} has upside-down floors`);
      }
    }

    assert.deepEqual(sampled, new Set(['inland', 'frontage', 'tower 8', 'tower 461']));
  } finally {
    city.dispose();
  }
});

test('high inland roofs close each facade at its four top corners without covering the waterfront', t => {
  const { scene, city } = buildTestCity();
  t.after(() => city.dispose());
  const { position, normal, info, station, tone } = scene.children[0].geometry.attributes;
  const slate = [0.36, 0.41, 0.49].map(Math.fround);
  const xyz = (attribute, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i)];
  let roofs = 0, roofVertices = 0;
  for (let i = 0; i < position.count; i++) {
    if (normal.getY(i) === 1 && info.getX(i) === 0 && position.getY(i) > 7) roofVertices++;
    // The first wall of each rectangular inland block faces +Z. The other
    // bank has one extra wall facing the water before the roof is emitted.
    if (info.getX(i) !== 1 || normal.getZ(i) !== 1 || position.getY(i) >= position.getY(i + 2) ||
        position.getY(i + 2) <= 7 || position.getX(i) >= position.getX(i + 1)) continue;
    const roof = i + (normal.getZ(i + 12) === -1 ? 16 : 12);
    const corners = [i + 3, i + 2, i + 6, i + 11];
    for (let j = 0; j < 4; j++) {
      assert.deepEqual(xyz(position, roof + j), xyz(position, corners[j]));
      assert.deepEqual(xyz(normal, roof + j), [0, 1, 0]);
      assert.deepEqual(xyz(tone, roof + j), slate);
      assert.equal(info.getX(roof + j), 0);
      assert.equal(station.getX(roof + j), station.getX(i));
    }
    roofs++;
  }
  assert.equal(roofs, 1253);
  assert.equal(roofVertices, roofs * 4);
});

// Independent clip-space oracle. Every omitted triangle must have all three
// vertices outside the same plane. Test the actual shader motions per vertex,
// without relying on the grouping, boxes or plane extraction used for culling.
function checkSelection(geometry, source, camera, u) {
  const { position, station, info } = geometry.attributes;
  const { start, count } = geometry.drawRange;
  const selected = geometry.index.array;
  const vp = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const point = new Vector4();
  const masks = new Uint8Array(position.count);
  const wrap = x => ((x % 1664) + 1664) % 1664 - 832;
  for (let i = 0; i < position.count; i++) {
    const lot = station.getX(i), speed = info.getW(i);
    let shift = camera.matrixWorld.elements[12];
    if (speed) shift += wrap(u.time.value * speed + info.getZ(i) + 122 - u.bank.value);
    else if (lot >= -5000) shift += wrap(lot - u.bank.value + 832) - lot;
    else if (lot >= -15000) shift -= u.distant.value;
    const { x, y, z, w } = point.set(position.getX(i) + shift, position.getY(i), position.getZ(i), 1)
      .applyMatrix4(vp);
    masks[i] = (x < -w) | ((x > w) << 1) | ((y < -w) << 2) |
      ((y > w) << 3) | ((z < -w) << 4) | ((z > w) << 5);
  }
  let next = start;
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i], b = source[i + 1], c = source[i + 2];
    if (next < start + count && selected[next] === a && selected[next + 1] === b && selected[next + 2] === c) {
      next += 3;
    } else if (!(masks[a] & masks[b] & masks[c])) {
      assert.fail(`missing triangle ${i / 3} at station ${station.getX(a)}, bank ${u.bank.value}`);
    }
  }
  assert.equal(next, start + count, 'draw is an ordered subset of the full mesh');
}

test('one packed draw covers both banks, the oblique reflection, the wrap and rebased coordinates', t => {
  const { u } = illumination(0);
  const { scene, city } = buildTestCity(u);
  const [mesh, lights] = scene.children;
  const { geometry } = mesh;
  const { index, drawRange } = geometry;
  const original = index.array.slice(), uploaded = original.slice();
  const river = createRiver(new Scene(), u, [new Vector4(), new Vector4(), new Vector4()]);
  t.after(() => { city.dispose(); river.dispose(); });
  const camera = new PerspectiveCamera(51, 1, .95, 4500);
  let mirror;
  const renderer = {
    getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    render(scene, camera) { mirror = camera; },
  };
  function draw(view) {
    mesh.onBeforeRender(renderer, scene, view);
    assert.equal(geometry.index, index);
    assert.ok(index.updateRanges.length <= 1);
    for (const { start, count } of index.updateRanges) {
      assert.ok(count > 0 && start + count <= drawRange.count);
      uploaded.set(index.array.subarray(start, start + count), start);
    }
    index.onUploadCallback();
    assert.ok(uploaded.every((v, i) => v === index.array[i]), 'partial upload covers every edited index');
    checkSelection(geometry, original, view, u);
  }
  let mirrorAddsGeometry = false;
  for (const [x, yaw, width, height] of [
    [0, 0, 1440, 900], [146 - .0001, -1.57, 390, 844], [146, 1.57, 390, 844],
    [840 - .0001, -1.57, 1440, 900], [840 + .0001, 1.57, 1440, 900],
    [1599.999, Math.PI, 1440, 900], [1600, Math.PI, 1440, 900],
    [1663.999, -.6, 2560, 1080], [1664, -.6, 2560, 1080], [-1600.001, 2.4, 390, 844],
  ]) {
    const origin = 3200 * Math.floor((x + 1600) / 3200);
    camera.position.set(x - origin, 12, 31);
    camera.rotation.set(-.12, yaw, .07, 'YXZ');
    camera.setViewOffset(width, height, width * .08, height * .09, width, height);
    camera.updateMatrixWorld(true);
    u.bank.value = ((x % 1664) + 1664) % 1664;
    u.distant.value = 196 * Math.sin(x * .002);
    u.origin.value = origin;
    u.time.value = 10 + x / 7;
    city.update(camera);
    draw(camera);
    const mainOnly = drawRange.count;
    river.reflect(renderer, camera, width, height, 45);
    assert.notEqual(mirror.projectionMatrix.elements[6], 0);
    draw(mirror);
    const version = index.version, union = drawRange.count;
    assert.ok(union > 0 && union < original.length);
    if (union > mainOnly) mirrorAddsGeometry = true;
    draw(camera);
    assert.equal(drawRange.count, union);
    draw(mirror);
    draw(camera);
    assert.equal(index.version, version, 'no uploads between passes or on repeat');
  }
  assert.ok(mirrorAddsGeometry, 'the wider reflection needs blocks beyond the main crop');
  assert.equal(lights.geometry.attributes.position.count, 406);
  assert.equal(lights.frustumCulled, false);
  for (const attribute of Object.values(geometry.attributes)) assert.equal(attribute.version, 0);
});

test('edge lots survive a grazing view and a changed camera between passes, then release all resources', () => {
  const { u } = illumination(0);
  const { scene, city } = buildTestCity(u);
  const [mesh, lamps] = scene.children;
  const { geometry } = mesh, original = geometry.index.array.slice();
  const resources = [geometry, lamps.geometry, mesh.material, lamps.material, mesh.material.uniforms.facades.value];
  const disposed = [];
  for (const resource of resources) resource.addEventListener('dispose', () => disposed.push(resource));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 10);
  const wide = new OrthographicCamera(-4000, 4000, 200, -200, 1, 9000);
  wide.position.z = 3000;
  wide.updateMatrixWorld(true);
  function draw(view) {
    view.updateMatrixWorld(true);
    mesh.onBeforeRender(null, scene, view);
    geometry.index.onUploadCallback();
    checkSelection(geometry, original, view, u);
    return geometry.index.array.slice(0, geometry.drawRange.count);
  }
  try {
    city.update(camera);
    assert.equal(draw(camera).length, 0);
    const mirror = camera.clone();
    assert.equal(draw(mirror).length, 0);
    // Clip a narrow strip through the outer edge of the continuous stone.
    camera.position.set(1599, -6.1, -164);
    camera.left = 929.99;
    camera.right = 930.01;
    camera.updateProjectionMatrix();
    const edge = draw(camera);
    assert.ok(edge.length > 0 && edge.length < original.length);
    city.update(wide);
    assert.deepEqual(draw(wide), original);
    city.update(camera);
    assert.deepEqual(draw(camera), edge);
    assert.deepEqual(draw(wide), original);
    u.bank.value = 812;
    assert.deepEqual(draw(camera), edge);
  } finally {
    city.dispose();
  }
  assert.equal(scene.children.length, 0);
  assert.equal(disposed.length, resources.length);
  for (const resource of resources) assert.ok(disposed.includes(resource));
});

test('both banks have intact shopfronts, canopy masks, railings and high-rise panels', t => {
  const { scene, city } = buildTestCity();
  t.after(() => city.dispose());
  const { geometry, material } = scene.children[0];
  const { position, info, uv, station, normal } = geometry.attributes;
  const atlas = material.uniforms.facades.value;
  assert.equal(atlas.image.width, 2048);
  assert.equal(atlas.image.height, 2048);
  const banks = new Map([[-1, new Set()], [1, new Set()]]);
  const variants = new Set(), styles = new Set();
  for (let i = 0; i < position.count; i++) {
    const mode = info.getX(i), bank = Math.sign(position.getZ(i)), lot = station.getX(i);
    const x = uv.getX(i) * 2048, y = (1 - uv.getY(i)) * 2048;
    if (mode === 1) assert.ok(y < 1024, 'office windows must not read the masks');
    if (mode === 7) {
      // UV boundaries lie one texel inside whole 32 px bays and storeys.
      assert.equal(Math.abs(x - Math.round(x / 32) * 32), 1);
      assert.equal(Math.abs(y - Math.round(y / 32) * 32), 1);
      styles.add(Math.floor(x / 512));
    }
    if (mode < 9) continue;
    assert.equal(info.getW(i), 0);
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
    assert.ok(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > .999);
    if (mode === 10) {
      const k = info.getZ(i);
      assert.ok(x > 256 * (k % 2) && x < 256 * (k % 2 + 1));
      const first = 1024 + 256 * Math.floor(k / 2);
      assert.ok(y > first && y < first + 256);
      variants.add(k);
    }
    if (lot === -20000) {
      assert.equal(mode, 11);
      assert.equal(info.getZ(i), 1, 'continuous rail uses the quay coordinate');
    } else if (lot === -10000) {
      assert.equal(mode, 13);
    } else {
      assert.ok(Math.abs(position.getX(i) - lot) < 56);
      if (mode === 9) assert.equal(normal.getZ(i), -bank, 'shop faces the water');
      banks.get(bank).add(mode);
    }
  }
  for (const found of banks.values()) assert.deepEqual(found, new Set([9, 10, 11, 12, 13]));
  assert.deepEqual(variants, new Set([0, 1, 2, 3]));
  assert.deepEqual(styles, variants);
});

test('street shadows repeat on the same bank without spilling into other atlas regions', () => {
  const fills = [];
  const g = {
    fillRect(x, y, w, h) {
      assert.ok(x >= 512 && x + w <= 2048 && y >= 1024 && y + h <= 1536);
      fills.push({ x, y, w, h, color: this.fillStyle });
    },
  };
  paintStreets({ getContext: () => g }, [[0, -212, 30, 21, 20, true], [0, 212, 25, 16, 20, false]]);
  const sample = (x, y) => fills.findLast(f => f.x <= x && f.x + f.w > x && f.y <= y && f.y + f.h > y).color;
  for (const x of [519, 520, 2039, 2040]) {
    assert.equal(sample(x, 1105), 'rgb(84,235,0)');
    assert.equal(sample(x, 1361), 'rgb(64,235,0)');
    assert.match(sample(x, 1087), /,240\)$/);
    assert.equal(sample(x, 1343).split(',').at(-1), '0)');
  }
  assert.equal(sample(1216, 1105), 'black');
});
