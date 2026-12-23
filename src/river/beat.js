// Fit a pulse to bass attacks, independently of the slower visual envelope.
// Native audio already supplies a 25 Hz energy track. With Web Audio sample
// the same frequencies locally, so the media element never gets rerouted.
const tau = 2 * Math.PI;
const wrap = (t) => t - Math.round(t);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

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

export function analyzeMusicalPhase(samples, localSec, fps = 25, nextSamples = null) {
  const count = samples ? Math.floor(samples.length / 3) : 0;
  const nextCount = nextSamples && nextSamples !== samples ? Math.floor(nextSamples.length / 3) : 0;
  const totalCount = count + nextCount;
  if (!count || !Number.isFinite(localSec) || localSec < 0) {
    return {
      phase: 'groove',
      confidence: 0,
      energy: 0,
      lowRatio: 1,
      upperRatio: 1,
      timeToDrop: null,
      hasLookahead: false,
    };
  }
  const mean = (fromSec, toSec) => {
    const start = Math.max(0, Math.floor((localSec + fromSec) * fps));
    const end = Math.min(totalCount - 1, Math.ceil((localSec + toSec) * fps));
    let lo = 0,
      mid = 0,
      hi = 0,
      n = 0;
    for (let idx = start; idx <= end; idx++) {
      const src = idx < count ? samples : nextSamples;
      const k = (idx < count ? idx : idx - count) * 3;
      lo += src[k];
      mid += src[k + 1];
      hi += src[k + 2];
      n++;
    }
    if (!n) return { lo: 0, mid: 0, hi: 0, n: 0 };
    const inv = 1 / (n * 255);
    return { lo: lo * inv, mid: mid * inv, hi: hi * inv, n };
  };

  const base = mean(-10, 4);
  const past = mean(-2.0, -0.2);
  const cur = mean(-0.25, 0.25);
  const ahead = mean(0.5, 2.0);
  const hasLookahead = ahead.n >= 12;

  const curLow = cur.lo,
    curMid = cur.mid,
    curHigh = cur.hi;
  const baseLow = base.lo,
    baseMid = base.mid,
    baseHigh = base.hi;
  const pastLow = past.n ? past.lo : curLow;
  const aheadLow = ahead.n ? ahead.lo : curLow;

  const curUpper = 0.65 * curMid + 0.35 * curHigh;
  const baseUpper = 0.65 * baseMid + 0.35 * baseHigh;
  const pastUpper = past.n ? 0.65 * past.mid + 0.35 * past.hi : curUpper;

  const lowDenom = Math.max(0.08, baseLow);
  const lowRatio = curLow / lowDenom;
  const upperRatio = curUpper / Math.max(0.06, baseUpper);
  const pastLowRatio = pastLow / lowDenom;
  const aheadLowRatio = aheadLow / lowDenom;
  const upperRise = curUpper - pastUpper;
  const energy = clamp(0.55 * curLow + 0.3 * curMid + 0.15 * curHigh, 0, 1);
  const aheadEnergy = clamp(0.55 * aheadLow + 0.3 * ahead.mid + 0.15 * ahead.hi, 0, 1);

  let timeToDrop = null;
  if (hasLookahead && curLow < 0.85 * baseLow && baseLow >= 0.12) {
    const start = Math.max(0, Math.ceil((localSec + 0.2) * fps));
    const end = Math.min(totalCount - 1, Math.floor((localSec + 2.0) * fps));
    const threshold = 0.85 * baseLow;
    for (let idx = start; idx <= end; idx++) {
      const src = idx < count ? samples : nextSamples;
      const k = (idx < count ? idx : idx - count) * 3;
      if (src[k] / 255 >= threshold) {
        timeToDrop = clamp((idx + 0.5) / fps - localSec, 0.2, 2.0);
        break;
      }
    }
  }

  const isDrop =
    curLow >= 0.22 &&
    lowRatio >= 0.92 &&
    (pastLowRatio < 0.68 || curLow - pastLow > Math.max(0.12, baseLow * 0.34));
  const isBuild =
    (hasLookahead &&
      lowRatio < 0.78 &&
      aheadLowRatio >= 0.88 &&
      aheadLow - curLow > Math.max(0.08, baseLow * 0.22)) ||
    (lowRatio < 0.82 &&
      upperRatio > 0.72 &&
      (upperRise > 0.06 || (hasLookahead && aheadEnergy > energy + 0.05)));
  const isBreakdown =
    (lowRatio < 0.64 && upperRatio >= 0.42 && curMid + curHigh > 0.08) ||
    (hasLookahead && aheadLowRatio < 0.58 && curLow > aheadLow + 0.08 && upperRatio >= 0.4);

  let phase = 'groove';
  let confidence = baseLow < 0.03 && baseUpper < 0.03 ? 0.2 : clamp(0.45 + 0.5 * Math.min(1, cur.n / 12), 0, 1);
  if (isDrop) {
    phase = 'drop';
    const jump = clamp((curLow - pastLow) / Math.max(0.12, baseLow * 0.45), 0, 1);
    confidence = clamp(0.65 + 0.35 * jump, 0, 1);
  } else if (isBuild) {
    phase = 'build';
    const rise = clamp(Math.max(upperRise * 4, (aheadLow - curLow) * 2.5), 0, 1);
    confidence = clamp(0.6 + 0.4 * rise, 0, 1);
  } else if (isBreakdown) {
    phase = 'breakdown';
    const dip = clamp((0.75 - Math.min(lowRatio, aheadLowRatio)) / 0.5, 0, 1);
    confidence = clamp(0.6 + 0.4 * dip, 0, 1);
  }

  return { phase, confidence, energy, lowRatio, upperRatio, timeToDrop, hasLookahead };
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
    last = 0,
    lastTrackTime = 0,
    statePhase = 'groove',
    phaseAge = 0,
    dropAge = Infinity,
    dropArmed = true;
  const music = {
    phase: 'groove',
    confidence: 0,
    energy: 0,
    lowRatio: 1,
    timeToDrop: null,
    dropAge: Infinity,
    dropPulse: 0,
    playing: false,
    trackTime: 0,
    duration: 0,
    progress: 0,
    data: null,
    nextData: null,
    localTime: 0,
  };
  function tick(dt, env, audio) {
    const active = Boolean(audio && !audio.paused && !audio.seeking && audio.readyState >= 3);
    const time = active ? audio.currentTime : 0;
    const data = active ? (env?.rhythmData(time) ?? null) : null;
    const rawNext = data ? (env?.rhythmData(time + 2) ?? null) : null;
    const nextData = rawNext && rawNext !== data ? rawNext : null;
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

    if (active) {
      if (Math.abs(time - lastTrackTime) > 1.5) {
        statePhase = 'groove';
        phaseAge = 0;
        dropAge = Infinity;
        dropArmed = true;
      }
      lastTrackTime = time;
      let analysis;
      if (data) {
        analysis = analyzeMusicalPhase(data, local, 25, nextData);
      } else if (count >= 35) {
        analysis = analyzeMusicalPhase(levels.subarray(0, count * 3), count / 25, 25, null);
      } else {
        const raw = env?.liveLevel;
        const lo = raw ? Math.sqrt(Math.min(1, raw[0] || 0)) : 0;
        const mid = raw ? Math.sqrt(Math.min(1, raw[1] || 0)) : 0;
        const hi = raw ? Math.sqrt(Math.min(1, raw[2] || 0)) : 0;
        analysis = {
          phase: 'groove',
          confidence: 0.4,
          energy: clamp(0.55 * lo + 0.3 * mid + 0.15 * hi, 0, 1),
          lowRatio: 1,
          timeToDrop: null,
        };
      }
      const step = Math.max(0, dt);
      phaseAge += step;
      if (Number.isFinite(dropAge)) dropAge += step;
      const rawPhase = analysis.phase;
      if (rawPhase !== 'drop' || analysis.lowRatio < 0.78) dropArmed = true;
      if (statePhase === 'drop') {
        if (dropAge >= 3.6 || analysis.lowRatio < 0.72) {
          statePhase = rawPhase === 'drop' ? 'groove' : rawPhase;
          phaseAge = 0;
        }
      } else if (rawPhase === 'drop' && (dropArmed || dropAge >= 6)) {
        statePhase = 'drop';
        phaseAge = 0;
        dropAge = 0;
        dropArmed = false;
      } else if (statePhase === 'breakdown') {
        if (rawPhase === 'build') {
          statePhase = 'build';
          phaseAge = 0;
        } else if (rawPhase === 'groove' && phaseAge >= 1.2) {
          statePhase = 'groove';
          phaseAge = 0;
        }
      } else if (statePhase === 'build') {
        if (rawPhase !== 'build' && phaseAge >= 0.6) {
          statePhase = rawPhase;
          phaseAge = 0;
        }
      } else if (rawPhase !== statePhase) {
        statePhase = rawPhase;
        phaseAge = 0;
      }
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      music.phase = statePhase;
      music.confidence = analysis.confidence;
      music.energy = analysis.energy;
      music.lowRatio = analysis.lowRatio;
      music.timeToDrop = analysis.timeToDrop;
      music.dropAge = dropAge;
      music.dropPulse = Number.isFinite(dropAge) ? Math.exp(-dropAge / 1.4) : 0;
      music.playing = true;
      music.trackTime = time;
      music.duration = duration;
      music.progress = duration > 0 ? clamp(time / duration, 0, 1) : (time % 240) / 240;
      music.data = data;
      music.nextData = nextData;
      music.localTime = data ? local : count / 25;
    } else {
      statePhase = 'groove';
      phaseAge = 0;
      dropAge = Infinity;
      dropArmed = true;
      lastTrackTime = 0;
      music.phase = 'groove';
      music.confidence = 0;
      music.energy = 0;
      music.lowRatio = 1;
      music.timeToDrop = null;
      music.dropAge = Infinity;
      music.dropPulse = 0;
      music.playing = false;
      music.trackTime = 0;
      music.duration = 0;
      music.progress = 0;
      music.data = null;
      music.nextData = null;
      music.localTime = 0;
    }
    return beat;
  }
  tick.music = music;
  return tick;
}
