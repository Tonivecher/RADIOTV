// Fit a pulse to bass attacks, independently of the slower visual envelope.
// Native audio already supplies a 25 Hz energy track. With Web Audio sample
// the same frequencies locally, so the media element never gets rerouted.
const tau = 2 * Math.PI;
const wrap = (t) => t - Math.round(t);
export function pulseGrid(samples, centre, fps = 25) {
  const count = Math.floor(samples.length / 3);
  const end = Math.min(count, Math.max(14 * fps, Math.round((centre + 7) * fps)));
  const start = Math.max(2, end - 14 * fps);
  let total = 0;
  const peaks = [];
  for (let i = start; i < end; i++) {
    const k = i * 3;
    const rise =
      Math.max(0, samples[k] - samples[k - 3]) +
      0.21 * Math.max(0, samples[k + 1] - samples[k - 2]);
    if (rise < 3) continue;
    const power = rise ** 1.35;
    peaks.push((i + 0.5) / fps, power);
    total += power;
  }
  if (peaks.length < 14 || total < 80) return null;
  let best = 0,
    result = null;
  for (let step = 360; step <= 624; step++) {
    const hz = step / 240;
    let x = 0,
      y = 0;
    for (let i = 0; i < peaks.length; i += 2) {
      const theta = tau * hz * peaks[i];
      x += Math.cos(theta) * peaks[i + 1];
      y += Math.sin(theta) * peaks[i + 1];
    }
    const score = Math.hypot(x, y) / total;
    if (score > best) {
      best = score;
      result = { hz, phase: Math.atan2(y, x) / tau, strength: score };
    }
  }
  return best > 0.14 ? result : null;
}

export function beatClock() {
  let beat = 0,
    hz = 2,
    source = null,
    part = -1,
    grid = null,
    liveTime = 0,
    next = 0;
  const levels = new Uint8Array(3 * 350);
  let count = 0,
    last = 0;
  return function tick(dt, env, audio) {
    const active = audio && !audio.paused && !audio.seeking && audio.readyState >= 3;
    const time = active ? audio.currentTime : 0;
    const data = active ? env?.rhythmData(time) : null;
    let local = time % 60;
    if (data) {
      const slot = Math.floor(local / 3);
      if (data !== source || part !== slot) {
        source = data;
        part = slot;
        grid = pulseGrid(data, local);
      }
      count = 0;
    } else if (active && env) {
      if (source || Math.abs(time - last) > 0.4) {
        count = 0;
        liveTime = time;
        next = time;
        grid = source = null;
      }
      last = time;
      if (time >= next) {
        if (count === 350) {
          levels.copyWithin(0, 3 * 50);
          count -= 50;
          liveTime += 2;
        }
        const raw = env.liveLevel;
        for (let i = 0; i < 3; i++) levels[3 * count + i] = 255 * Math.sqrt(Math.min(1, raw[i]));
        count++;
        next += 0.04;
        if (count >= 75 && count % 25 === 0)
          grid = pulseGrid(levels.subarray(0, count * 3), count / 25);
      }
      local = time - liveTime;
    } else {
      source = grid = null;
      count = 0;
      last = next = 0;
    }
    const goal = grid ? grid.hz * (audio.playbackRate || 1) : active ? hz : 1.75;
    hz += (goal - hz) * (1 - Math.exp(-dt * 2.7));
    const phase = grid ? wrap(local * grid.hz - grid.phase - beat) : 0;
    beat += dt * (hz + Math.max(-0.39, Math.min(0.39, phase * 3.5)));
    return beat;
  };
}
