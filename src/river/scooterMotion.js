const tau = 2 * Math.PI;
const gravity = 9.81;
const arcSteps = 512;
export const wakeLife = 4.25;
export const scooterShots = [
  { id: 0, at: 82, inStart: 76.4, inEnd: 80.35, outStart: 84.4, outEnd: 90.75 },
  { id: 1, at: 113, inStart: 105.05, inEnd: 111.68, outStart: 115.3, outEnd: 120.95 },
];

const wrap = (x) => x - Math.floor(x);
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
export function easeScooter(x) {
  const u = clamp(x, 0, 1);
  return u ** 3 * (10 + u * (-15 + 6 * u));
}

// Clockwise laps in the liner frame. The flatter stretches keep both
// boats outside the liner's beam and inside the ferry's traffic lane.
function circuit(id, angle, point) {
  const sine = Math.sin(angle);
  const beam = Math.tanh(2.75 * sine) / Math.tanh(2.75);
  point.x = -4 + (58 + 3 * id) * Math.cos(angle);
  const inner = 13.8 + 3.4 * id, outer = 15.6 + 6.7 * id;
  point.z = (inner + (outer - inner) * easeScooter((sine + .68) / 1.36)) * beam;
  return point;
}

function trackFor(id, round, at, period) {
  const arcs = new Float64Array(arcSteps + 1);
  const p = {}, q = {}, r = {};
  for (let i = 1; i <= arcSteps; i++) {
    circuit(id, (i - 1) * tau / arcSteps, p);
    circuit(id, i * tau / arcSteps, q);
    circuit(id, (i + 1) * tau / arcSteps, r);
    const dx = q.x - p.x, dz = q.z - p.z, ex = r.x - q.x, ez = r.z - q.z;
    const length = Math.hypot(dx, dz);
    const curvature = Math.abs(dx * ez - dz * ex) / (length * Math.hypot(ex, ez) * Math.hypot(dx + ex, dz + ez) * .5);
    arcs[i] = arcs[i - 1] + length * Math.sqrt(1 + 29 * curvature);
  }
  const length = arcs[arcSteps];
  const target = arcs[Math.round((id ? 0.787 : 0.806) * arcSteps)] / length;
  function point(time, out) {
    const lapTime = time - Math.round(time / period) * period;
    // Both boats have already rounded the stern when the dolphins surface.
    // Start the brief before the shot, then ease back into the regular lap.
    const pass = 5 * easeScooter((lapTime + 24) / 17) *
      (1 - easeScooter((lapTime - 10) / 29));
    const phase = (time + pass - at) / round;
    const fraction = wrap(target + phase + 0.029 * Math.sin(tau * phase));
    const distance = fraction * length;
    let lo = 0, hi = arcSteps;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (arcs[mid] > distance) hi = mid;
      else lo = mid;
    }
    const segment = (distance - arcs[lo]) / (arcs[hi] - arcs[lo]);
    return circuit(id, (lo + segment) * tau / arcSteps, out);
  }
  return point;
}

// The same packet is evaluated in the water vertex shader and at the keel.
// Orthogonal Gaussian envelopes localize the crest, with a trough behind it.
export const scooterCrestProfile = `
  float skiProfile(float q){
    float trough=(q+1.6)/1.45;
    return exp(-.5*q*q)-.30*exp(-.5*trough*trough);
  }
  vec3 skiCrest(vec2 p, vec4 crest, vec2 heading){
    vec2 delta=p-crest.xy;
    vec2 side=vec2(-heading.y,heading.x);
    float q=dot(delta,heading)/crest.w;
    float cross=dot(delta,side)/4.3;
    float envelope=crest.z*exp(-.5*cross*cross);
    float h=envelope*skiProfile(q);
    float trough=(q+1.6)/1.45;
    float slope=envelope*(-q*exp(-.5*q*q)+.30*trough/1.45*
      exp(-.5*trough*trough))/crest.w;
    return vec3(h,heading*slope-side*h*cross/4.3);
  }
`;

export function crestHeight(x, z, crest) {
  const dx = x - crest.x, dz = z - crest.z;
  const q = (dx * crest.nx + dz * crest.nz) / crest.width;
  const cross = (-dx * crest.nz + dz * crest.nx) / 4.3;
  return crest.height * Math.exp(-0.5 * cross ** 2) *
    (Math.exp(-0.5 * q ** 2) - 0.30 * Math.exp(-0.5 * ((q + 1.6) / 1.45) ** 2));
}

const swells = [[0.396, 0.192, 2.078, 0.033], [0.589, -0.416, 2.66, 0.016], [-0.363, 0.973, 3.192, 0.009]];
export const swellPhase = `
  vec3 kx=vec3(${swells.map(w => w[0]).join(',')}),kz=vec3(${swells.map(w => w[1]).join(',')});
  vec3 phase=world.x*kx+world.y*kz-time*vec3(${swells.map(w => w[2]).join(',')});
  vec3 amp=vec3(${swells.map(w => w[3]).join(',')});
`;
export function backgroundSwell(x, z, ambient) {
  let height = 0;
  for (const [kx, kz, omega, amplitude] of swells)
    height += amplitude * Math.sin(kx * x + kz * z - omega * ambient);
  return height;
}

export function createScooterCourse(period, shipSpeed, lane) {
  const round = period / 12;
  const tracks = scooterShots.map(({ id, at }) => trackFor(id, round, at, period));
  const before = {}, after = {}, farBefore = {}, farAfter = {};
  function airPath(cue, time, out, weight) {
    const age = time - cue.at;
    out.x += weight * (cue.x + (cue.vx + shipSpeed) * age - out.x);
    out.z += weight * (cue.z - lane + cue.vz * age - out.z);
  }
  function position(id, time, out, cue) {
    tracks[id](time, out);
    if (cue && time >= cue.at && time < cue.land + 1.32)
      airPath(cue, time, out, 1 - easeScooter((time - cue.land) / 1.32));
    return out;
  }
  function heading(id, time, out, cue) {
    position(id, time, out, cue);
    position(id, time - 0.035, before, cue);
    position(id, time + 0.035, after, cue);
    out.vx = (after.x - before.x) / 0.07 - shipSpeed;
    out.vz = (after.z - before.z) / 0.07;
    out.speed = Math.hypot(out.vx, out.vz);
    out.nx = out.vx / out.speed;
    out.nz = out.vz / out.speed;
    out.yaw = Math.atan2(out.nx, out.nz);
    position(id, time - 0.17, farBefore, cue);
    position(id, time + 0.17, farAfter, cue);
    const ax = (farAfter.x + farBefore.x - 2 * out.x) / 0.17 ** 2;
    const az = (farAfter.z + farBefore.z - 2 * out.z) / 0.17 ** 2;
    out.turn = ax * out.nz - az * out.nx;
    out.z += lane;
    return out;
  }

  function crest(cue, time, shipX, out) {
    const age = time - cue.at;
    const travel = 1.55 - 3.1 * age;
    out.x = shipX + shipSpeed * age + cue.x + cue.nx * travel;
    out.z = cue.z + cue.nz * travel;
    out.nx = cue.nx;
    out.nz = cue.nz;
    out.width = 2.58;
    out.height = cue.amplitude * easeScooter((age + 2.1) / 0.95) * (1 - easeScooter((age - 0.86) / 2.25));
    return out;
  }

  const wave = {}, boat = {};
  function packetHeight(cue, time, airborne = false) {
    position(cue.id, time, boat, cue);
    if (airborne) airPath(cue, time, boat, 1);
    return crestHeight(boat.x, boat.z + lane, crest(cue, time, 0, wave));
  }
  const events = scooterShots.flatMap(({ id, at }) => {
    return [-3, -2, -1, 0].map((lap) => {
      const time = at + round * lap;
      const p = heading(id, time, {});
      const cue = { id, at: time, x: p.x, z: p.z, nx: p.nx, nz: p.nz, vx: p.vx, vz: p.vz, amplitude: id ? 1.02 : 0.94 };
      const start = packetHeight(cue, time);
      const verticalSpeed = (packetHeight(cue, time + 0.002) - packetHeight(cue, time - 0.002)) / 0.004;
      let low = 0.12, high = 1.8;
      for (let i = 0; i < 24; i++) {
        const age = (low + high) / 2;
        const arc = start + age * (verticalSpeed - 0.5 * gravity * age);
        if (arc > packetHeight(cue, time + age, true)) low = age;
        else high = age;
      }
      return { ...cue, start, verticalSpeed, land: time + (low + high) / 2 };
    }).filter(({ at }) => at > 16 && (at < 69 || at > 74));
  }).sort((a, b) => a.at - b.at);
  const cuesByBoat = tracks.map((_, id) => events.filter(cue => cue.id === id));
  function activeEvent(id, time) {
    return cuesByBoat[id].find(cue => time >= cue.at - 2.1 && time < cue.at + 3.11);
  }
  function contact(id, time, shipX, out) {
    const event = activeEvent(id, time);
    heading(id, time, out, event);
    out.x += shipX;
    out.air = !!event && time >= event.at && time < event.land;
    out.impact = event && time >= event.land ? time - event.land : Infinity;
    return out;
  }
  function pose(id, time, shipX, ambient, out) {
    contact(id, time, shipX, out);
    let waveY = 0;
    let launchPitch = 0;
    const cue = activeEvent(id, time);
    out.takeoffTime = cue ? time - cue.at : Infinity;
    out.flightTime = cue ? cue.land - cue.at : 0;
    if (cue) {
      const age = time - cue.at;
      const base = packetHeight(cue, time);
      const waveVelocity = (packetHeight(cue, time + 0.02) - packetHeight(cue, time - 0.02)) / 0.04;
      const bank = Math.atan2(waveVelocity, out.speed + 3.1) * 0.74;
      waveY = base;
      launchPitch = bank;
      if (out.air) {
        waveY = cue.start + age * (cue.verticalSpeed - 0.5 * gravity * age);
        const trim = Math.atan2(cue.verticalSpeed - gravity * age, out.speed) * 0.71;
        launchPitch = trim + (Math.atan2(cue.verticalSpeed, out.speed + 3.1) * 0.74 -
          Math.atan2(cue.verticalSpeed, out.speed) * 0.71) * (1 - easeScooter(age / 0.21));
      } else if (out.impact < 0.68) {
        const impactPitch = Math.atan2(cue.verticalSpeed - gravity * (cue.land - cue.at), out.speed) * 0.71;
        launchPitch += (impactPitch - bank) * (1 - easeScooter(out.impact / 0.21));
        waveY -= 0.16 * Math.sin(Math.PI * easeScooter(out.impact / 0.61));
      }
    }
    const texture = Math.sin(time * 9.1 + id * 1.8);
    out.surface = backgroundSwell(out.x, out.z, ambient);
    for (const event of events) {
      if (event.id !== id && time > event.at - 2.1 && time < event.at + 3.11) {
        out.surface += crestHeight(out.x, out.z, crest(event, time, shipX, wave));
      }
    }
    out.water = out.surface + (cue ? packetHeight(cue, time) : 0);
    out.height = out.surface + waveY + 0.075 + texture * 0.013;
    out.pitch = 0.083 + launchPitch + 0.018 * texture;
    out.roll = -0.56 * Math.atan(out.turn / gravity) + 0.025 * Math.sin(time * 3.9 + id);
    out.steer = clamp(out.turn * 0.025, -0.23, 0.23);
    return out;
  }
  return { heading, contact, crest, pose, events, shipSpeed, round };
}
