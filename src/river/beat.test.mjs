import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeMusicalPhase, beatClock, pulseGrid } from './beat.js';

function makeTrack(segments, fps = 25) {
  let totalFrames = 0;
  for (const [sec] of segments) totalFrames += Math.round(sec * fps);
  const out = new Uint8Array(totalFrames * 3);
  let cursor = 0;
  for (const [sec, low, mid, high] of segments) {
    const n = Math.round(sec * fps);
    for (let i = 0; i < n; i++) {
      out[cursor * 3] = Math.round(Math.min(1, Math.max(0, low)) * 255);
      out[cursor * 3 + 1] = Math.round(Math.min(1, Math.max(0, mid)) * 255);
      out[cursor * 3 + 2] = Math.round(Math.min(1, Math.max(0, high)) * 255);
      cursor++;
    }
  }
  return out;
}

test('pulseGrid remains intact and detects a steady 120 BPM kick track', () => {
  const fps = 25;
  const frames = 20 * fps;
  const data = new Uint8Array(frames * 3);
  for (let i = 0; i < frames; i++) {
    const t = i / fps;
    const beatFrac = t * 2 - Math.floor(t * 2);
    const kick = beatFrac < 0.2 ? 0.9 - beatFrac * 2.5 : 0.12;
    data[i * 3] = Math.round(kick * 255);
    data[i * 3 + 1] = Math.round((0.3 + kick * 0.2) * 255);
    data[i * 3 + 2] = Math.round(0.25 * 255);
  }
  const grid = pulseGrid(data, 10, fps);
  assert(grid !== null);
  assert(Math.abs(grid.hz - 2) < 0.08, `expected ~2 Hz, got ${grid.hz}`);
});

test('analyzeMusicalPhase classifies groove, breakdown, build with timeToDrop, and drop', () => {
  const track = makeTrack([
    [12, 0.7, 0.45, 0.35], // steady groove
    [5, 0.12, 0.5, 0.42],  // breakdown
    [2, 0.16, 0.72, 0.6],  // rising build before drop at t=19
    [8, 0.82, 0.55, 0.45], // drop
  ]);

  const groove = analyzeMusicalPhase(track, 6, 25);
  assert.equal(groove.phase, 'groove');
  assert.equal(groove.hasLookahead, true);
  assert.equal(groove.timeToDrop, null);

  const preBreak = analyzeMusicalPhase(track, 11.4, 25);
  assert.equal(preBreak.phase, 'breakdown');

  const breakdown = analyzeMusicalPhase(track, 14, 25);
  assert.equal(breakdown.phase, 'breakdown');
  assert(breakdown.lowRatio < 0.64);
  assert(breakdown.confidence > 0.6);

  const build = analyzeMusicalPhase(track, 17.9, 25);
  assert.equal(build.phase, 'build');
  assert(build.timeToDrop !== null, 'expected lookahead timeToDrop during build');
  assert(build.timeToDrop >= 0.9 && build.timeToDrop <= 1.35, `unexpected timeToDrop ${build.timeToDrop}`);

  const drop = analyzeMusicalPhase(track, 19.3, 25);
  assert.equal(drop.phase, 'drop');
  assert(drop.lowRatio >= 0.92);
  assert(drop.confidence > 0.65);

  const empty = analyzeMusicalPhase(null, 0);
  assert.equal(empty.phase, 'groove');
  assert.equal(empty.confidence, 0);
  assert.equal(empty.hasLookahead, false);
});

test('analyzeMusicalPhase crosses minute boundaries seamlessly using nextSamples', () => {
  const part0 = makeTrack([
    [56, 0.68, 0.42, 0.34],
    [4, 0.14, 0.66, 0.56], // breakdown/build right up to 60.0s
  ]);
  const part1 = makeTrack([
    [8, 0.85, 0.55, 0.45], // drop begins right at 60.0s
  ]);
  const res = analyzeMusicalPhase(part0, 59.0, 25, part1);
  assert.equal(res.hasLookahead, true);
  assert.equal(res.phase, 'build');
  assert(res.timeToDrop !== null);
  assert(res.timeToDrop >= 0.85 && res.timeToDrop <= 1.25, `expected ~1.0s, got ${res.timeToDrop}`);
});

test('beatClock exposes music state with hysteresis, drop latching, boundary nextData and paused reset', () => {
  const part0 = makeTrack([
    [50, 0.68, 0.44, 0.34],
    [6, 0.12, 0.5, 0.4],  // breakdown 50..56
    [2, 0.15, 0.72, 0.6], // build 56..58
    [2, 0.84, 0.55, 0.45], // drop 58..60
  ]);
  const part1 = makeTrack([
    [10, 0.8, 0.5, 0.42], // continues drop/groove past minute boundary
  ]);
  const env = {
    liveLevel: [0.5, 0.3, 0.2],
    rhythmData: (t) => (t < 60 ? part0 : part1),
  };
  const tick = beatClock();
  const audio = { paused: true, seeking: false, readyState: 4, currentTime: 0, duration: 120, playbackRate: 1 };

  tick(1 / 60, env, audio);
  assert.equal(tick.music.playing, false);
  assert.equal(tick.music.phase, 'groove');
  assert.equal(tick.music.confidence, 0);
  assert.equal(tick.music.energy, 0);
  assert.equal(tick.music.timeToDrop, null);
  assert.equal(tick.music.dropAge, Infinity);
  assert.equal(tick.music.dropPulse, 0);
  assert.equal(tick.music.data, null);
  assert.equal(tick.music.nextData, null);

  audio.paused = false;
  audio.currentTime = 46;
  const phases = new Set();
  let sawDropLatch = false;
  let sawNextData = false;
  for (let i = 0; i < 18 * 25; i++) {
    audio.currentTime = 46 + i / 25;
    tick(1 / 25, env, audio);
    phases.add(tick.music.phase);
    if (tick.music.phase === 'drop' && tick.music.dropAge === 0) {
      sawDropLatch = true;
      assert.equal(tick.music.dropPulse, 1);
    }
    if (audio.currentTime >= 58.1 && audio.currentTime < 59.9 && tick.music.nextData === part1) {
      sawNextData = true;
    }
    assert.equal(tick.music.playing, true);
    assert(Math.abs(tick.music.progress - audio.currentTime / 120) < 1e-6);
  }
  assert(phases.has('groove') && phases.has('breakdown') && phases.has('build') && phases.has('drop'));
  assert(sawDropLatch, 'expected drop to latch with dropAge = 0');
  assert(sawNextData, 'expected nextData to cross minute boundary');

  // Verify drop hold decays cleanly after ~3.6s without immediately re-latching
  audio.currentTime = 62;
  tick(1 / 25, env, audio);
  assert(tick.music.dropPulse < 0.2);

  // Fallback mode without rhythmData
  const fbEnv = { liveLevel: [0.64, 0.36, 0.16], rhythmData: () => null };
  const fbTick = beatClock();
  const fbAudio = { paused: false, seeking: false, readyState: 4, currentTime: 0, duration: 0, playbackRate: 1 };
  fbTick(0.04, fbEnv, fbAudio);
  assert.equal(fbTick.music.playing, true);
  assert.equal(fbTick.music.confidence, 0.4);
  assert(fbTick.music.energy > 0.3);
  for (let i = 1; i <= 40; i++) {
    fbAudio.currentTime = i * 0.04;
    fbTick(0.04, fbEnv, fbAudio);
  }
  assert(fbTick.music.confidence > 0.4);

  // Pause resets cleanly
  audio.paused = true;
  tick(1 / 60, env, audio);
  assert.equal(tick.music.playing, false);
  assert.equal(tick.music.confidence, 0);
  assert.equal(tick.music.dropPulse, 0);
  assert.equal(tick.music.data, null);
});
