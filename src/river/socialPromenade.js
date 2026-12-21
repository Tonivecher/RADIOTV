import { MathUtils } from 'three';

export const smooth = (x) => MathUtils.smoothstep(x, 0, 1);
const window = (t, from, to, ramp) => MathUtils.smootherstep(t, from, from + ramp) * (1 - MathUtils.smootherstep(t, to - ramp, to));

// Consecutive speakers leave a beat for the listener to react. The second
// greeting is shorter, and quiet guests answer with a nod and a lower hand.
export function conversation(t, order, count, character) {
  const greetAt = order === 0 ? 0.62 : 1.65 + 0.67 * (order - 1);
  const greet = window(t, greetAt, greetAt + 1.22, 0.47);
  const speakAt = 2.82 + 0.46 * (count - 2) + 1.25 * order;
  const speak = window(t, speakAt, speakAt + 1.19, 0.43);
  const nod = window(t, speakAt - 0.47, speakAt + 0.05, 0.22);
  return {
    hand: (greet * (order === 0 ? 1 : 0.74) + speak * (0.32 + character * 0.30)) *
      (0.94 + 0.06 * Math.sin(t * 8.6 + character)),
    nod: 0.16 * nod + 0.055 * speak * Math.sin(t * 11),
    open: greet * 0.84 + speak * 0.52,
  };
}

function together(front, rear, range = 2.45) {
  const gap = Math.sign(Math.sin(rear.yaw)) * (front.p.x - rear.p.x);
  return gap > 0.72 && gap < range && Math.abs(front.p.z - rear.p.z) < 0.32 &&
    Math.cos(front.yaw - rear.yaw) > 0.93;
}

function promenade(person) {
  const { p, route, yaw } = person;
  // Use only the long straight deck runs. No turn, rail opening, stair or
  // bypass can be used as a waiting point.
  return (route.y === 15.37 || route.y === 18.35) && p.x >= (route.y === 18.35 ? 4.65 : 6.7) && p.x <= 21 &&
    Math.abs(p.z) > (route.y === 18.35 ? 5.88 : 7.51) && Math.abs(Math.sin(yaw)) > (route.y === 18.35 ? 0.87 : 0.97);
}

export function promenadeMeetings(agents, readyAt) {
  const groups = new Set();
  for (const p of agents) p.socialReady = readyAt + (p.id % 5) * 0.7;
  return (now) => {
    for (const group of groups) {
      if (now < group.end) continue;
      for (const p of group.people) {
        p.meeting = null;
        p.socialReady = now + 13.1 + (p.id % 7) * 2.35;
      }
      groups.delete(group);
    }
    for (const rear of agents) {
      if (rear.meeting || now < rear.socialReady || !promenade(rear)) continue;
      const front = agents.find((p) => p.route === rear.route && !p.meeting &&
        now >= p.socialReady && promenade(p) && together(p, rear));
      if (!front) continue;
      const third = agents.find((p) => p.route === rear.route && !p.meeting &&
        now >= p.socialReady && together(rear, p, 8.15));
      // Reserve all members together. A third walker keeps walking until
      // close enough to participate, while the two in front slow down.
      const people = third ? [front, rear, third] : [front, rear];
      const tempo = front.route.y === 18.35 ? 1.21 : 1;
      const duration = (6.2 + 0.23 * (rear.id % 4) + (third ? 2.45 : 0)) / tempo;
      const group = { people, start: now, end: now + duration, tempo };
      for (const p of people) p.meeting = group;
      groups.add(group);
    }
    for (const group of groups) {
      const [front] = group.people;
      // Release a meeting before its leader reaches the bend.
      const forwardX = Math.sign(Math.sin(front.yaw));
      if (forwardX > 0 ? front.p.x > 21.3 : front.p.x < (front.route.y === 18.35 ? 5.2 : 6.4))
        group.end = Math.min(group.end, now + 0.55);
    }
  };
}

export function promenadeSignal(person, now) {
  const group = person.meeting;
  if (!group) return null;
  const order = group.people.indexOf(person);
  const age = now - group.start;
  const partner = group.people[order === 0 ? 1 : order - 1];
  const gap = Math.hypot(person.p.x - partner.p.x, person.p.z - partner.p.z);
  const joined = 1 - smooth((gap - 1.25) / 1.54);
  const weight = smooth((age - order * 0.17) / 0.72) * smooth((group.end - now) / 0.78) * joined;
  const outside = Math.sign(person.p.z * Math.sin(person.yaw));
  const lead = order === 0;
  const character = (person.id % 5) / 4;
  const gesture = conversation(age * group.tempo - (group.people.length === 3 ? 2.25 : 0), order, group.people.length, character);
  // Turn toward the rail side to look over the shoulder, then open up
  // toward the same side as the other guest while the group is in motion.
  return {
    pace: lead ? 0.24 + 0.09 * character : 0.47 + order * 0.14,
    catchingUp: order === 2 ? smooth((gap - 1.55) / 2.1) : 0,
    weight,
    yaw: outside * (lead ? -1.07 : -0.37),
    look: outside * (lead ? -1.02 : order === 1 && group.people.length === 3 && age > 5
      ? -0.24 - 0.54 * smooth((age - 5) / 0.48) * smooth((group.end - now) / 0.75) : 0.31),
    hand: outside * gesture.hand * weight,
    tuck: weight * (1 - smooth((gap - 0.82) / 0.34)),
    nod: gesture.nod * weight,
    open: gesture.open * weight,
    partner: partner.id + 1,
    size: group.people.length,
  };
}
