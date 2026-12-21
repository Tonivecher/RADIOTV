import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, MathUtils, Matrix4, Plane, Ray, Triangle, Vector3 } from 'three';
import { illumination } from './illumination.js';
import { createScooter } from './scooterModel.js';
import { scooterCourse } from './voyage.js';

const down = new Vector3(0, -1, 0);
const vector = () => new Vector3();

function gripSurfaces(bar, hand) {
  const pos = bar.geometry.attributes.position;
  // The merged bar starts with two boxes. On each side the metal core,
  // rubber grip and lever follow as ten-sided closed cylinders.
  assert.equal(pos.count, 72 + 6*120);
  return [1, 2].map(part => {
    const first = 72 + (hand * 3 + part) * 120;
    const inside = vector(), p = vector();
    for (let i = first; i < first + 120; i++) inside.add(p.fromBufferAttribute(pos, i));
    inside.divideScalar(120);
    const planes = [];
    for (let i = first; i < first + 120; i += 3) {
      const corners = [i, i + 1, i + 2].map(k => vector().fromBufferAttribute(pos, k));
      const plane = new Plane().setFromCoplanarPoints(...corners);
      if (plane.distanceToPoint(inside) > 0) plane.negate();
      if (!planes.some(face => face.normal.dot(plane.normal) > .9999999)) planes.push(plane);
    }
    assert.equal(planes.length, 12);
    return planes;
  });
}

// Clip the rendered skin triangle against the inset polyhedron. Testing its
// vertices alone misses edges that cross between two different grip faces.
function crossesSurface(triangle, planes, gap) {
  let polygon = triangle;
  for (const plane of planes) {
    if (polygon.every(p => plane.distanceToPoint(p) > gap)) return false;
    if (polygon.every(p => plane.distanceToPoint(p) <= gap)) continue;
    const clipped = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const da = plane.distanceToPoint(a) - gap, db = plane.distanceToPoint(b) - gap;
      if (da <= 0) clipped.push(a);
      if ((da <= 0) !== (db <= 0)) clipped.push(a.clone().lerp(b, da / (da - db)));
    }
    polygon = clipped;
  }
  return polygon.length > 0;
}

function skinSurface(mesh, j) {
  const { position, joint, digitSkin, armSurface } = mesh.geometry.attributes;
  const { rig, digitRig } = mesh.material.uniforms;
  const vertices = new Map(), triangles = [];
  for (let i = 0; i < position.count; i++) {
    const bone = joint.getX(i), digit = digitSkin.getX(i);
    const rest = vector().fromBufferAttribute(position, i);
    if (!(bone === j && armSurface.getX(i) && rest.y <= -.443) && !(bone === j + 2 && digit)) continue;
    vertices.set(i, { rest, point: vector(), digit, wa: digitSkin.getY(i), wb: digitSkin.getZ(i) });
  }
  const indices = mesh.geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const points = [indices[i], indices[i + 1], indices[i + 2]].map(index => vertices.get(index)?.point);
    if (points.every(Boolean)) triangles.push(points);
  }
  assert(triangles.length > 400);
  const a = vector(), b = vector(), radial = vector(), centre = vector(), arm = vector();
  const elbowOffset = new Vector3(0, .32, 0), wristOffset = new Vector3(0, .584, 0);
  const inverse = new Matrix4();
  return {
    vertices, triangles,
    skin(bar) {
      inverse.copy(bar.matrix).invert().multiply(mesh.matrix);
      const [upper, lower, palm] = rig.value.slice(j, j + 3);
      for (const { rest, point, digit, wa, wb } of vertices.values()) {
        a.copy(rest).add(wristOffset);
        point.copy(a).applyMatrix4(palm);
        if (digit) {
          const k = 2 * (digit - 1);
          point.lerp(b.copy(a).applyMatrix4(digitRig.value[k]), wa);
          point.lerp(b.copy(a).applyMatrix4(digitRig.value[k + 1]), wb);
        } else {
          const bend = 1 - MathUtils.smoothstep(rest.y, -.390, -.247);
          const flex = 1 - MathUtils.smoothstep(rest.y, -.629, -.541);
          centre.set(0, rest.y, 0);
          radial.copy(rest).sub(centre);
          const length = radial.length();
          a.copy(radial).transformDirection(upper);
          b.copy(radial).transformDirection(lower);
          radial.copy(a).lerp(b, bend).setLength(length);
          arm.copy(centre).applyMatrix4(upper)
            .lerp(b.copy(centre).add(elbowOffset).applyMatrix4(lower), bend).add(radial);
          point.lerp(arm, 1 - flex);
        }
        point.applyMatrix4(inverse);
      }
    },
  };
}

function surfaceGap(triangles, planes) {
  // Signed offset of the grip/lever faces at first contact, to 0.01 mm.
  let low = -.04, high = .08;
  while (high - low > .00001) {
    const middle = (low + high) / 2;
    if (triangles.some(triangle => crossesSurface(triangle, planes, middle))) high = middle;
    else low = middle;
  }
  return high;
}

function legClearance(rider) {
  const [hull, , mesh] = rider.group.children;
  const hullPosition = hull.geometry.attributes.position;
  const fairingVertices = rows => (rows - 1) * 192 + 48;
  const seatStart = fairingVertices(9) + fairingVertices(7);
  const faces = [];
  for (let i = seatStart; i < seatStart + fairingVertices(5); i += 3) {
    const corners = [i, i + 1, i + 2].map(n => vector().fromBufferAttribute(hullPosition, n));
    faces.push({ triangle: new Triangle(...corners), bounds: new Box3().setFromPoints(corners) });
  }
  const body = [];
  const { joint, position } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const j = joint.getX(i);
    if ([0, 7, 8, 13, 14].includes(j)) body.push([j, vector().fromBufferAttribute(position, i)]);
  }
  const point = vector(), closest = vector(), ray = new Ray(point, new Vector3(0, 1, 0));
  const bounds = new Box3();
  for (const face of faces) bounds.union(face.bounds);
  let minimum = .15;
  return () => {
    for (const [j, rest] of body) {
      point.copy(rest).applyMatrix4(rider.rig[j]);
      if (bounds.distanceToPoint(point) >= minimum) continue;
      const verticalHits = [];
      for (const { triangle, bounds: faceBounds } of faces) {
        if (faceBounds.distanceToPoint(point) < minimum) {
          triangle.closestPointToPoint(point, closest);
          minimum = Math.min(minimum, point.distanceTo(closest));
        }
        if (point.x < faceBounds.min.x || point.x > faceBounds.max.x || point.z < faceBounds.min.z ||
            point.z > faceBounds.max.z || point.y > faceBounds.max.y) continue;
        if (ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, closest) &&
            verticalHits.every(y => Math.abs(y - closest.y) > 1e-6)) verticalHits.push(closest.y);
      }
      assert.equal(verticalHits.length % 2, 0, 'clothing vertex inside the seat mesh');
    }
    return minimum;
  };
}

test('skinned fingers and palm keep contact without cutting through grip or lever faces', t => {
  for (const id of [0, 1]) {
    const rider = createScooter(id, illumination(0).u);
    const mesh = rider.group.children.find(piece => piece.material.uniforms.digitRig);
    const bar = rider.group.getObjectByName('Steering and grips');
    const event = scooterCourse.events.find(event => event.id === id && event.at === (id ? 113 : 82));
    try {
      for (const i of [0, 1]) {
        const [grip, lever] = gripSurfaces(bar, i);
        const { vertices, triangles, skin } = skinSurface(mesh, 4 + 6*i);
        const times = Array.from({ length: 122 }, (_, sec) => sec);
        for (let sample = -48; sample <= 204; sample++) times.push(event.at + sample/60);
        let gripMin = Infinity, gripMax = -Infinity, leverMin = Infinity;
        let probes = 0;
        function check(time, steer) {
          const state = scooterCourse.pose(id, time, -2.41*time, time, {});
          if (steer != null) state.steer = steer;
          rider.pose(state, time);
          rider.group.updateMatrixWorld(true);
          skin(bar);
          assert(!triangles.some(face => crossesSurface(face, grip, -.002)), `grip penetration at ${id}/${i}/${time}`);
          assert(!triangles.some(face => crossesSurface(face, lever, 0)), `lever intersection at ${id}/${i}/${time}`);
          assert([...vertices.values()].filter(({point}) =>
            grip.every(face => face.distanceToPoint(point) <= .0025)).length >= 4, 'grip contact patch');
          probes++;
          // The hand is fixed in the steering frame. Record signed gaps at
          // distinct poses, while testing the limits above on every sample.
          if (steer != null || probes % 16 === 1) {
            const gap = surfaceGap(triangles, grip);
            gripMin = Math.min(gripMin, gap);
            gripMax = Math.max(gripMax, gap);
            leverMin = Math.min(leverMin, surfaceGap(triangles, lever));
          }
        }
        for (const time of times) check(time);
        for (const time of [event.at - .3, (event.at + event.land)/2, event.land + .17]) {
          for (const steer of [-.23, .23]) check(time, steer);
        }
        t.diagnostic(JSON.stringify({ id, hand: i, probes, triangles: triangles.length, gripMin, gripMax, leverMin }));
      }
    } finally {
      rider.dispose();
    }
  }
});

test('both riders preload, extend and absorb the landing with fixed bone lengths and supported feet', t => {
  const point = (rider, j) => vector().setFromMatrixPosition(rider.rig[j]);
  const poses = [];
  for (const id of [0, 1]) {
    const rider = createScooter(id, illumination(0).u);
    const event = scooterCourse.events.find(event => event.id === id && event.at === (id ? 113 : 82));
    const pose = (time, ambient = time) => rider.pose(scooterCourse.pose(id, time, -2.41*time, ambient, {}), time);
    try {
      let wristMax = 0, armReserve = Infinity, seatGap = Infinity, steering = 0;
      const seatClearance = legClearance(rider);
      function checkJoints(time, steer) {
        const state = scooterCourse.pose(id, time, -2.41*time, time, {});
        steering = Math.max(steering, Math.abs(state.steer));
        if (steer != null) state.steer = steer;
        rider.pose(state, time);
        for (const j of [4, 10]) {
          const shoulder = point(rider, j), elbow = point(rider, j + 1), wrist = point(rider, j + 2);
          const hip = point(rider, j + 3), knee = point(rider, j + 4), foot = point(rider, j + 5);
          for (const [actual, expected] of [[shoulder.distanceTo(elbow), .32], [wrist.distanceTo(elbow), .264],
            [hip.distanceTo(knee), .448], [knee.distanceTo(foot), .434]]) {
            assert(Math.abs(actual - expected) < .00001, `bone length at ${id}/${time}`);
          }
          wristMax = Math.max(wristMax, MathUtils.radToDeg(wrist.clone().sub(elbow)
            .angleTo(down.clone().transformDirection(rider.rig[j + 2]))));
          armReserve = Math.min(armReserve, .584 - wrist.distanceTo(shoulder));
          const sole = new Vector3(0, -.084, .06).applyMatrix4(rider.rig[j + 5]);
          assert(Math.abs(sole.y - .369) < .00001 && Math.abs(sole.x) > .36 && Math.abs(sole.x) < .46);
        }
      }
      for (let frame = 0; frame <= 121 * 120; frame++) {
        const time = frame / 120;
        checkJoints(time);
        if (frame % 30 === 0 || (frame % 2 === 0 && Math.abs(time - event.at) < 1.8)) seatGap = seatClearance();
      }
      assert(wristMax < 39, `wrist bends ${wristMax}°`);
      const routeWristMax = wristMax;
      wristMax = 0;
      for (let sample = -96; sample <= 408; sample++) {
        for (const steer of [-.23, .23]) checkJoints(event.at + sample/120, steer);
      }
      assert(wristMax < 40, `wrist bends ${wristMax}° at full lock`);
      assert(armReserve > .015, `elbow reach allowance ${armReserve}`);
      assert(seatGap > .005, `clothing-to-seat clearance ${seatGap} m`);
      assert(steering > .18, 'the route reaches its tighter turns');

      const snapshots = [event.at - .9, event.at - .25, event.at + .23, event.land + .19, event.land + .85].map(time => {
        pose(time);
        return { pelvis: point(rider, 0), head: point(rider, 2), knee: point(rider, 8),
          facing: new Vector3(0, 0, 1).transformDirection(rider.rig[2]) };
      });
      const [cruise, loaded, airborne, landed, recovery] = snapshots;
      assert(cruise.pelvis.y - loaded.pelvis.y > .05, 'preload before the crest');
      assert(airborne.pelvis.y - loaded.pelvis.y > .13 && airborne.knee.distanceTo(loaded.knee) > .13, 'extension');
      assert(airborne.pelvis.y - landed.pelvis.y > .20 && airborne.head.y - landed.head.y > .18, 'landing compression');
      assert(recovery.pelvis.y - landed.pelvis.y > .12, 'recovery');
      const sample = event.at + .44;
      pose(sample);
      const rigAt = () => rider.rig.map(mat => mat.toArray());
      const inFlight = rigAt();
      pose(event.land + .3);
      pose(sample, sample + 9);
      assert.deepEqual(rigAt(), inFlight, 'rewind and pause at the same route time');
      poses.push(airborne);
      t.diagnostic(JSON.stringify({ id, routeWristMax, lockWristMax: wristMax, armReserve, seatGap, steering,
        checkpoints: snapshots.map(({pelvis, head, knee}) => [pelvis.toArray(), head.toArray(), knee.toArray()]) }));
    } finally {
      rider.dispose();
    }
  }
  assert(poses[0].facing.angleTo(poses[1].facing) > .1, 'distinct gaze in flight');
});
