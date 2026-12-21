import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { illumination, DAY_SECONDS } from './illumination.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(__dirname, 'atmosphere.js'), 'utf8');

assert.match(source, /export\s*\{\s*illumination\s*\}\s*from\s*'\.\/illumination\.js'/);
assert.match(source, /export\s+function\s+sky\s*\(/);
assert.match(source, /export\s+function\s+gulls\s*\(/);
assert.match(source, /light\.cloudBias\s*=/);
assert.match(source, /light\.cloudProbe\s*=/);
assert.match(source, /depthTest:\s*true/);
assert.match(source, /depthWrite:\s*false/);
assert.match(source, /renderOrder\s*=\s*10/);

const skyFragMatch = source.match(/const skyFragment = `([\s\S]*?)`;/);
assert.ok(skyFragMatch, 'skyFragment shader source missing');
const skyFrag = skyFragMatch[1];

for (const uName of [
  'clouds','readyTex','skyPhase','bearing','night','strength','cloudBias',
  'haze','zenith','solar','sun','moon','warm','orb','disc',
]) {
  assert.ok(new RegExp("\\b" + uName + "\\b").test(skyFrag), "missing uniform " + uName);
}

// Derivatives (fwidth/dFdx/dFdy) must not sit inside conditional branches.
assert.equal(/\bfwidth\s*\(/.test(skyFrag.slice(skyFrag.indexOf('if('))), false, 'fwidth must stay outside conditional branches');
assert.equal(/\bstarLayer\s*\([^)]*fwidth\b/.test(skyFrag), false, 'starLayer must receive precomputed derivatives');
assert.ok(/\bvec2\s+dStarPolar\b/.test(skyFrag), 'missing precomputed star derivative');

// Literal smoothstep edges must increase, including inverse fades.
const scalar = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
const smoothEdges = new RegExp(`smoothstep\\(\\s*(${scalar})\\s*,\\s*(${scalar})\\s*,`, 'g');
for (const [, lo, hi] of skyFrag.matchAll(smoothEdges)) {
  assert.ok(Number(lo) < Number(hi), `undefined smoothstep edges ${lo}, ${hi}`);
}

const skyBeforeBranches = skyFrag.slice(0, skyFrag.indexOf('if('));
assert.match(skyBeforeBranches, /angleGrad\s*-=\s*round\(angleGrad\)/, 'unwrap the texture gradients across the longitude seam');
for (const uv of ['uv', 'uvLit']) {
  assert.match(skyBeforeBranches, new RegExp(`textureGrad\\(clouds,\\s*${uv},\\s*dx,\\s*dy\\)`));
}
assert.match(skyBeforeBranches, /fwidth\(sunDist\)/, 'filter the limb at the projected disc size');

// The two cirrus taps must read the same mip at both plate resolutions.
assert.match(skyBeforeBranches, /highLitUv\s*=\s*uvHigh\s*\+\s*lightStep\b/);
for (const uv of ['uvHigh', 'highLitUv']) {
  assert.match(skyBeforeBranches, new RegExp(`textureLod\\(clouds,\\s*${uv},\\s*highLod\\)`));
}
assert.match(skyBeforeBranches, /highDensity\s*-\s*highLit\b/, 'cirrus shading follows a signed light gradient');
const grazing = skyBeforeBranches.match(/float grazing\s*=([^;]+);/)?.[1] ?? '';
assert.match(grazing, /\blowSun\b.*\bairy\b.*\bcosSun\b/s, 'limit relief to low solar light and cloud elevation');
assert.match(grazing, /\bsunDist\b.*\breadyTex\b/s, 'protect the solar limb and clear-sky fallback');
assert.match(skyFrag, /cell\.x\s*=\s*mod\(cell\.x,\s*rate\.x\)/, 'star positions repeat across a full turn');

for (const m of skyFrag.matchAll(/starLayer\([^,]+,[^,]+,\s*([0-9.]+)\s*,/g)) {
  const freq = Number(m[1]);
  assert.equal(freq, Math.round(freq), "starLayer phaseFreq must be integer: " + freq);
}

const { u, advance } = illumination(0);
for (const gName of ['time','bank','haze','warm','zenith','solar','night']) {
  assert.ok(gName in u, "missing gull uniform " + gName);
}

for (const t of [2.4, 32.4, 62.4, 92.4]) {
  advance(0.016, t, 0, 0, t);
  for (const k of ['solar','moon','sun','warm','haze','zenith']) {
    const v = u[k].value;
    assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z));
  }
  assert.ok(u.skyPhase.value >= 0 && u.skyPhase.value < 1);
}

advance(0.016, 0, 0, 0, 0);
const atZero = { p: u.skyPhase.value, s: u.solar.value.toArray(), h: u.haze.value.toArray(), z: u.zenith.value.toArray() };
advance(0.016, 0, 0, 0, DAY_SECONDS);
assert.equal(u.skyPhase.value, atZero.p);
for (let i = 0; i < 3; i++) {
  assert.ok(Math.abs(u.solar.value.toArray()[i] - atZero.s[i]) < 1e-6);
  assert.ok(Math.abs(u.haze.value.toArray()[i] - atZero.h[i]) < 1e-6);
  assert.ok(Math.abs(u.zenith.value.toArray()[i] - atZero.z[i]) < 1e-6);
}

// Pausing the sky clock freezes the inputs to both moving cloud layers and the sun.
advance(0.016, 17, 0, 1, 68);
const frozen = [u.skyPhase.value, ...u.solar.value.toArray(), ...u.moon.value.toArray()];
advance(0.016, 92, 0, 1, 68);
assert.equal(u.time.value, 92);
assert.deepEqual([u.skyPhase.value, ...u.solar.value.toArray(), ...u.moon.value.toArray()], frozen);

for (const label of ['skyVertex', 'skyFragment']) {
  const m = source.match(new RegExp("const " + label + " = `([\\s\\S]*?)`;"));
  assert.ok(m, label + " missing");
  const opens = (m[1].match(/\{/g) || []).length;
  const closes = (m[1].match(/\}/g) || []).length;
  assert.equal(opens, closes, "Unbalanced braces in " + label);
}

console.log('Atmosphere: shader uniforms, integer wrap frequencies, illumination continuity and gull contracts verified');
