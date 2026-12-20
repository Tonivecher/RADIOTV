import { MathUtils } from 'three';
import { skateSample, skaters } from './skateMotion.js';
import { conversation, smooth } from './socialPromenade.js';

const { lerp, euclideanModulo, clamp } = MathUtils;
export const socialSeats = {
  sofa: { x: -30, z: 7.70, top: 5.63 },
  bar: { x: -16.71, z: 5.38, top: 5.85 },
};

const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const direction = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1]);
const turn = (yaw, next, amount) => yaw + angle(next - yaw) * amount;
const accent = (u) => (4 * u * (1 - u)) ** 3;

function itinerary(name, id, style, scale, initial, heading, start, plan) {
  const segments = [];
  let at = initial, yaw = heading, time = 0;
  function add(duration, next, nextYaw, activity, seat) {
    const turnDuration = Math.min(duration, 0.42 + 0.32 * Math.abs(angle(nextYaw - yaw)));
    segments.push({ time, duration, turnDuration, from: at, to: next, yaw, nextYaw, activity, seat });
    time += duration;
    at = next;
    yaw = nextYaw;
  }
  const stand = (seconds, nextYaw, activity) => add(seconds, at, nextYaw, activity);
  const move = (next, speed, activity = 'walk') =>
    add(1.5 * Math.hypot(next[0] - at[0], next[1] - at[1]) / speed, next, direction(at, next), activity);
  const sit = (seat, dwell) => {
    add(1.42, at, yaw, 'sit', seat);
    add(dwell, at, yaw, 'seated', seat);
    add(1.28, at, yaw, 'rise', seat);
  };
  plan(stand, move, sit);
  if (at !== initial || Math.abs(angle(yaw - heading)) > 1e-6)
    throw new Error('Social itinerary must return to its starting stance: ' + name);
  return { name, id, style, scale, route: { y: 5 }, start, period: time, segments };
}

const poolSeat = [-30, 7.47];
const poolHome = [-28.89, 2.98], poolMark = [-28.85, -0.48];
const friendHome = [-27.18, 2.12], friendMark = [-27.43, -0.67];
const barHome = [-17.62, 4.19], barMark = [-17.11, 5.38];
const bowHome = [38.48, -5.05], bowMark = [36.44, -4.46];

export const socialGuests = [
  itinerary('Pool guest', 18, 2, 1.025, poolHome, Math.PI, 7.2, (stand, move, sit) => {
    stand(1.26, 2.67, 'notice');
    move(poolMark, 1.16, 'approach');
    stand(0.73, direction(poolMark, friendMark), 'notice');
    stand(6.23, direction(poolMark, friendMark) + 0.42, 'conversation');
    stand(7.85, 0.08, 'rhythm');
    move([-28.92, 3.37], 1.25);
    move([-30, 5.84], 1.25);
    move(poolSeat, 1.09);
    stand(0.86, Math.PI, 'turn');
    sit('sofa', 6.93);
    move([-30, 5.83], 1.08);
    move(poolHome, 0.98);
    stand(16.65, Math.PI, 'rhythm');
  }),
  itinerary('Pool companion', 19, 3, 0.985, friendHome, Math.PI, 7.2, (stand, move) => {
    stand(2.81, -2.96, 'notice');
    move(friendMark, 1.12, 'approach');
    stand(0.64, direction(friendMark, poolMark), 'notice');
    stand(6.17, direction(friendMark, poolMark) - 0.21, 'conversation');
    move([-28.5, -3.56], 0.95);
    stand(2.09, -0.5, 'listen');
    move([-28.54, -6.04], 1.07);
    stand(7.86, -0.94, 'rhythm');
    move(friendHome, 0.98);
    stand(17.23, Math.PI, 'listen');
  }),
  itinerary('Bar guest', 20, 5, 1.13, barHome, Math.PI * 0.15, 36.6, (stand, move, sit) => {
    stand(1.19, 0.45, 'notice');
    move(barMark, 0.76, 'approach');
    stand(1.25, 1.3, 'counter');
    stand(1.12, -Math.PI / 2, 'counter');
    sit('bar', 5.92);
    stand(0.88, direction(barMark, barHome), 'notice');
    move(barHome, 0.87, 'leave');
    stand(20.3, Math.PI * 0.15, 'rhythm');
  }),
  itinerary('Bow spectator', 21, 0, 0.98, bowHome, -1.32, 89.2, (stand, move) => {
    stand(0.75, -1.13, 'notice');
    move(bowMark, 1.05, 'approach');
    stand(0.84, 0.08, 'turn');
    stand(8.22, 0.16, 'watch');
    move(bowHome, 1.08, 'leave');
    stand(12.9, -1.32, 'listen');
  }),
];

function passage(segment, seconds, out) {
  const { from, to, yaw, nextYaw, duration } = segment;
  const u = clamp(seconds / duration, 0, 1);
  const moving = from !== to;
  const travel = smooth(u);
  out.x = lerp(from[0], to[0], travel);
  out.y = 5;
  out.z = lerp(from[1], to[1], travel);
  out.yaw = turn(yaw, nextYaw, moving ? smooth(u / 0.44) : smooth(seconds / segment.turnDuration));
  return out;
}

export function deckActivities(lap = Infinity) {
  const skate = skateSample();
  const meet = socialGuests.slice(0, 2);
  const opening = Math.max(...meet.map(p => p.segments.find(s => s.activity === 'conversation').time));
  const pairPeriod = Math.max(...meet.map(p => p.period));
  const periods = new Map(socialGuests.map(person => {
    const duration = meet.includes(person) ? pairPeriod : person.period;
    return [person, Number.isFinite(lap) ? lap / Math.max(1, Math.floor(lap / duration)) : duration];
  }));
  return {
    contact(person, phase, seconds, out, state) {
      // Mark the point each shoe will bear weight on, in ship space.
      const segment = state.segment;
      const travel = clamp((phase - 2) / state.steps, 0, 1);
      const u = Math.abs(travel - 0.5) < 1e-8 ? 0.5 :
        0.5 - Math.sin(Math.asin(1 - 2 * travel) / 3);
      return passage(segment, u * segment.duration, out);
    },
    sample(person, time, out, beat = 0, energy = 0) {
      const clock = Number.isFinite(lap) ? euclideanModulo(time, lap) : time;
      const t = Math.min(euclideanModulo(clock - person.start, periods.get(person)), person.period - 1e-8);
      const segment = person.segments.findLast((s) => s.time <= t);
      const age = t - segment.time, u = age / segment.duration;
      const { from, to, activity, seat } = segment;
      passage(segment, age, out);
      const moving = from !== to;
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      out.segment = segment;
      out.activity = activity;
      out.speed = length * 6 * u * (1 - u) / segment.duration;
      out.steps = Math.max(2, 2 * Math.round(length / 1.02));
      out.pace = moving ? 2 + smooth(u) * out.steps : 2;
      out.footBlend = moving ? smooth(Math.min(u, 1 - u) / Math.min(0.23, 0.30 / length)) : 0;
      out.look = 0.083 * Math.sin(time * 1.45 + person.id);
      out.hand = out.open = out.nod = out.seat = out.lean = out.hipZ = 0;
      out.hipY = undefined;
      out.gestureRoom = 1;
      out.footForward = person.id === 20 ? 0.097 : 0.026;
      out.partner = 0;
      out.pivot = moving ? 0 : angle(segment.nextYaw - segment.yaw);
      out.progress = moving ? u : clamp(age / segment.turnDuration, 0, 1);
      if (activity === 'notice' || activity === 'approach') {
        out.look += 0.29 * accent(u) * (person.id % 2 ? -1 : 1);
        out.nod = -0.09 * accent(u);
      }
      if (activity === 'conversation') {
        const order = person.id - meet[0].id;
        const partner = meet[1 - order];
        const interval = partner.segments.find(s => s.activity === 'conversation');
        const ready = t >= opening && t < interval.time + interval.duration;
        if (ready && Math.hypot(out.x - interval.to[0], out.z - interval.to[1]) < 1.8) {
          const cue = conversation(t - opening, order, 2, order ? 0.22 : 0.9);
          out.partner = partner.id + 1;
          out.hand = (order ? -1 : 1) * cue.hand;
          out.nod = cue.nod;
          out.open = cue.open;
          const focus = smooth((t - opening) / 0.38) * smooth((interval.time + interval.duration - t) / 0.52);
          out.look += 0.15 * focus * Math.sin(age * 2.7 + order) * Math.sin(Math.PI * u);
        }
      }
      if (seat) {
        const height = socialSeats[seat].top - out.y;
        const bend = activity === 'sit' ? smooth(u) : activity === 'rise' ? smooth(1 - u) : 1;
        const momentum = 4 * bend * (1 - bend);
        out.seat = bend;
        out.hipY = lerp(0.925, (height + (seat === 'bar' ? 0.149 : 0.163)) / person.scale, bend);
        // The high stool supports the back of the thighs at its front
        // lip. Keep the knees on the aisle side and both shoes on deck.
        const dx = socialSeats[seat].x - out.x - (seat === 'bar' ? 0.25 : 0), dz = socialSeats[seat].z - out.z;
        out.hipZ = (dx * Math.sin(out.yaw) + dz * Math.cos(out.yaw)) / person.scale * bend;
        out.lean = 0.41 * momentum + 0.058 * bend;
        out.look += (seat === 'bar' ? -0.2 : 0.28) * bend;
      }
      if (activity === 'watch') {
        // Follow a real rider. A delayed reaction follows the lift of the board.
        const rider = skaters[0];
        const live = skate(time, rider);
        const target = Math.atan2(live.x - out.x, live.z - out.z);
        const attention = smooth(age / 0.52) * smooth((segment.duration - age) / 0.69);
        let lift = 0;
        for (let i = -2; i <= 2; i++) {
          const delayed = skate(time - 0.34 + i * 0.115, rider);
          lift += (3 - Math.abs(i)) * Math.min(1, delayed.air / 1.24);
        }
        const air = smooth(lift / 9);
        const glance = angle(target - out.yaw);
        const magnitude = Math.abs(glance);
        const limit = 0.97;
        const overflow = Math.max(0, magnitude - 0.80);
        const gaze = Math.min(magnitude, 0.80) + (limit - 0.80) * Math.tanh(overflow / (limit - 0.80));
        out.look = lerp(out.look, Math.sign(glance) * gaze, attention);
        out.nod = -0.25 * air * attention;
        out.hand = 0.61 * air * air * attention;
        out.open = 0.65 * air * attention;
      }
      if (activity === 'rhythm' || activity === 'seated' || activity === 'listen') {
        const envelope = smooth(age / 0.62) * smooth((segment.duration - age) / 0.65);
        out.nod += envelope * energy * 0.066 * Math.cos(Math.PI * beat + person.id);
        out.lean += envelope * energy * 0.019 * Math.sin(Math.PI * beat * 0.5 + person.id);
      }
      if (activity === 'counter') {
        const glance = accent(u);
        out.nod += 0.29 * glance;
        out.look = 0.18 * glance;
        out.lean = 0.12 * glance;
        if (segment.nextYaw > 0) {
          out.hand = 0.53 * glance;
          out.open = 0.58 * glance;
        }
      }
      return out;
    },
  };
}
