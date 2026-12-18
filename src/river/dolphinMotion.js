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
    return { x: x + age * cue.vx, z: z + age * cue.vz, pose, hits };
  };
}
