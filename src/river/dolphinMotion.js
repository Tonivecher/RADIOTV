import { Euler, Matrix4 } from 'three';
import { backgroundSwell } from './scooterMotion.js';
import { voyagePeriod } from './voyage.js';

// Each cue is a crossing in the liner's frame. Metres from the hull centre,
// horizontal velocity through the water, height of the centre of mass, scale.
export const breaches = [
  { at: 1.5, x: 29, z: 23, vx: -5.8, vz: 3.5, height: 1.65, scale: 1 },
  { at: 1.94, x: 35, z: 19, vx: -6, vz: 3.8, height: 1.24, scale: 0.87 },
  { at: 4.86, x: 21, z: 16.95, vx: -5.6, vz: 3.65, height: 1.38, scale: 0.91 },
  { at: 5.2, x: 26.7, z: 15.4, vx: -5.7, vz: 3.55, height: 1.84, scale: 1 },
  { at: 8.3, x: 19, z: 16.4, vx: -4.5, vz: 5.1, height: 1.55, scale: 0.96 },
  { at: 70.7, x: 18, z: -15.6, vx: -4.6, vz: -4, height: 1.64, scale: 1 },
  { at: 72.35, x: 40, z: -15.1, vx: -5.1, vz: -4.2, height: 1.46, scale: 0.9 },
];

const gravity = 9.81;
export const trailLifetime = 2.4;

export function jumpPose(cue, age) {
  const speed = Math.hypot(cue.vx, cue.vz);
  const phase = 9 * age + cue.at;
  const stroke = Math.min(1, age * age * 3);
  return {
    y: cue.height - gravity * age * age * 0.5,
    pitch: Math.atan2(-gravity * age, speed),
    yaw: Math.atan2(-cue.vz, cue.vx),
    roll: 0.19 * Math.sin(cue.at * 4 + age * 2.4),
    bend: 0.105 + 0.046 * Math.cos(3.7 * age) + 0.052 * age,
    kick: (0.044 + 0.16 * stroke) * Math.sin(phase),
    fluke: (0.16 + 0.31 * stroke) * Math.sin(phase - 1.2),
  };
}

// The rail clock cues the take. Once airborne, a dolphin and its spray have
// their own inertia even if the viewer stops the train halfway through a dive.
export function crossing(cue) {
  const flight = Math.sqrt((2 * cue.height) / gravity);
  const hits = [-flight, flight].map((dt) => ({ dt }));
  let lap, apex, worldX, z;
  return function sample(route, time, liner, origin) {
    const pass = Math.round((route - cue.at) / voyagePeriod);
    const phase = route - (pass * voyagePeriod + cue.at);
    if (lap !== pass && phase >= -1 && phase < flight + trailLifetime) {
      lap = pass;
      apex = time - phase;
      // voyage.js moves the liner 192.8 m over the 80 s rail hold. Capture
      // the world anchor once, including when seeking straight into a take.
      worldX = origin + liner.x + cue.x - liner.z * 2.41 * phase;
      z = liner.y + cue.z;
    }
    if (lap !== pass) return null;
    const age = time - apex;
    if (age < -1 || age > flight + trailLifetime) return null;
    const x = worldX - origin;
    for (const hit of hits) {
      hit.x = x + hit.dt * cue.vx;
      hit.z = z + hit.dt * cue.vz;
      // The rostrum breaks the surface before the centre of mass does.
      hit.age = age - hit.dt + (hit.dt > 0 ? 0.23 : 0.14);
    }
    const pose = Math.abs(age) < flight + 0.36 ? jumpPose(cue, age) : null;
    return { x: x + age * cue.vx, z: z + age * cue.vz, pose, hits, age, apex, worldX, anchorZ: z };
  };
}

// Keep the contact probes on the actual mesh. These sets mark the shoulder
// (including its pectorals) and the outboard parts of both flukes.
export function dolphinContactProbes(geometry) {
  const regions = [[], [], []];
  const vertices = geometry.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    const tail = Math.max(0, -.13 - x), tip = Math.max(0, -1.29 - x);
    const vertex = { x, y, z, tail, tip };
    regions[0].push(vertex);
    if (x >= .14 && x <= .90) regions[1].push(vertex);
    if (x < -1.32 && Math.abs(z) >= .22) regions[2].push(vertex);
  }
  return regions;
}

export function dolphinWaterline(cue, probes) {
  const orientation = new Euler(0, 0, 0, 'YZX');
  const rotation = new Matrix4();
  const surfacePoint = { x: 0, z: 0, height: 0 };
  const phases = [false, true].map((entry) => probes.map((vertices, part) => ({
    entry, vertices, latest: !entry && part === 2, flat: 0, contact: { age: Infinity },
  })));
  const flight = Math.sqrt((2 * cue.height) / gravity);
  const limit = Math.min(1, flight + .36);
  let apex, anchorX, anchorZ, cameraX, cameraZ, previousAge;

  function clearance(phase, age, flat) {
    const { y, pitch, yaw, roll, bend, kick, fluke } = jumpPose(cue, age);
    const m = rotation.makeRotationFromEuler(orientation.set(roll, yaw, pitch)).elements;
    const baseX = anchorX + age * cue.vx, baseZ = anchorZ + age * cue.vz;
    const time = apex + age;
    const lowest = phase.entry || phase.latest;
    let closest = lowest ? Infinity : -Infinity;
    for (const v of phase.vertices) {
      // Mirror dolphinMaterial's flex and the mesh's YZX transform.
      const bendY = -bend * v.x * v.x + kick * v.tail * v.tail + fluke * v.tip * v.tip;
      const slope = -2 * (bend * v.x + kick * v.tail + fluke * v.tip);
      const normalY = v.y / Math.sqrt(1 + slope * slope);
      const x = cue.scale * (v.x - slope * normalY);
      const localY = cue.scale * (bendY + normalY), z = cue.scale * v.z;
      const dy = y + m[1] * x + m[5] * localY + m[9] * z;
      // The three waves have at most 5.8 cm combined amplitude.
      if (lowest ? dy - .058 > closest : dy + .058 < closest) continue;
      const xx = baseX + m[0] * x + m[4] * localY + m[8] * z;
      const zz = baseZ + m[2] * x + m[6] * localY + m[10] * z;
      let height = 0;
      if (!flat) {
        const d = Math.min(1, Math.max(0, (Math.hypot(xx - cameraX, zz - cameraZ) - 54) / 50));
        height = backgroundSwell(xx, zz, time) * (1 - d * d * (3 - 2 * d));
      }
      const gap = dy - height;
      if (lowest ? gap < closest : gap > closest) {
        closest = gap;
        surfacePoint.x = xx;
        surfacePoint.z = zz;
        surfacePoint.height = height;
      }
    }
    return closest;
  }

  function solve(phase, lo, hi, flat) {
    // When seeking, find the same subframe zero as during contiguous playback.
    for (let i = 0; i < 13; i++) {
      const t = (lo + hi) * .5;
      if ((clearance(phase, t, flat) > 0) === phase.entry) lo = t;
      else hi = t;
    }
    const age = (lo + hi) * .5;
    clearance(phase, age, flat);
    return age;
  }

  // Flat-water roots give each contact a short search window. They only
  // depend on the cue and keep mesh scans out of the rest of the voyage.
  apex = anchorX = anchorZ = 0;
  for (const phasesByPart of phases) {
    for (const phase of phasesByPart)
      phase.flat = solve(phase, phase.entry ? 0 : -limit, phase.entry ? limit : 0, true);
  }
  apex = undefined;

  const contacts = phases.map(group => group.map(phase => phase.contact));
  return function sample(state, camera, origin) {
    if (state.apex !== apex || state.worldX !== anchorX || state.anchorZ !== anchorZ || state.age < previousAge) {
      apex = state.apex;
      anchorX = state.worldX;
      anchorZ = state.anchorZ;
      for (const group of contacts)
        for (const contact of group) contact.age = Infinity;
    }
    previousAge = state.age;
    cameraX = camera.x + origin;
    cameraZ = camera.z;
    for (const phasesByPart of phases) {
      for (const phase of phasesByPart) {
        const lo = Math.max(-limit, phase.flat - .06);
        if (phase.contact.age !== Infinity || state.age < lo) continue;
        // Test the current pose before bisecting. A frame ahead of contact
        // does one scan and cannot latch a root from a future camera position.
        const end = Math.min(state.age, phase.flat + .06, limit);
        if ((clearance(phase, end, false) > 0) === phase.entry) continue;
        const age = solve(phase, lo, end, false);
        phase.contact.age = age;
        phase.contact.x = surfacePoint.x;
        phase.contact.z = surfacePoint.z;
        phase.contact.height = surfacePoint.height;
      }
    }
    return contacts;
  };
}
