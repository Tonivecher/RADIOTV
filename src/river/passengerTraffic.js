import { MathUtils } from 'three';

const smooth = (x) => MathUtils.smootherstep(x, 0, 1);
const angle = (x) => Math.atan2(Math.sin(x), Math.cos(x));

// This strip runs between the funnel and the rail on both sides.
export function lateralRoom(route, x, z) {
  if (route.y !== 18.35) return 0;
  return smooth((x - 7.5) / 1.15) * smooth((15.9 - x) / 1.2) * smooth((Math.abs(z) - 5.40) / 0.53);
}

export function noticeTraffic(person, agents, now) {
  const { p, route, yaw } = person;
  if (route.stairs) return;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  let front = null, rear = null, frontGap = 2.45, rearGap = 1.9;
  let crowded = false;
  for (const other of agents) {
    if (other === person || other.route !== route) continue;
    const x = other.p.x - p.x, z = other.p.z - p.z;
    const lateral = dz * x - dx * z;
    const gap = dx * x + dz * z;
    if (Math.abs(lateral) > 0.72) continue;
    if (Math.abs(gap) < 0.95 && Math.abs(lateral) > 0.27) crowded = true;
    if (gap > 0 && gap < frontGap) {
      front = other;
      frontGap = gap;
    }
    if (gap < 0 && -gap < rearGap && Math.cos(other.yaw - yaw) > 0.75) {
      rear = other;
      rearGap = -gap;
    }
  }
  const room = !crowded && lateralRoom(route, p.x, p.z) > 0;
  const pace = person.actual ?? person.speed;
  const relativeSpeed = front ? pace - (front.actual ?? front.speed) * Math.cos(front.yaw - yaw) : 0;
  const predicted = frontGap - 0.68 * Math.max(0, relativeSpeed);
  const pressure = front && pace > 0.24 && (predicted < 1.52 || frontGap < 1.19);
  const tailed = rear && pace > 0.34 && rearGap < 1.63;
  const neighbour = pressure ? front : tailed ? rear : null;
  const following = !!pressure;
  const traffic = person.traffic;
  if (neighbour !== traffic.seen) {
    traffic.seen = neighbour;
    traffic.seenAt = now;
  }
  const encounter = traffic.encounter;
  if (encounter && now >= encounter.end) {
    traffic.encounter = null;
    traffic.ready = now + 2.7 + 3.2 * person.gait;
  }
  if (!traffic.encounter && !person.meeting && neighbour && now >= traffic.ready &&
      now - traffic.seenAt >= person.reaction) {
    traffic.encounter = { neighbour, following, start: now, end: now + 2.65 + 1.0 * person.gait };
  }
  traffic.brake = traffic.glance = traffic.bias = traffic.lane = 0;
  const active = traffic.encounter;
  if (!active || person.meeting) return;
  const age = now - active.start, left = active.end - now;
  const amount = smooth(age / 0.69) * smooth(left / 1.06);
  const other = active.neighbour.p;
  const range = Math.hypot(other.x - p.x, other.z - p.z);
  const interest = amount * (1 - smooth((range - 2.0) / 1.05));
  const bearing = angle(Math.atan2(other.x - p.x, other.z - p.z) - yaw);
  const inward = Math.sign(p.z * dx) || 1;
  traffic.glance = interest * (active.following
    ? MathUtils.clamp(bearing + 0.27 * inward, -0.5, 0.5) : inward * (0.50 + 0.17 * person.gait));
  const turn = route.y === 12.13 ? 0.032 : active.following ? 0.12 : 0.17;
  traffic.bias = interest * turn * inward;
  // Give way in single file. Where the walkway broadens the rear guest
  // can also use its inner edge, leaving room before the next bend.
  if (active.following && route.y === 18.35) {
    traffic.brake = amount * (0.44 + 0.22 * person.gait);
    traffic.lane = room ? 0.30 * amount : 0;
  } else if (active.following && (route.y === 12.13 || route.y === 15.37)) {
    traffic.brake = amount * (0.20 + 0.14 * person.gait);
  }
}
