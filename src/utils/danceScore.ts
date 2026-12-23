// Four counts per phrase. Each foot travels out on its first turn and back
// on its next, so any two phrases have the same double-support boundary.
type Step = readonly [
  landingOut: number, landingForward: number, clearance: number,
  arcOut: number, arcForward: number, pitch: number, swivel: number,
];

const plant: Step = [0, 0, 0, 0, 0, 0, 0];
const rock: Step = [0.02, 0.19, 0.065, 0, 0.05, 0.18, 0.04];
const back: Step = [0, -0.16, 0.09, 0.04, -0.06, 0.33, -0.1];
const wide: Step = [0.15, 0, 0.056, 0.05, 0.03, 0.14, 0.25];
const close: Step = [-0.095, 0.04, 0.055, 0, 0.04, 0.13, -0.22];
const skate: Step = [0.12, -0.08, 0.095, 0.07, -0.14, 0.36, 0.12];
const cross: Step = [-0.17, 0.18, 0.093, -0.052, 0.08, 0.24, -0.32];
const heel: Step = [0.04, 0.16, 0.074, 0.03, 0.14, -0.29, 0.25];
const kick: Step = [0, 0, 0.19, 0.024, 0.37, -0.24, 0.06];
const knee: Step = [0, 0, 0.28, 0.019, 0.105, 0.57, -0.17];
const hook: Step = [0, 0, 0.21, -0.05, -0.28, 0.67, -0.22];
const flick: Step = [0.025, 0, 0.155, 0.21, 0.11, 0.24, 0.35];
const openTurn: Step = [-0.025, -0.102, 0.061, 0.043, 0, 0.11, 0.68];
const followTurn: Step = [-0.027, 0.104, 0.082, 0.017, 0.05, 0.27, -0.68];
const pivot: Step = [-0.03, -0.04, 0.047, 0.05, 0, 0.1, 0.46];

// Elevation from down, sweep from the side towards the front, elbow
// flexion, rotation of the elbow plane. Angles are in radians.
type Arm = readonly [number, number, number, number];
const low: Arm = [0.34, -0.36, 0.66, -0.35];
const hip: Arm = [0.57, -0.24, 1.17, -0.52];
const scoop: Arm = [0.48, 1.04, 0.63, 0.5];
const pull: Arm = [0.32, 0.09, 1.79, 0.28];
const guard: Arm = [0.92, 1.1, 1.92, 1.21];
const sweep: Arm = [1.31, 1.93, 0.76, 0.51];
const jab: Arm = [1.36, 1.42, 0.31, 1.12];
const wing: Arm = [1.48, 0.12, 0.32, 0.23];
const box: Arm = [1.43, 0.22, 1.51, 1.39];
const halo: Arm = [2.05, 0.5, 1.31, 1.01];
const reach: Arm = [2.64, 0.66, 0.33, 0.83];
const diagonal: Arm = [2.17, 0.22, 0.26, 0.54];
const push: Arm = [1.83, 1.13, 0.42, 0.92];
const fold: Arm = [0.93, 0.34, 1.49, -0.65];
const drop: Arm = [1.07, 0.14, 1.16, -1.25];

type Route = readonly [Arm, Arm, Arm, Arm];
type Phrase = readonly [Step, Step, Route, Route, 'rock' | 'dip' | 'wave' | 'twist' | 'jump' | 'turn' | 'hold'];
const phrases: Phrase[] = [
  [wide, close, [low, diagonal, pull, wing], [hip, hip, scoop, pull], 'rock'],
  [rock, back, [pull, jab, pull, low], [pull, low, pull, jab], 'twist'],
  [plant, plant, [box, reach, box, diagonal], [box, reach, box, diagonal], 'jump'],
  [cross, wide, [wing, sweep, fold, low], [low, fold, wing, diagonal], 'wave'],
  [skate, skate, [scoop, low, pull, jab], [pull, jab, scoop, low], 'dip'],
  [knee, heel, [low, pull, guard, jab], [diagonal, box, fold, hip], 'rock'],
  [pivot, pivot, [drop, box, drop, fold], [box, drop, fold, box], 'twist'],
  [back, rock, [hip, halo, reach, wing], [scoop, fold, hip, low], 'wave'],
  [heel, close, [pull, sweep, jab, scoop], [wing, fold, pull, hip], 'dip'],
  [kick, hook, [guard, low, wing, pull], [low, push, pull, guard], 'twist'],
  [wide, wide, [low, scoop, wing, diagonal], [low, scoop, wing, diagonal], 'dip'],
  [flick, cross, [hip, wing, box, reach], [box, pull, hip, low], 'wave'],
  [rock, close, [jab, guard, jab, pull], [pull, jab, guard, jab], 'rock'],
  [hook, knee, [wing, diagonal, pull, low], [fold, hip, wing, box], 'twist'],
  [plant, plant, [fold, box, reach, halo], [scoop, push, reach, box], 'jump'],
  [close, back, [fold, sweep, pull, hip], [hip, pull, sweep, fold], 'wave'],
  [heel, heel, [low, pull, low, box], [low, box, low, pull], 'rock'],
  [pivot, wide, [box, halo, diagonal, wing], [drop, low, scoop, jab], 'twist'],
  [knee, knee, [guard, jab, fold, pull], [fold, pull, guard, jab], 'dip'],
  [skate, rock, [wing, low, hip, scoop], [low, wing, diagonal, halo], 'wave'],
  [kick, close, [pull, push, guard, sweep], [low, pull, hip, wing], 'rock'],
  [flick, hook, [drop, wing, fold, hip], [fold, hip, drop, wing], 'dip'],
  [back, cross, [sweep, guard, jab, pull], [jab, pull, sweep, guard], 'twist'],
  [wide, knee, [hip, fold, box, reach], [reach, halo, wing, low], 'wave'],
  [openTurn, followTurn, [scoop, wing, diagonal, box], [hip, fold, sweep, pull], 'turn'],
  [plant, flick, [pull, box, box, low], [low, hip, hip, diagonal], 'hold'],
  [knee, cross, [scoop, fold, pull, jab], [halo, low, wing, scoop], 'twist'],
  [wide, plant, [low, low, push, guard], [push, guard, low, low], 'dip'],
  [followTurn, openTurn, [fold, sweep, jab, pull], [wing, halo, reach, low], 'turn'],
  [plant, hook, [wing, diagonal, diagonal, pull], [low, scoop, scoop, fold], 'hold'],
  [rock, kick, [guard, jab, pull, low], [hip, wing, box, diagonal], 'wave'],
  [flick, heel, [low, wing, scoop, box], [pull, hip, sweep, low], 'rock'],
];

const { sin, cos, PI } = Math;
const wrap = (n: number, length: number) => n - Math.floor(n / length) * length;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (n: number) => n * n * (3 - 2 * n);
const strides = [5, 7, 11, 13, 17, 19];

interface Part {
  index: number;
  soloBars?: number;
  role?: string;
  partner?: number;
}

const duets = [[0, 6], [24, 28], [11, 25], [7, 15], [17, 21], [29, 27]];
function phraseAt(bar: number, { index: id, soloBars, partner }: Part) {
  // A solo returns to its signature move at the start of each recorded
  // take, then develops a different sequence over the same recording.
  const signature = (id * 7 + Math.floor(id / 6) * 5) % phrases.length;
  if (soloBars && wrap(bar, soloBars) === 0) return phrases[signature];
  // A short call travels across the floor. Otherwise neighbours have
  // different steps and lead arms, even when they share a costume.
  if (!soloBars && wrap(bar, 8) === 1) {
    const call = Math.floor(bar / 8);
    if (wrap(call, 2) === 0) return phrases[(id + call / 2) % 2 ? 2 : 14];
    return phrases[id % 2 ? 24 : 28];
  }
  if (partner !== undefined) {
    // Partners face one another. Alternate which pair of gestures they
    // exchange and stagger the exchanges between the different couples.
    const pair = Math.min(id, partner);
    const exchange = wrap(bar, 8) - 2 - 2 * (pair % 3);
    if (exchange === 0 || exchange === 1) {
      const duet = duets[wrap(pair + Math.floor(bar / 8), duets.length)];
      return phrases[duet[id < partner ? exchange : 1 - exchange]];
    }
  }
  const solo = soloBars ? bar : bar - Math.floor((bar + 6) / 8);
  return phrases[wrap(signature + solo * strides[id % strides.length], phrases.length)];
}

function leg() {
  return { x: 0, z: 0, y: 0, pitch: 0, yaw: 0 };
}
function arm() {
  return { lift: 0, sweep: 0, bend: 0, twist: 0 };
}

// Reuse the output for each sample. Positions are metres relative to the
// dance mark. Nothing depends on the previously rendered frame.
export function createDanceScore() {
  const pose = {
    feet: [leg(), leg()], arms: [arm(), arm()],
    x: 0, z: 0, sink: 0, jump: 0, rebound: 0, yaw: 0, tilt: 0,
    turn: 0, lean: 0, pitch: 0, nod: 0, shrug: 0, wrist: 0,
  };

  return (beat: number, part: Part, energy: number, accent: number, hz = 2) => {
    const { index: id, soloBars } = part;
    const balcony = part.role === 'balcony';
    const lead = id % 2 ? 1 : -1;
    const time = beat + (soloBars ? 0 : 0.065 * sin(id * 1.77));
    const bar = Math.floor(time / 4);
    const phrase = phraseAt(bar, part);
    const style = phrase[4];
    // Land the shared accents on the same grid. Inside a solo, stretch one
    // step and borrow the time back on the next one. A hold suspends the
    // second beat before the other leg flicks out.
    const raw = time - bar * 4;
    const timing = soloBars ? wrap(bar, soloBars) : bar;
    const swing = style === 'jump' ? 0 : style === 'hold' ? -0.47 : 0.19 * cos(id * 1.63 + timing);
    const count = raw + swing * sin(0.5 * PI * raw) ** 2;
    const n = Math.floor(count);
    const f = count - n;
    const drive = 0.68 + 0.32 * clamp(energy);
    const width = 0.14 + 0.023 * sin(id * 1.16);
    const stride = balcony ? 0.67 : soloBars ? 1 : 0.88;
    const beatWave = sin(PI * f);
    const shift = -lead * sin(PI * count);
    const shape = Math.min(1, count * 1.35, (4 - count) * 1.35);
    const weight = ease(shape);
    const half = sin(PI * count * 0.5);
    const rock = style === 'rock' ? weight : 0;
    const twist = style === 'twist' ? weight : 0;
    const dip = style === 'dip' ? weight : 0;
    const wave = style === 'wave' ? weight : 0;
    const jump = style === 'jump' ? weight : 0;
    const turning = style === 'turn' ? lead * (phrase[0] === openTurn ? 1 : -1) : 0;
    const turn = 0.68 * turning * sin(PI * count * 0.25) ** 2;

    // In a jump, first load both legs, extend, then absorb the landing.
    // Convert the flight from beats to seconds for gravity.
    const jumping = !soloBars && !balcony && jump > 0;
    const j = count - (id % 2 ? 1.5 : 2.5);
    const span = 0.36 + 0.15 * clamp(energy);
    const flight = clamp(0.5 + j / span);
    const duration = span / Math.max(1.45, hz);
    pose.jump = jumping ? 4.905 * duration ** 2 * flight * (1 - flight) : 0;
    const distance = Math.abs(j) - 0.5 * span;
    // At ground contact, match the vertical speed of the flight parabola.
    // Finish the recovery with zero speed and acceleration.
    const bend = jumping ? clamp(distance / 0.46) : 0;
    pose.rebound = 4.905 * duration * (0.46 / Math.max(1.45, hz)) * bend * (1 - bend) ** 3;
    const load = jumping ? sin(PI * clamp(distance / 0.73)) ** 2 : 0;
    const stance = shift * (1 - jump);
    const wavePhase = count * PI;
    pose.x = drive * (stance * (0.117 + 0.021 * rock) + 0.026 * half * lead);
    pose.z = drive * (0.039 * half + 0.038 * wave * sin(wavePhase - 0.8));
    pose.yaw = turn + lead * drive * (0.19 * half + 0.38 * twist * sin(wavePhase - 0.65));
    pose.tilt = 0.078 * stance * drive;
    pose.sink = 0.032 + drive * (0.053 * (1 - beatWave ** 2) + 0.013 * accent +
      0.108 * dip * half ** 2 + 0.059 * jump * (1 - beatWave ** 2) + 0.056 * load);
    if (jumping) pose.sink = 0.029 + (pose.sink - 0.029) * ease(clamp(distance / 0.31));
    pose.pitch = drive * (0.11 * dip + 0.22 * wave * sin(wavePhase - 1.23) +
      0.074 * cos(wavePhase * 2 - 0.63) + 0.102 * load - 0.067 * jump);
    pose.turn = turn * 1.85 - pose.yaw * 0.72 - drive * lead * (0.155 + 0.21 * rock) * sin(wavePhase - 0.52);
    pose.lean = drive * (0.111 * stance + 0.105 * lead * half * (rock + wave));
    pose.nod = drive * (0.089 * cos(2 * wavePhase - 1.22) - 0.105 * wave * sin(wavePhase - 1.86));
    pose.shrug = drive * (0.056 * sin(wavePhase - 0.24) + 0.031 * cos(2 * wavePhase - 1.04));
    pose.wrist = drive * sin(2 * wavePhase - 1.53);

    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      const first = lead === side;
      const [out, forward, height, arcX, arcZ, pitch, swivel] = first ? phrase[0] : phrase[1];
      const local = count - (first ? 0 : 1);
      const u = clamp((local - (local >= 2 ? 2 : 0) - 0.07) / 0.86);
      const travel = local >= 2 ? 1 - ease(u) : ease(u);
      const air = height && u < 1 ? sin(PI * u) ** 2 : 0;
      const foot = pose.feet[i];
      foot.x = side * (width + stride * (out * travel + arcX * air));
      foot.z = -0.052 + 0.018 * side + stride * (forward * travel + arcZ * air);
      foot.y = height * air * drive * stride;
      foot.pitch = pitch * air * drive;
      foot.yaw = side * (swivel * travel + 0.15 * air);
      // Transfer the pelvis towards the actual planted foot, including
      // when a cross step lands on the far side of the starting mark.
      const support = Math.max(0, stance * side);
      pose.x += 0.61 * support * (foot.x - width * side);
      pose.z += 0.51 * support * (foot.z + 0.052);

      // The wrist trails the shoulder. Catch the next pose on the beat,
      // including across the boundary between two different phrases.
      const route = first ? 2 : 3;
      const a = phrase[route][n];
      const b = n < 3 ? phrase[route][n + 1] : phraseAt(bar + 1, part)[route][0];
      const mix = ease(clamp((f - (first ? 0 : 0.07)) / (first ? 0.94 : 0.93)));
      const lag = ease(clamp((f - (first ? 0.075 : 0.135)) / (first ? 0.925 : 0.865)));
      const hand = pose.arms[i];
      const groove = sin(wavePhase - 0.8 + side * 0.51);
      hand.lift = 0.36 + (a[0] + (b[0] - a[0]) * mix - 0.36) * (0.72 + 0.28 * drive)
        + drive * (0.084 * groove + 0.07 * accent);
      hand.sweep = a[1] + (b[1] - a[1]) * mix + 0.115 * groove;
      hand.bend = a[2] + (b[2] - a[2]) * lag + 0.105 * sin(2 * wavePhase - 1.05 + side * 0.24);
      hand.twist = a[3] + (b[3] - a[3]) * lag + 0.09 * groove;
    }
    return pose;
  };
}

export type DancePose = ReturnType<ReturnType<typeof createDanceScore>>;
