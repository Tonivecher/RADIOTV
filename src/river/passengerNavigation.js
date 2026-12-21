import { MathUtils, Vector3 } from 'three';
import { boardingLookout, galleryRoute, passengerRoutes, stair, stairGrade } from './passengerRoutes.js';
import { promenadeMeetings, promenadeSignal } from './socialPromenade.js';
import { lateralRoom, noticeTraffic } from './passengerTraffic.js';

const hz = 24;
const dt = 1 / hz;
const channels = 20;
const arrival = 0.0001;
const rampIn = 19.5; // Each voyage starts walking before the liner enters the shot.
const headway = 0.79;
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = MathUtils.clamp;
const lerp = MathUtils.lerp;
const approach = (a, b, delta) => a + clamp(b - a, -delta, delta);
const smooth = (x) => MathUtils.smoothstep(x, 0, 1);

function tangent(before, after) {
  // At a pause or reversal the interpolation has a horizontal tangent.
  return before * after > 0 ? 2 * before * after / (before + after) : 0;
}
function interpolate(a, b, c, d, u) {
  const x = c - b;
  const m = tangent(b - a, x), n = tangent(x, d - c);
  return b + u * (m + u * (3 * x - 2 * m - n + u * (m + n - 2 * x)));
}

function makeRandom(seed) {
  return () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
}

function shortest(route, from, to, preference) {
  const best = [];
  const paths = [];
  const open = new Set([from]);
  best[from] = 0;
  paths[from] = [];
  while (open.size) {
    let first;
    for (const n of open) if (first === undefined || best[n] < best[first]) first = n;
    if (first === to) return paths[first];
    open.delete(first);
    for (const id of route.nodes[first].edges) {
      const edge = route.edges[id];
      const cost = best[first] + edge.length * preference[id];
      if (cost >= (best[edge.to] ?? Infinity)) continue;
      open.add(edge.to);
      best[edge.to] = cost;
      paths[edge.to] = [...paths[first], id];
    }
  }
  throw new Error('Unreachable passenger destination');
}

const galleryGuests = [
  // Costume, place around the loop, height multiplier, cruising speed, stride, pause.
  [0, 0.0820, 1.01, 1.13, 0.59, 0.75],
  [1, 0.3173, 0.97, 0.96, 0.54, 1.65],
  [5, 0.3769, 1.04, 1.01, 0.61, 0.86],
  [6, 0.4122, 0.98, 1.05, 0.55, 1.29],
  [3, 0.4505, 0.96, 1.10, 0.57, 1.06],
  [2, 0.7938, 1.02, 0.99, 0.56, 1.48],
];

export function passengerWalk(period, social = false, { boardingPause, foredeckId } = {}) {
  const agents = [];
  let nextId = 0;
  const routes = boardingPause ? [...passengerRoutes.slice(0, -1), boardingLookout] : passengerRoutes;
  for (const route of [...routes.slice(0, -2), galleryRoute, ...routes.slice(-2)]) {
    for (let i = 0; i < route.count; i++) {
      const gallery = route === galleryRoute ? galleryGuests[i] : null;
      const id = gallery ? 22 + i : nextId++;
      if (id === foredeckId) continue;
      const random = makeRandom(5197 + id * 9709);
      let offset = route.ring.length * (gallery?.[1] ?? (i + 0.16 + 0.16 * random()) / route.count);
      if (route === boardingLookout) offset = MathUtils.euclideanModulo(offset + 9.5, route.ring.length);
      let edge = 0;
      while (offset >= route.edges[edge].length) offset -= route.edges[edge++].length;
      const { to, length, start, path } = route.edges[edge];
      const p = path.sample(start + offset, new Vector3());
      const f = path.sample(start + Math.min(length, offset + 0.1), new Vector3());
      const yaw = Math.atan2(f.x - p.x, f.z - p.z);
      const narrow = route.y === 12.13;
      const style = route.y === 18.35 ? [2, 5, 3, 0][i] : (id * 3 + Math.floor(id / 7)) % 7;
      const temperament = makeRandom(48719 + id * 37217);
      const gait = temperament();
      const reaction = 0.16 + 0.39 * temperament();
      agents.push({
        id, style: gallery?.[0] ?? style, route, random, edge, offset, p, yaw, look: 0,
        scale: gallery?.[2] ?? (narrow ? 0.885 : 0.94) + random() * 0.066,
        cruise: gallery?.[3] ?? 0.94 + random() * 0.38,
        stride: gallery?.[4] ?? 0.52 + random() * 0.115,
        pause: gallery?.[5] ?? 1,
        speed: 0.72 + 0.2 * random(), pace: 0.26 + random() * 1.7,
        goal: -1, plan: [], stop: 0, distance: 0, yielding: false, nextNode: to,
        settling: null, blockedFor: 0, turn: 0, gait, reaction,
        toeOut: route.stairs || gallery ? 0.075 : 0.045 + 0.088 * gait,
        lane: 0, traffic: { ready: 0, seenAt: 0, brake: 0, glance: 0, bias: 0, lane: 0 },
        frames: new Float32Array((Math.ceil((period + 4.2) * hz) + 1) * channels),
      });
    }
  }
  function choose(agent, from) {
    const { route, random } = agent;
    const valid = route.nodes.flatMap((node, id) => node.stop && id !== from ? [id] : []);
    agent.goal = valid[Math.floor(random() * valid.length)];
    const preference = route.edges.map(() => 0.75 + 0.5 * random());
    agent.plan = shortest(route, from, agent.goal, preference);
  }
  // Start out on different sections of each promenade, already en route.
  for (const person of agents) choose(person, person.nextNode);
  const meet = social ? promenadeMeetings(agents, rampIn + 77) : null;
  let frame = -1;
  const forecast = new Vector3(), nose = new Vector3(), candidate = new Vector3();

  function position(route, lane, edge, offset, out) {
    edge.path.sample(edge.start + Math.min(offset, edge.length), out);
    out.z -= Math.sign(out.z) * lane * lateralRoom(route, out.x, out.z);
    return out;
  }

  function ahead(person, d, out) {
    const { edges } = person.route;
    let e = edges[person.edge], x = person.offset + d;
    for (const next of person.plan) {
      if (x <= e.length) break;
      x -= e.length;
      e = edges[next];
    }
    return position(person.route, person.lane, e, x, out);
  }

  function tick(person, now) {
    const { route, p, random, traffic } = person;
    const previousSpeed = person.actual ?? person.speed;
    if (person.stop && now >= person.stop) {
      choose(person, route.edges[person.edge].to);
      person.stop = 0;
    }
    if (!person.stop && person.offset >= route.edges[person.edge].length - arrival && person.plan.length) {
      person.edge = person.plan.shift();
      person.offset = 0;
    }
    let e = route.edges[person.edge];
    ahead(person, 0.35, nose);
    ahead(person, 1.05, forecast);
    const look = Math.hypot(forecast.x - p.x, forecast.z - p.z) > 0.01
      ? Math.atan2(forecast.x - p.x, forecast.z - p.z) : person.yaw;
    const ideal = Math.hypot(nose.x - p.x, nose.z - p.z) > 0.006
      ? Math.atan2(nose.x - p.x, nose.z - p.z) : person.yaw;
    const anticipation = angle(look - ideal);
    const signal = person.signal = social ? promenadeSignal(person, now) : null;
    const onStairs = route.stairs ? Math.exp(-(((p.x + 37.63) / 2.40) ** 8)) : 0;
    const bend = 1 - 0.41 * clamp(Math.abs(anticipation), 0, 1);
    let speed = lerp(person.cruise, 0.37 + 0.05 * (person.id % 2), onStairs) * bend;
    if (signal) speed = lerp(speed + 0.21 * signal.catchingUp, signal.pace, signal.weight);
    else speed *= 1 - traffic.brake;
    const destination = person.plan.length ? Infinity : e.length - person.offset;
    speed = Math.min(speed, Math.sqrt(2 * 1.12 * destination));
    person.yielding = traffic.brake > 0.04;
    const dx = Math.sin(ideal), dz = Math.cos(ideal);
    for (const other of agents) {
      if (other === person || other.route !== route) continue;
      const x = other.p.x - p.x, z = other.p.z - p.z;
      const gap = x * dx + z * dz;
      if (gap <= 0 || gap > 2.55 || Math.abs(dz * x - dx * z) > 0.76) continue;
      const forwardSpeed = Math.max(0, other.speed * Math.cos(other.yaw - ideal));
      const spacing = !signal && route.y === 18.35 ? headway + 0.14 + 0.09 * person.gait : headway;
      const cap = Math.max(0, forwardSpeed + 1.35 * (gap - spacing));
      if (cap < speed) person.yielding = true;
      speed = Math.min(speed, cap);
    }
    person.speed = approach(person.speed, speed, dt * (person.speed > speed ? 1.85 : 1.15));
    let advance = Math.min(person.speed * dt, destination);
    const previousLane = person.lane;
    // Rate limit from both directions without an abrupt lateral start.
    person.lane += (traffic.lane - person.lane) * (1 - Math.exp(-3.2 * dt)) * smooth(person.speed / 0.48);
    ahead(person, advance, candidate);
    // The following margin is for braking. This second check protects the
    // merge even when two people approach it from different edges.
    for (const other of agents) {
      if (other === person || other.route !== route) continue;
      if (candidate.distanceToSquared(other.p) < 0.68 ** 2 &&
          candidate.distanceToSquared(other.p) < p.distanceToSquared(other.p)) {
        advance = 0;
        person.lane = previousLane;
        person.yielding = true;
      }
    }
    person.offset += advance;
    if (person.offset >= e.length && person.plan.length) {
      person.offset -= e.length;
      person.edge = person.plan.shift();
      e = route.edges[person.edge];
    }
    person.distance += advance;
    const stepSpeed = Math.max(advance / dt, person.speed * 0.68);
    const step = person.stride * lerp(0.52, 0.89, smooth((stepSpeed - 0.26) / 0.76));
    person.pace += advance / lerp(step, stair.run, onStairs);
    // A traffic stop can happen halfway through swing. Finish only the
    // airborne step at the current position. Restart from its contact,
    // with the other shoe still on its original mark.
    if (advance < 0.00036) {
      person.blockedFor += dt;
      const fraction = person.pace - Math.floor(person.pace);
      if (!person.settling && person.blockedFor >= 2 * dt && fraction > (route.stairs ? 0.035 : 0.10) && fraction < 0.9998) {
        person.settling = { from: person.pace, to: Math.ceil(person.pace), start: now };
      }
      if (person.settling) {
        const { from, to, start } = person.settling;
        person.pace = lerp(from, to, smooth((now - start) / (0.25 + 0.13 * (to - from))));
      }
    } else {
      person.blockedFor = 0;
      person.settling = null;
    }
    if (!person.stop && !person.plan.length && e.length - person.offset <= arrival) {
      person.stop = now + (0.42 + 1.9 * random() ** 2) * person.pause;
      if (route === boardingLookout && e.to === 0) person.stop = Math.max(person.stop, boardingPause(now - rampIn) + rampIn);
      person.speed = 0;
    }
    position(route, person.lane, e, person.offset, p);
    person.yaw += clamp(angle(ideal - person.yaw) * dt * 10, -2.55 * dt, 2.55 * dt);
    const scan = (person.stop ? 0.34 : 0.10) * Math.sin(now * (0.77 + 0.023 * person.id) + person.id * 2.19);
    let glance = anticipation * 0.69 + scan;
    if (route === galleryRoute) {
      // The water is on the left around the loop, including at the stem.
      const watch = Math.max(smooth(Math.abs(p.z) / 5), smooth((p.x - 26) / 4));
      const interest = smooth(Math.sin(now * (0.35 + (person.id % 5) * 0.033) + person.id));
      glance -= watch * interest * (0.32 - 0.09 * smooth(person.speed));
      glance = clamp(glance, -0.32, 0.32);
    }
    glance += traffic.glance * (route === galleryRoute ? 0.57 : 1);
    glance = clamp(glance, -0.75, 0.75);
    person.look = approach(person.look, signal ? lerp(glance, signal.look, signal.weight) : glance, dt * 1.75);
    person.turn = approach(person.turn, signal ? signal.yaw * signal.weight : traffic.bias, dt * 2.2);
    person.actual = advance / dt;
    person.brake = approach(person.brake || 0,
      clamp((previousSpeed - person.actual) / (1.55 * dt), 0, 1), dt * 3.0);
  }

  function fill(time) {
    const last = Math.min(Math.ceil((period + 4.1) * hz), Math.ceil(hz * time));
    while (frame < last) {
      frame++;
      const now = frame * dt;
      const base = frame * channels;
      meet?.(now);
      if (frame) for (const person of agents) noticeTraffic(person, agents, now);
      for (const person of agents) {
        if (frame) tick(person, now);
        const { frames, p, route } = person;
        frames[base] = p.x;
        frames[base + 1] = route.stairs ? stairGrade(p.x) : route.y;
        frames[base + 2] = p.z;
        frames[base + 3] = person.yaw;
        frames[base + 4] = person.look;
        frames[base + 5] = person.actual ?? person.speed;
        frames[base + 6] = person.pace;
        frames[base + 7] = person.edge;
        frames[base + 8] = person.goal;
        frames[base + 9] = +!!person.stop;
        frames[base + 10] = +person.yielding;
        frames[base + 11] = person.distance;
        frames[base + 12] = person.turn || 0;
        frames[base + 13] = person.signal?.hand || 0;
        frames[base + 14] = person.signal?.nod || 0;
        frames[base + 15] = person.signal?.open || 0;
        frames[base + 16] = person.signal?.partner || 0;
        frames[base + 17] = person.signal?.size || 0;
        frames[base + 18] = person.brake || 0;
        frames[base + 19] = person.signal?.tuck || 0;
      }
    }
  }
  function sample(agent, t, out, contactOnly = false) {
    const i = Math.floor(t * hz), u = t * hz - i;
    const a = Math.max(0, i - 1) * channels;
    const b = i * channels, c = Math.min(i + 1, frame) * channels;
    const d = Math.min(i + 2, frame) * channels;
    const data = agent.frames;
    const curve = (j) => {
      // The gallery cast starts in motion. Use its first forward difference
      // at the origin of the interpolation table.
      const before = !i && agent.route === galleryRoute ? 2 * data[b + j] - data[c + j] : data[a + j];
      return interpolate(before, data[b + j], data[c + j], data[d + j], u);
    };
    const filtered = (j, radius, continuous = true) => {
      const weight = (radius + 1) ** 2;
      let a = 0, b = 0, c = 0, d = 0;
      for (let k = -radius; k <= radius; k++) {
        const mass = radius + 1 - Math.abs(k);
        const n = i + k;
        b += mass * data[clamp(n, 0, frame) * channels + j];
        c += mass * data[clamp(n + 1, 0, frame) * channels + j];
        if (continuous) {
          a += mass * data[clamp(n - 1, 0, frame) * channels + j];
          d += mass * data[clamp(n + 2, 0, frame) * channels + j];
        }
      }
      return (continuous ? interpolate(a, b, c, d, u) : lerp(b, c, u)) / weight;
    };
    out.x = curve(0);
    out.y = curve(1);
    out.z = curve(2);
    out.yaw = filtered(3, 2, false);
    if (contactOnly) return out;
    out.look = filtered(4, 3);
    out.speed = lerp(data[b + 5], data[c + 5], u);
    out.drive = filtered(5, 3);
    out.pace = curve(6);
    out.edge = data[b + 7];
    out.goal = data[b + 8];
    out.wait = !!data[b + 9];
    out.yielding = !!data[b + 10];
    out.distance = curve(11);
    out.turn = filtered(12, 3);
    out.hand = filtered(13, 5);
    out.nod = filtered(14, 2);
    out.open = filtered(15, 4);
    out.partner = data[b + 16];
    out.meetingSize = data[b + 17];
    out.brake = filtered(18, 5);
    out.gestureTuck = filtered(19, 3);
    return out;
  }

  function phaseTime(frames, phase, limit) {
    let low = 0, high = limit;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (frames[mid * channels + 6] < phase) low = mid + 1;
      else high = mid;
    }
    const a = frames[Math.max(0, low - 1) * channels + 6];
    const b = frames[low * channels + 6];
    return (low - (b > a ? clamp((b - phase) / (b - a), 0, 1) : 0)) * dt;
  }
  return {
    agents,
    at(sceneTime) {
      const time = MathUtils.euclideanModulo(sceneTime + rampIn, period);
      // A contact during swing can be planned against a future fixed step.
      fill(time + 4);
      return time;
    },
    sample,
    contact(agent, phase, time, out) {
      const { frames, route } = agent;
      const limit = Math.min(frame, Math.floor((time + 3.95) * hz));
      const landing = phaseTime(frames, phase - (route.stairs ? 0.44 : 0.63), limit);
      const mark = phaseTime(frames, phase, limit);
      // A late restart must not pull a planted shoe toward the next goal.
      return sample(agent, Math.min(mark, landing + 0.76), out, true);
    },
  };
}
