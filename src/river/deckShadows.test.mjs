import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Group, Matrix4, Object3D, Vector3 } from 'three';
import { readCompany } from './company.js';
import { deckShadows } from './deck.js';
import { DAY_SECONDS, illumination } from './illumination.js';
import { floor } from './linerModel.js';
import { shipMotion } from './voyage.js';

const bytes = gunzipSync(readFileSync(new URL('./cast/company.bin', import.meta.url)));
const company = readCompany(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
);
const { bind } = company;
const { u, advance } = illumination(0);
const ship = new Group(),
  deck = new Group(),
  mesh = new Object3D();
ship.add(deck);
deck.add(mesh);
const rig = Array.from({ length: 42 }, () => new Matrix4());
const stageKey = new Vector3();
mesh.material = { uniforms: { rig: { value: rig }, stageKey: { value: stageKey } } };
mesh.position.set(-21, floor + 0.008, 4);
const shadows = deckShadows(1);
const batch = shadows.mesh;
const profile = batch.geometry.getAttribute('profile');
assert(batch.isInstancedMesh && !batch.material.depthWrite);
const close = (x, y) => assert(Math.abs(x - y) < 0.00001, `${x} != ${y}`);
const center = (i) => new Vector3().fromArray(batch.instanceMatrix.array, i * 16 + 12);
// The first three instances are local occlusion and left/right soles.
// Each projected skeleton starts with torso, neck and head.
const head = new Vector3().fromArray(bind, 15).multiplyScalar(0.0001);
function draw(sky, time = 31, portrait = 0, channel = 0, y = floor) {
  const { pitch, roll } = shipMotion(time);
  ship.rotation.set(pitch, Math.PI, roll, 'YXZ');
  ship.position.set(312, -9.6, 84);
  advance(1 / 60, time, channel, portrait, sky);
  shadows.begin(deck, u);
  shadows.cast({ mesh }, bind, y);
  shadows.flush();
  assert(batch.count <= batch.instanceMatrix.count);
  for (let i = 0; i < batch.count; i++) {
    close(center(i).y, y + 0.009);
    assert(profile.getY(i) >= 0 && profile.getY(i) <= 1);
  }
}
function ray() {
  const end = center(5);
  end.y = floor; // Remove the small depth bias above the planks.
  return head
    .clone()
    .applyMatrix4(mesh.matrix)
    .sub(end)
    .normalize()
    .applyQuaternion(ship.quaternion);
}
for (const portrait of [0, 1]) {
  for (const t of [0, 4.12, 9.8, 24.7]) {
    draw(92, t, portrait);
    close(ray().distanceTo(u.sun.value), 0);
    const noon = center(5).distanceTo(mesh.position);
    draw(112, t, portrait);
    assert(center(5).distanceTo(mesh.position) > noon);
    draw(32, t, portrait);
    close(ray().distanceTo(stageKey), 0);
    assert(center(5).x < mesh.position.x && center(5).z > mesh.position.z);
  }
}

draw(92);
const foot = center(1),
  other = center(2);
const planted = profile.getY(1);
rig[8].makeTranslation(0, 0.15, 0);
draw(92);
assert(profile.getY(1) < planted * 0.25 && profile.getZ(1) > planted * 0.8);
rig[9].makeTranslation(0.14, 0.15, -0.07);
draw(92);
assert(profile.getZ(1) < planted * 0.25);
close(center(1).x - foot.x, 0.07);
close(center(1).z - foot.z, -0.035);
assert(other.equals(center(2)));
rig[8].identity();
rig[9].identity();
draw(92, 0);
const paused = center(5);
draw(92, 0, 0, 2);
assert(paused.equals(center(5)) && foot.equals(center(1)));
draw(92, 17, 0, 2);
close(ray().distanceTo(u.sun.value), 0);

let last = 0,
  maxRun = 0,
  step = 0;
for (let i = 0; i <= 4800; i++) {
  draw((i * DAY_SECONDS) / 4800);
  const solar =
    u.solar.value.y > 0 &&
    u.sun.value.clone().applyQuaternion(ship.quaternion.clone().invert()).y > 0;
  const density = solar ? profile.getY(5) : 0;
  if (i) step = Math.max(step, Math.abs(density - last));
  last = density;
  maxRun = Math.max(maxRun, center(5).distanceTo(mesh.position));
  if (!solar) assert.equal(batch.count, 16, 'no second cast from the moon');
  assert(foot.equals(center(1)) && other.equals(center(2)));
}
assert(step < 0.004 && maxRun < 4);
for (const y of [5.318, 8.79]) {
  mesh.position.y = y + 0.008;
  draw(0, 31, 0, 0, y);
  draw(32, 31, 0, 0, y);
  if (y > 8) assert.equal(batch.count, 3, 'no stage projection on the upper promenade');
}
const freed = new Set();
for (const obj of [batch, batch.geometry, batch.material])
  obj.addEventListener('dispose', () => freed.add(obj));
shadows.dispose();
assert.equal(freed.size, 3);
company.mesh.dispose();
company.distant.dispose();
console.log(
  'Deck: world rays, roll, local stage, heel/toe lift, pause, two levels and disposal verified'
);
console.log(
  '4800 sky steps, maximum head shadow length (m)',
  maxRun.toFixed(3),
  'maximum opacity step',
  step.toFixed(5)
);
