import { MathUtils } from 'three';

const { sin, cos, PI, atan2, hypot } = Math;
const { clamp, lerp, smootherstep, smoothstep } = MathUtils;
const tau = 2 * PI;
const shortest = a => atan2(sin(a), cos(a));
const pulse = (t, a, b, fade) =>
  smootherstep(t, a, a + fade) * (1 - smootherstep(t, b - fade, b));

// Ship coordinates, in metres. The two marks are where the partners meet.
// The two close passes use the same timeline for voices and gestures.
export const meetings = [
  // First speaker, partner, greeting, parting, marks, optional bend in the path.
  [32, 26, 19.74, 29.48, [-24.92, 2.52], [-24.23, 3.49]],
  [11, 18, 27.86, 34.74, [-20.72, 0.22], [-21.01, 1.41, 0.62]],
  [34, 63, 13.35, 25.55, [-25.52, 5.08], [-26.37, 4.16]],
  [17, 24, 16.40, 26.5, [-22.38, -0.37], [-23.56, -0.62]],
  [6, 5, 23.62, 33.25, [-19.45, 4.30], [-19.24, 3.08]],
  [21, 28, 12.21, 30.7, [-24.12, -5.13], [-25.28, -4.78]],
  [2, 3, 31.52, 43.6, [-19.39, -1.88], [-19.15, -0.69]],
  [59, 14, 25.36, 39.9, [-22.77, -6.03], [-22.11, -5.03]],
  [30, 62, 18.20, 27.3, [-25.54, -1.81], [-26.68, -2.22]],
  [8, 1, 21.76, 36.3, [-19.99, -3.30], [-18.79, -3.49]],
  [25, 19, 25.52, 36.45, [-23.41, 2.45], [-22.47, 3.21]],
];

export const lineLength = 1.93;
export const answerDelay = 2.09;

// Sample the root and the contacts from the same path. The head leads the
// turn, then the feet pivot in alternation, with a short double support.
function pathAt(path, step, out) {
  const u = smoothstep(step, 0.5, path.steps - 0.5);
  const arc = sin(PI * u) * path.bend;
  out.x = path.home.x + path.dx * u - path.nz * arc;
  out.z = path.home.z + path.dz * u + path.nx * arc;
  out.yaw = path.from + path.turn * smootherstep(step, 0.5, path.steps - 0.5);
}

function route(home, from, to, start, end, index, reply) {
  const dx = from[0] - home.x, dz = from[1] - home.z;
  const length = hypot(dx, dz);
  const nx = dx / length, nz = dz / length;
  const yaw = atan2(to[0] - from[0], to[1] - from[1]);
  const offset = (index % 2 ? -1 : 1) * (reply ? -1 : 1);
  const away = length > 0.48
    ? clamp(shortest(atan2(dx, dz) - yaw), -1.5, 1.5)
    : offset * (reply ? 1.17 : 0.86);
  const steps = 2 + Math.ceil((length + 0.8 * Math.abs(from[2] ?? 0)) / 0.25);
  const stride = 0.32 + 0.024 * (index % 3);
  const path = {
    home: { x: home.x, z: home.z }, dx, dz, nx, nz, bend: from[2] ?? 0, from: yaw + away, turn: -away,
    steps, stride, index, reply, offset, start, end,
    hand: cos(yaw) > 0 ? -1 : 1,
    gap: hypot(to[0] - from[0], to[1] - from[1]),
    left: {}, right: {}, scaleX: 1, scaleZ: 1,
  };
  home.meeting = path;
  return path;
}

export function deckEncounters(spots) {
  const paths = [];
  for (const [i, [a, b, start, end, markA, markB]] of meetings.entries()) {
    paths.push(route(spots[a], markA, markB, start, end, i, false));
    paths.push(route(spots[b], markB, markA, start, end, i, true));
  }
  return time => {
    for (const p of paths) {
      const t = time - p.start;
      const walkingTime = p.steps * p.stride;
      const travel = Math.min(t, p.end - time);
      p.amount = smootherstep(travel, -walkingTime - 0.72, -walkingTime);
      p.step = clamp(p.steps + travel / p.stride, 0, p.steps);
      pathAt(p, p.step, p);
      if (!p.amount) {
        p.walk = p.chat = p.say = p.hear = p.duet = p.touch = 0;
        continue;
      }
      p.walk = pulse(p.step, 0, p.steps, 0.75);
      p.toward = p.turn * (1 - smootherstep(p.step, 0.5, p.steps - 0.5));
      p.say = pulse(t - (p.reply ? answerDelay : 0), 0, lineLength, 0.41);
      p.hear = pulse(t - (p.reply ? 0 : answerDelay), 0.2, lineLength, 0.48);
      p.chat = pulse(t, -0.4, answerDelay + lineLength + 0.2, 0.62);
      p.duet = pulse(t, answerDelay + lineLength - 0.46, p.end - p.start + 0.18, 0.76);
      p.touch = p.index % 3 === 2 ? 0 : pulse(t, 3.52, 6.29, 0.87);
      p.time = t;
    }
  };
}

function contact(foot, k, p, width, stagger) {
  const side = k ? -1 : 1;
  const shift = side === p.offset ? 0 : 1;
  const mark = 2 * Math.floor((p.step - shift) / 2) + shift;
  const t = clamp((p.step - mark - 0.07) / 0.86, 0, 1);
  const blend = smootherstep(t, 0, 1);
  const lift = sin(PI * t) ** 2;
  const a = p.left, b = p.right;
  pathAt(p, mark - 0.5, a);
  pathAt(p, mark + 1.5, b);
  const x = side * width * p.scaleX, z = (-0.057 + stagger * side) * p.scaleZ;
  // Interpolate the swing in deck space. The planted shoe keeps exactly
  // the same world point and bearing while the root moves and turns.
  const dx = lerp(a.x + x*cos(a.yaw) + z*sin(a.yaw), b.x + x*cos(b.yaw) + z*sin(b.yaw), blend) - p.x;
  const dz = lerp(a.z - x*sin(a.yaw) + z*cos(a.yaw), b.z - x*sin(b.yaw) + z*cos(b.yaw), blend) - p.z;
  const yaw = lerp(a.yaw, b.yaw, blend) - p.yaw;
  foot.x = lerp(foot.x, (dx*cos(p.yaw) - dz*sin(p.yaw)) / p.scaleX, p.amount);
  foot.z = lerp(foot.z, (dz*cos(p.yaw) + dx*sin(p.yaw)) / p.scaleZ, p.amount);
  foot.y = lerp(foot.y, (0.014 + 0.022 * p.walk) * lift, p.amount);
  foot.yaw = lerp(foot.yaw, side * 0.087 + yaw, p.amount);
  foot.pitch = lerp(foot.pitch, 0.063 * lift, p.amount);
}

// A shared downbeat changes hands every two bars. The answer follows the
// lead by a fraction of a beat and mirrors the lateral body motion.
export function meetingPose(pose, spot, beat, energy) {
  const p = spot.meeting;
  if (!p?.amount) return;
  const { amount, walk, chat, say, hear, duet, touch, offset, index, reply, step, time } = p;
  const width = (spot.style >= 4 ? 0.108 : 0.076) + 0.006 * cos(spot.phase);
  const groove = beat + index * 1.67;
  const lead = (reply ? -1 : 1) * sin(PI * groove / 8);
  const phase = PI * (groove - (1 - lead) * 0.105) / (index % 3 === 1 ? 2 : 1);
  const rock = sin(phase) * (reply ? -1 : 1);
  const wave = cos(phase - 0.43);
  const walkWeight = -offset * sin(PI * step);
  const emphasis = 0.76 + 0.24 * energy;
  const sway = 0.043 * walkWeight * walk + 0.018 * sin(2.7 * time) * chat
    + (spot.style >= 4 ? 0.065 : 0.088) * rock * duet * emphasis;
  const turn = 0.23 * p.toward - 0.09 * offset * say + 0.21 * wave * duet;
  const nod = sin(7.1 * time - 0.6) * hear + 0.39 * cos(9.8 * time) * say;
  pose.x = lerp(pose.x, sway, amount);
  pose.z = lerp(pose.z, 0.036 * say + 0.024 * hear + 0.034 * wave * duet + 0.075 * touch, amount);
  pose.yaw = lerp(pose.yaw, 0.092 * walkWeight * walk - 0.21 * wave * duet, amount);
  pose.tilt = lerp(pose.tilt, 1.07 * sway, amount);
  pose.jump *= 1 - amount;
  pose.sink = lerp(pose.sink, 0.032 + 0.021 * walk * (1 - walkWeight ** 2)
    + duet * (0.019 + 0.016 * cos(tau * groove - 0.77)), amount);
  pose.turn = lerp(pose.turn, turn * (1 - 0.68 * touch), amount);
  pose.glance = lerp(pose.glance, 0.34 * p.toward - 0.72 * turn, amount);
  pose.pitch = lerp(pose.pitch, 0.025 + 0.082 * say + 0.048 * hear + 0.043 * rock * duet + 0.11 * touch, amount);
  pose.lean = lerp(pose.lean, 0.031 * offset * hear + 0.049 * rock * duet, amount);
  pose.nod = lerp(pose.nod, 0.097 * nod + 0.056 * wave * duet - 0.04 * say, amount);
  pose.shrug = lerp(pose.shrug, 0.077 * offset * say + 0.082 * wave * duet, amount);
  pose.capture = lerp(pose.capture, 0.04 + 0.16 * duet, amount);
  pose.attention = amount * (0.92 - 0.18 * duet);
  pose.chin = (spot.style < 4 ? -0.07 : 0.043) * (chat + duet);
  for (let k = 0; k < 2; k++) {
    contact(pose.feet[k], k, p, width, 0.012 * cos(spot.phase));
    const arm = pose.arms[k], side = k ? -1 : 1;
    const active = side === offset;
    const greet = active ? pulse(time, -1.17, 0.71, 0.64) : 0;
    const talk = say * (active ? 1 : 0.33);
    const reach = 0.5 + 0.5 * sin(phase * 0.5 + 0.42 * side);
    const high = active ? (0.53 + 0.47 * lead) * duet : 0;
    const swing = walk * walkWeight * side;
    arm.lift = lerp(arm.lift, 0.28 + 0.89 * greet + 0.38 * talk + 0.35 * duet
      + 1.43 * high + 0.28 * duet * reach, amount);
    arm.sweep = lerp(arm.sweep, 0.11 + 0.67 * talk + 0.24 * greet + 0.4 * duet + 0.49 * swing, amount);
    arm.bend = lerp(arm.bend, 0.39 + 0.17 * swing + 0.99 * greet
      + (0.89 + 0.29 * sin(7 * time)) * talk + 0.27 * hear
      + (0.62 + 0.54 * reach - 0.29 * high) * duet, amount);
    arm.twist = lerp(arm.twist, -0.25 + 0.45 * greet - 0.34 * talk + 0.39 * wave * duet, amount);
    arm.wrist = lerp(pose.wrist, 0.62 * talk * sin(8 * time) + 0.41 * wave * duet, amount);
  }
}
