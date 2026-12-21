import assert from 'node:assert/strict';
import { Box3, Ray, Vector3 } from 'three';
import { buildLandmarks, skylineHeight } from './landmarks.js';

const lots = [];
const bounds = new Box3();
const lights = [];
const geometry = new Map();
let panels = [];
let triangles = 0;
buildLandmarks({
  base: 0,
  face(material, ...points) {
    assert(material.every(Number.isFinite));
    assert(points.length === 3 || points.length === 4);
    const vertices = points.map((p) => new Vector3(...p));
    for (const vertex of vertices) bounds.expandByPoint(vertex);
    panels.push(points);
    const [a, b, c, d] = vertices;
    const normal = b.sub(a).cross(c.sub(a));
    assert(normal.lengthSq() > 0, 'collapsed panel');
    if (d) assert(normal.dot(c.cross(d.sub(a))) > 0, 'reversed second triangle');
    triangles += points.length - 2;
  },
  lamp(x, y, z) {
    lights.push(new Vector3(x, y, z));
  },
  anchor(station) {
    assert(!bounds.isEmpty());
    assert(bounds.min.y <= 0 && bounds.max.y > 0);
    assert(bounds.max.z < -170 || bounds.min.z > 170, 'geometry on water');
    assert(
      lights.every((light) => bounds.distanceToPoint(light) < 1e-6),
      'detached light'
    );
    const center = bounds.getCenter(new Vector3());
    assert(bounds.min.x < station && station < bounds.max.x, 'anchor must wrap with its lot');
    assert.equal(skylineHeight(station, center.z, 12, 45, 12), 0);
    lots.push({ station, center });
    geometry.set(station, panels);
    panels = [];
    bounds.makeEmpty();
    lights.length = 0;
  },
});
assert(bounds.isEmpty() && lights.length === 0, 'unanchored geometry');
assert.equal(lots.length, 6);
assert.equal(new Set(lots.map((lot) => lot.station)).size, lots.length);
for (const { station, center } of lots) {
  for (const shift of [-1664, 1664]) {
    for (const offset of [0, 110, 320]) {
      assert.equal(
        skylineHeight(station + shift + offset, center.z, 12, 45, 12),
        skylineHeight(station + offset, center.z, 12, 45, 12)
      );
    }
  }
}
console.log(lots.length, 'landmarks,', triangles, 'triangles, geometry and anchors checked');

const pisa = geometry.get(-392);
const tilt = .098;
function pisaRay(x, y, z, direction) {
  const start = new Vector3(-392 + Math.cos(tilt) * x - Math.sin(tilt) * y,
    Math.sin(tilt) * x + Math.cos(tilt) * y, 205 + z);
  const ray = new Ray(start, direction);
  let distance = Infinity;
  for (const face of pisa) {
    const [a, b, c, d] = face.map((point) => new Vector3(...point));
    for (const [left, right] of d ? [[b, c], [c, d]] : [[b, c]]) {
      const hit = ray.intersectTriangle(a, left, right, false, new Vector3());
      if (hit) distance = Math.min(distance, hit.distanceTo(start));
    }
  }
  return distance;
}
const passage = pisaRay(0, 4, 12, new Vector3(0, 0, -1));
assert.ok(passage > 5.3 && passage < 6.1, 'passage reaches the inset core');
assert.ok(pisaRay(0, 9.83, 12, new Vector3(0, 0, -1)) < 4.1, 'entry arch closes at the crown');
const halfBay = Math.PI / 14;
const acrossPier = new Vector3(-Math.sin(halfBay) * Math.cos(tilt),
  -Math.sin(halfBay) * Math.sin(tilt), -Math.cos(halfBay));
assert.ok(pisaRay(12 * Math.sin(halfBay), 4, 12 * Math.cos(halfBay), acrossPier) < 4.2,
  'pier remains solid next to the open passage');
