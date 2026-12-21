// Run with Node after changing company.bin. Both index lists use the exact
// same vertices, skin weights and wardrobe atlas as the seven soloists.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { readCompany } from '../src/river/company.js';

const root = new URL('../src/river/cast/', import.meta.url);
const bytes = gunzipSync(readFileSync(new URL('company.bin', root)));
const { mesh } = readCompany(Uint8Array.from(bytes).buffer);
const { position, normal, uv, surface } = mesh.attributes;
const xyz = new Float32Array(3 * position.count);
const channels = new Float32Array(5 * position.count);
for (let i = 0; i < position.count; i++) {
  for (let k = 0; k < 3; k++) {
    xyz[i * 3 + k] = position.getComponent(i, k) / 10000;
    const n = normal.getComponent(i, k);
    channels[i * 5 + k] = (n > 127 ? n - 256 : n) / 127;
  }
  for (let k = 0; k < 2; k++)
    channels[i * 5 + 3 + k] = (uv.getComponent(i, k) & 65535) / 65535;
}

// Simplify each surface separately to preserve seams and the fitted hems.
// Omit the individual flyaways entirely after the first distance switch.
const surfaces = Array.from({ length: 9 }, () => []);
const tri = mesh.index.array;
for (let i = 0; i < tri.length; i += 3)
  surfaces[surface.getX(tri[i])].push(tri[i], tri[i + 1], tri[i + 2]);
await MeshoptSimplifier.ready;
function level(budgets) {
  const result = [];
  for (const [id, budget] of budgets.entries()) {
    if (!budget) continue;
    const [indices] = MeshoptSimplifier.simplifyWithAttributes(
      Uint16Array.from(surfaces[id]), xyz, 3, channels, 5,
      [0.023, 0.023, 0.023, 0.082, 0.082], null, budget * 3, 0.15, ['Permissive']
    );
    result.push(...indices);
  }
  return Uint16Array.from(result);
}
const medium = level([5000, 2850, 1120, 1430, 840, 4450, 360, 0, 830]);
const far = level([1220, 710, 440, 520, 285, 1160, 0, 0, 340]);
const header = new Uint32Array([0x31444c46, position.count, medium.length, far.length]);
const data = Buffer.concat([header, medium, far].map(a => Buffer.from(a.buffer)));
writeFileSync(new URL('floor.bin', root), gzipSync(data, { level: 9 }));
console.log('Deck costume triangle counts', medium.length / 3, far.length / 3);
