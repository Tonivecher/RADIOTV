import { MathUtils, Vector3 } from 'three';
import { passengerRoutes, stair, stairGrade } from './passengerRoutes.js';

const hz = 24;
const dt = 1 / hz;
const channels = 12;
const arrival = 0.0001;
const rampIn = 19.5; // Each voyage starts walking before the liner enters the shot.
const headway = 0.79;
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = MathUtils.clamp;
const lerp = MathUtils.lerp;
const approach = (a, b, delta) => a + clamp(b - a, -delta, delta);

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

export function passengerWalk(period) {
  const agents = [];
  for (const route of passengerRoutes) {
    for (let i = 0; i < route.count; i++) {
      const id = agents.length;
      const random = makeRandom(5197 + id * 9709);
      let offset = route.ring.length * (i + 0.16 + 0.16 * random()) / route.count;
      let edge = 0;
      while (offset >= route.edges[edge].length) offset -= route.edges[edge++].length;
      const { to, length, start, path } = route.edges[edge];
      const p = path.sample(start + offset, new Vector3());
      const f = path.sample(start + Math.min(length, offset + 0.1), new Vector3());
      const yaw = Math.atan2(f.x - p.x, f.z - p.z);
      const narrow = route.y === 12.13;
      const style = (id * 3 + Math.floor(id / 7)) % 7;
      agents.push({
        id, style, route, random, edge, offset, p, yaw, look: 0,
        scale: (narrow ? 0.885 : 0.94) + random() * 0.066,
        cruise: 0.94 + random() * 0.38, stride: 0.52 + random() * 0.115,
        speed: 0.72 + 0.2 * random(), pace: 0.26 + random() * 1.7,
        goal: -1, plan: [], stop: 0, distance: 0, yielding: false, nextNode: to,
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
  let frame = -1;
  const forecast = new Vector3(), nose = new Vector3(), candidate = new Vector3();

  function ahead(person, d, out) {
    const { edges } = person.route;
    let e = edges[person.edge], x = person.offset + d;
    for (const next of person.plan) {
      if (x <= e.length) break;
      x -= e.length;
      e = edges[next];
    }
    return e.path.sample(e.start + Math.min(x, e.length), out);
  }

  function tick(person, now) {
    const { route, p, random } = person;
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
    const onStairs = route.stairs ? Math.exp(-(((p.x + 37.63) / 2.40) ** 8)) : 0;
    const bend = 1 - 0.41 * clamp(Math.abs(anticipation), 0, 1);
    let speed = lerp(person.cruise, 0.37 + 0.05 * (person.id % 2), onStairs) * bend;
    const destination = person.plan.length ? Infinity : e.length - person.offset;
    speed = Math.min(speed, Math.sqrt(2 * 1.12 * destination));
    person.yielding = false;
    const dx = Math.sin(ideal), dz = Math.cos(ideal);
    for (const other of agents) {
      if (other === person || other.route !== route) continue;
      const x = other.p.x - p.x, z = other.p.z - p.z;
      const gap = x * dx + z * dz;
      if (gap <= 0 || gap > 2.55 || Math.abs(dz * x - dx * z) > 0.76) continue;
      const traffic = Math.max(0, other.speed * Math.cos(other.yaw - ideal));
      const cap = Math.max(0, traffic + 1.35 * (gap - headway));
      if (cap < speed) person.yielding = true;
      speed = Math.min(speed, cap);
    }
    person.speed = approach(person.speed, speed, dt * (person.speed > speed ? 1.85 : 1.15));
    let advance = Math.min(person.speed * dt, destination);
    ahead(person, advance, candidate);
    // The following margin is for braking. This second check protects the
    // merge even when two people approach it from different edges.
    for (const other of agents) {
      if (other === person || other.route !== route) continue;
      if (candidate.distanceToSquared(other.p) < 0.68 ** 2 &&
          candidate.distanceToSquared(other.p) < p.distanceToSquared(other.p)) {
        advance = 0;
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
    person.pace += advance / lerp(person.stride, stair.run, onStairs);
    if (!person.stop && !person.plan.length && e.length - person.offset <= arrival) {
      person.stop = now + 0.42 + 1.9 * random() ** 2;
      person.speed = 0;
    }
    e.path.sample(e.start + person.offset, p);
    person.yaw += clamp(angle(ideal - person.yaw) * dt * 10, -2.55 * dt, 2.55 * dt);
    const scan = (person.stop ? 0.34 : 0.10) * Math.sin(now * (0.77 + 0.023 * person.id) + person.id * 2.19);
    person.look = approach(person.look, clamp(anticipation * 0.69 + scan, -0.75, 0.75), dt * 1.75);
    person.actual = advance / dt;
  }

  function fill(time) {
    const last = Math.min(Math.ceil((period + 4.1) * hz), Math.ceil(hz * time));
    while (frame < last) {
      frame++;
      const now = frame * dt;
      const base = frame * channels;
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
      }
    }
  }
  function sample(agent, t, out) {
    const i = Math.floor(t * hz), f = t * hz - i;
    const a = i * channels, b = Math.min(i + 1, frame) * channels;
    const data = agent.frames;
    out.x = lerp(data[a], data[b], f);
    out.y = lerp(data[a + 1], data[b + 1], f);
    out.z = lerp(data[a + 2], data[b + 2], f);
    out.yaw = lerp(data[a + 3], data[b + 3], f);
    out.look = lerp(data[a + 4], data[b + 4], f);
    out.speed = lerp(data[a + 5], data[b + 5], f);
    out.pace = lerp(data[a + 6], data[b + 6], f);
    out.edge = data[a + 7];
    out.goal = data[a + 8];
    out.wait = !!data[a + 9];
    out.yielding = !!data[a + 10];
    out.distance = lerp(data[a + 11], data[b + 11], f);
    return out;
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
      const { frames } = agent;
      let low = 0, high = Math.min(frame, Math.floor((time + 3.95) * hz));
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (frames[mid * channels + 6] < phase) low = mid + 1;
        else high = mid;
      }
      const a = frames[Math.max(0, low - 1) * channels + 6];
      const b = frames[low * channels + 6];
      const t = (low - (b > a ? clamp((b - phase) / (b - a), 0, 1) : 0)) * dt;
      return sample(agent, t, out);
    },
  };
}
