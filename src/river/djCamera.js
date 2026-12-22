import { Euler, MathUtils, Vector3 } from 'three';
import { djMark } from './djSet.js';
import { LAP } from './travelling.js';
import { departure, lane, shipMotion, voyage, voyagePeriod } from './voyage.js';

const { lerp, smoothstep } = MathUtils;
const take = 4;
const inserts = [
  { at: 14, cue: 0.26, views: ['face', 'hands', 'floor'] },
  { at: 106.3, cue: 0.25, views: ['face', 'hands'], reverse: true },
  { after: 1, cue: 4.22, views: ['hands', 'floor'] },
  { after: 3, cue: 6.05, views: ['face', 'floor'] },
  { after: 5, cue: 0.28, views: ['face', 'hands', 'floor'], reverse: true },
];
export const broadcastPeriod = voyagePeriod + inserts.reduce((n, shot) => n + shot.views.length * take, 0);

// Hold the travelling camera off air. Resume on the same frame so no dancer,
// conversation or stunt is skipped. The three rail joins vary with each train.
function schedule(run, lap) {
  const { shots } = run(lap * LAP, 1);
  let offset = lap * broadcastPeriod;
  return inserts.map((shot) => {
    const start = (shot.at ?? departure + shots[shot.after].end) + offset;
    const duration = shot.views.length * take;
    offset += duration;
    return { ...shot, start, duration };
  });
}

// The three dolly tracks are in the same local metres as the hands and
// decks. Transform both ends of the sightline with the rocking liner.
function boothCamera() {
  const eye = new Vector3(), aim = new Vector3(), frame = new Euler();
  const heading = new Euler(0, djMark.heading, 0);
  const mark = new Vector3(djMark.x, djMark.y + djMark.lift, djMark.z);
  return (s, view, progress, aspect, pan, ambient, water) => {
    const portrait = 1 - smoothstep(aspect, 0.48, 1.37);
    const narrow = 1 - smoothstep(aspect, 0.39, 0.51);
    const k = lerp(progress, smoothstep(progress, 0, 1), 0.36);
    if (view === 'face') {
      eye.set(lerp(0.47 - 0.71 * k, 0.31 - 0.39 * k, portrait), 1.81, 1.27 + 0.12 * portrait);
      aim.set(0.009 * portrait, 1.638, 0.05 + 0.056 * portrait);
      s.fov = 30 + 13 * portrait + 6 * narrow;
    } else if (view === 'hands') {
      eye.set(0.24 - 0.62 * k, 1.83, 0.976);
      // Follow the exchange from the left wheel to the right performance pad.
      const pad = smoothstep(progress, 0.59, 0.84);
      aim.set(lerp(-0.03 - 0.13 * k, -0.085, portrait) + 0.085 * pad, 1.12, 0.364);
      // Pull back along the lens axis to retain both wrists on a phone.
      eye.lerp(aim, -0.86 * portrait - 0.3 * narrow - 0.08 * (1 - smoothstep(aspect, 1.35, 1.68)));
      s.fov = 41 + 17 * portrait + 6 * narrow;
    } else {
      eye.set(lerp(0.42 + 0.45 * k, 0.116 + 0.15 * k, portrait), 2.095 + 0.18 * k, -0.815 - 0.14 * portrait);
      aim.set(0.02 + 0.024 * portrait, 1.21 + 0.21 * portrait, 1.97);
      s.fov = 64 + 9 * portrait;
    }
    const sway = shipMotion(ambient);
    frame.set(sway.pitch, Math.PI, sway.roll, 'YXZ');
    eye.applyEuler(heading).add(mark).applyEuler(frame);
    aim.applyEuler(heading).add(mark).applyEuler(frame);
    s.cameraX = s.shipX + eye.x;
    s.eye = water + sway.heave + eye.y;
    s.cameraZ = lane + eye.z;
    eye.sub(aim);
    s.angle = Math.atan2(eye.x, eye.z) + 0.1 * Math.min(aspect, 1.8) * pan;
    s.pitch = Math.atan2(-eye.y, Math.hypot(eye.x, eye.z));
    s.roll = 0;
    s.near = 0.06;
    s.horizon = view === 'hands' ? 0.55 - 0.035 * portrait : 0.5;
    s.focus = s.close = 0;
    s.reveal = 1;
    s.formLift = 0.08 + 0.015 * portrait;
    s.djView = view;
  };
}

export function broadcast(run) {
  const frame = boothCamera();
  let lastLap, cuts, previousView, pinnedAt, pause = 0;
  return (t, aspect, pan, ambient, water, camera = 'auto') => {
    const lap = Math.floor(t / broadcastPeriod);
    if (lap !== lastLap) {
      cuts = schedule(run, lap);
      lastLap = lap;
    }
    let route = t - lap * (broadcastPeriod - voyagePeriod);
    let insert;
    for (const cut of cuts) {
      if (t < cut.start) break;
      if (t < cut.start + cut.duration) {
        insert = cut;
        route -= t - cut.start;
        break;
      }
      route -= cut.duration;
    }
    const s = voyage(run, route, aspect, pan, ambient, water);
    const a = s.voyageTime;
    let cue = a;
    if (insert) {
      const elapsed = t - insert.start;
      const i = Math.floor(elapsed / take);
      const progress = elapsed / take - i;
      cue = insert.cue + elapsed;
      s.cameraSpeed = 0;
      const view = insert.views[i];
      frame(s, view, insert.reverse && view !== 'hands' ? 1 - progress : progress, aspect, pan, ambient, water);
    } else if (a >= 52.75 && a < 56.35) {
      // Leave room for the DJ's line and the front view of the raised arm.
      frame(s, 'hands', (a - 52.75) / 3.6, aspect, pan, ambient, water);
    } else if (a >= 59.15 && a < 63.55) {
      frame(s, 'floor', (a - 59.15) / 4.4, aspect, pan, ambient, water);
    }
    // Let a stopped shot keep playing. Rejoin the score on the next cut,
    // so a pause on the portrait never pushes the hand shot past the mix.
    const view = s.djView ?? (a >= 44 && a < 66 ? 'stage' : 'voyage');
    if (view !== previousView) {
      previousView = view;
      pause = ambient - t;
    }
    s.boothTime = cue + (ambient - t - pause);
    // Keep the cue clock shared across manual cuts. Pinning the current
    // dolly shot preserves its exact framing, including an off-centre lens.
    if (camera === 'auto') {
      pinnedAt = undefined;
    } else {
      pinnedAt ??= ambient;
      s.partyTime = a + (ambient - pinnedAt);
      s.cameraSpeed = 0;
      if (camera !== s.djView) frame(s, camera, 0.5, aspect, pan, ambient, water);
    }
    return s;
  };
}
