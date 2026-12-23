import assert from 'node:assert/strict';
import test from 'node:test';
import { radioDsp } from '../src/audio/dspEngine.ts';
import { GrooveEnvelope } from '../src/audio/grooveEnvelope.ts';
import {
  getReactiveAudioEnergy,
  getReactiveAudioState,
  getReactiveSpectrumBins,
  resetReactiveTelemetryForTests,
  updateReactiveAudioState,
} from '../src/audio/reactiveTelemetry.ts';
import { resetSpectrumCacheForTests } from '../src/audio/spectrumCache.ts';

function makeBlock(frames) {
  const out = new Uint8Array(frames.length * 3);
  frames.forEach(([low, mid, high], i) => {
    out[i * 3] = low;
    out[i * 3 + 1] = mid;
    out[i * 3 + 2] = high;
  });
  return out;
}

function octetResponse(bytes) {
  return new Response(bytes, {
    status: 200,
    headers: { 'content-type': 'application/octet-stream' },
  });
}

async function flushAsync() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function withMockEnvironment(fn) {
  return async () => {
    const originalFetch = globalThis.fetch;
    const origIsRunning = radioDsp.isRunning;
    const origIsAttachedTo = radioDsp.isAttachedTo;
    const origGetStereoLevels = radioDsp.getStereoLevels;
    const origGetRawFrequencyBins = radioDsp.getRawFrequencyBins;
    const origReadVinylBands = radioDsp.readVinylBands;

    resetReactiveTelemetryForTests();
    resetSpectrumCacheForTests();

    try {
      await fn();
    } finally {
      globalThis.fetch = originalFetch;
      radioDsp.isRunning = origIsRunning;
      radioDsp.isAttachedTo = origIsAttachedTo;
      radioDsp.getStereoLevels = origGetStereoLevels;
      radioDsp.getRawFrequencyBins = origGetRawFrequencyBins;
      radioDsp.readVinylBands = origReadVinylBands;
      resetReactiveTelemetryForTests();
      resetSpectrumCacheForTests();
    }
  };
}

test('silence frame outputs exact zeros across energy and all 32 bins', withMockEnvironment(async () => {
  const block = makeBlock(Array.from({ length: 10 }, () => [0, 0, 0]));
  globalThis.fetch = async () => octetResponse(block);

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-main',
    setId: 'set-silence',
    isBypassed: true,
    positionSec: 0.12,
    durationSec: 120,
    peaks: [0.8, 0.8, 0.8],
    volume: 1,
  });

  getReactiveAudioEnergy(0);
  await flushAsync();

  const energy = getReactiveAudioEnergy(1.5);
  const bins = getReactiveSpectrumBins(1.5, true);
  assert.equal(energy.level, 0);
  assert.equal(energy.left, 0);
  assert.equal(energy.right, 0);
  assert.equal(bins.length, 32);
  assert.ok(bins.every((v) => v === 0), `expected all zeros, got ${JSON.stringify(bins)}`);
}));

test('quiet breakdown keeps bass low, mids active, and has no fake BPM oscillation', withMockEnvironment(async () => {
  const block = makeBlock(Array.from({ length: 50 }, () => [16, 72, 34]));
  globalThis.fetch = async () => octetResponse(block);

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-dub',
    setId: 'set-break',
    isBypassed: true,
    positionSec: 0.4,
    durationSec: 180,
    peaks: [0.9, 0.9, 0.9],
    volume: 1,
  });

  getReactiveSpectrumBins(0, true);
  await flushAsync();

  const times = [1.0, 1.25, 1.5, 1.9];
  const snapshots = times.map((t) => ({
    energy: getReactiveAudioEnergy(t),
    bins: getReactiveSpectrumBins(t, true),
    state: getReactiveAudioState(t),
  }));

  const first = snapshots[0];
  for (let i = 0; i <= 5; i++) {
    assert.ok(first.bins[i] < 0.12, `expected bass bin ${i} < 0.12, got ${first.bins[i]}`);
  }
  for (let i = 8; i <= 17; i++) {
    assert.ok(first.bins[i] > 0.25, `expected mid bin ${i} > 0.25, got ${first.bins[i]}`);
  }
  assert.ok(first.state.bass < 0.12);
  assert.ok(first.state.mid > 0.25);

  for (const snap of snapshots.slice(1)) {
    assert.deepEqual(snap.energy, first.energy);
    assert.deepEqual(snap.bins, first.bins);
    assert.deepEqual(snap.state, first.state);
  }
}));

test('kick/drop surges bass bins and interpolates smoothly between adjacent 40 ms frames', withMockEnvironment(async () => {
  const block = makeBlock([
    [185, 105, 68],
    [185, 105, 68],
    [0, 0, 0],
    [185, 105, 68],
  ]);
  globalThis.fetch = async () => octetResponse(block);

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-main',
    setId: 'set-kick',
    isBypassed: true,
    positionSec: 0.02, // frame 0
    durationSec: 120,
    peaks: [],
    volume: 1,
  });

  getReactiveSpectrumBins(0, true);
  await flushAsync();

  const kickBins = getReactiveSpectrumBins(1.0, true);
  for (let i = 0; i <= 5; i++) {
    assert.ok(kickBins[i] > 0.7, `expected kick bass bin ${i} > 0.7, got ${kickBins[i]}`);
  }

  // Midway between frame 1 (t=0.06, [185,105,68]) and frame 2 (t=0.10, [0,0,0]) -> t=0.08
  updateReactiveAudioState({ positionSec: 0.08 });
  const midBins = getReactiveSpectrumBins(1.0, true);

  updateReactiveAudioState({ positionSec: 0.10 });
  const zeroBins = getReactiveSpectrumBins(1.0, true);

  assert.ok(zeroBins.every((v) => v === 0));
  assert.ok(midBins[0] > 0.2 && midBins[0] < kickBins[0], `expected interpolated bass bin, got ${midBins[0]}`);
}));

test('shared spectrum cache deduplicates fetches across GrooveEnvelope resets and reactiveTelemetry', withMockEnvironment(async () => {
  const calls = [];
  const block = makeBlock(Array.from({ length: 1500 }, () => [120, 80, 50]));
  globalThis.fetch = async (url) => {
    calls.push(url);
    return octetResponse(block);
  };

  const audio = {
    currentTime: 5.2,
    duration: 180,
    paused: false,
    muted: false,
    seeking: false,
    readyState: 4,
    volume: 1,
  };
  radioDsp.isAttachedTo = () => false;

  const envelope = new GrooveEnvelope();
  const source = {
    channelId: 'ch-shared',
    setId: 42,
    getActiveAudio: () => audio,
  };

  envelope.update(source, 0.016);
  await flushAsync();
  assert.equal(calls.length, 1);

  // Panorama calls envelope.reset() when unmounting during view switch.
  envelope.reset();

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-shared',
    setId: 42,
    isBypassed: true,
    positionSec: 5.2,
    durationSec: 180,
    peaks: [],
    volume: 1,
    getActiveAudio: () => audio,
  });

  const bins = getReactiveSpectrumBins(2.0, true);
  assert.equal(calls.length, 1);
  assert.ok(bins[0] > 0.4);
  assert.ok(envelope.rhythmData(5.2) === undefined);

  envelope.update(source, 0.016);
  assert.equal(calls.length, 1);
  assert.ok(envelope.rhythmData(5.2) instanceof Uint8Array);
  assert.ok(envelope.liveLevel[0] > 0);
}));

test('falls back to interpolated peaks while fetch is pending or failed and switches once resolved', withMockEnvironment(async () => {
  let resolveFetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    }
    return new Response('unavailable', { status: 503 });
  };

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-fallback',
    setId: 'set-pending',
    isBypassed: true,
    positionSec: 50,
    durationSec: 100,
    peaks: [0.2, 0.6, 1.0],
    volume: 1,
  });

  // Pending fetch -> linear peaks interpolation at ratio 0.5 -> peakVal = 0.6 -> level = 0.6 * 0.62 = 0.372
  const pendingEnergy = getReactiveAudioEnergy(0);
  const pendingBins = getReactiveSpectrumBins(0, true);
  assert.ok(Math.abs(pendingEnergy.level - 0.372) < 1e-6);
  assert.ok(pendingBins[0] > pendingBins[31]);
  assert.deepEqual(getReactiveAudioEnergy(1.7), pendingEnergy);

  // Resolve real block -> instant switchover
  resolveFetch(octetResponse(makeBlock(Array.from({ length: 1500 }, () => [0, 0, 0]))));
  await flushAsync();

  const resolvedEnergy = getReactiveAudioEnergy(2.0);
  assert.equal(resolvedEnergy.level, 0);
  assert.ok(getReactiveSpectrumBins(2.0, true).every((v) => v === 0));

  // Failed fetch on a new stream stays cleanly on peaks fallback
  updateReactiveAudioState({ channelId: 'ch-fail', setId: 'set-503', positionSec: 0 });
  getReactiveAudioEnergy(0);
  await flushAsync();
  const failedEnergy = getReactiveAudioEnergy(0);
  assert.ok(Math.abs(failedEnergy.level - 0.2 * 0.62) < 1e-6);
}));

test('switches instantaneously between live DSP and 25 Hz bypass even while radioDsp.isRunning stays true', withMockEnvironment(async () => {
  const block = makeBlock(Array.from({ length: 50 }, () => [185, 20, 10]));
  globalThis.fetch = async () => octetResponse(block);

  const fakeAudio = {
    currentTime: 0.4,
    duration: 120,
    paused: false,
    muted: false,
    seeking: false,
    readyState: 4,
    volume: 1,
  };
  const dspBins = Array.from({ length: 32 }, (_, i) => (i === 20 ? 0.88 : 0.01));

  radioDsp.isRunning = () => true;
  radioDsp.isAttachedTo = (el) => el === fakeAudio;
  radioDsp.getStereoLevels = () => ({ rmsL: 0.1, rmsR: 0.05, peakL: 0.2, peakR: 0.1 });
  radioDsp.getRawFrequencyBins = () => dspBins;

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-dsp',
    setId: 'set-dsp',
    isBypassed: false,
    positionSec: 0.4,
    durationSec: 120,
    peaks: [],
    volume: 1,
    getActiveAudio: () => fakeAudio,
  });

  const liveEnergy = getReactiveAudioEnergy(1.0);
  const liveBins = getReactiveSpectrumBins(1.0, true);
  assert.ok(Math.abs(liveEnergy.left - 0.26) < 1e-6);
  assert.ok(Math.abs(liveEnergy.right - 0.13) < 1e-6);
  assert.deepEqual(liveBins, dspBins);

  // Toggle back to Bypass while radioDsp.isRunning() remains true
  updateReactiveAudioState({ isBypassed: true });
  getReactiveSpectrumBins(1.0, true);
  await flushAsync();

  const bypassEnergy = getReactiveAudioEnergy(1.0);
  const bypassBins = getReactiveSpectrumBins(1.0, true);
  assert.ok(bypassEnergy.level > 0.75);
  assert.ok(bypassBins[0] > 0.75);
  assert.ok(bypassBins[20] < 0.2);

  // Re-engage DSP, but if audio is detached/paused it still falls back to 25 Hz spectrum
  updateReactiveAudioState({ isBypassed: false });
  radioDsp.isAttachedTo = () => false;
  const detachedBins = getReactiveSpectrumBins(1.0, true);
  assert.deepEqual(detachedBins, bypassBins);
}));

test('prefetches next minute near boundary, interpolates across minute seam, and aborts on stream switch', withMockEnvironment(async () => {
  const calls = [];
  const signals = [];
  const part0 = makeBlock(Array.from({ length: 1500 }, () => [0, 0, 0]));
  const part1 = makeBlock(Array.from({ length: 1500 }, () => [185, 105, 68]));

  globalThis.fetch = async (url, init) => {
    calls.push(url);
    signals.push(init?.signal);
    if (url.endsWith('/ch-a/set-1/0')) return octetResponse(part0);
    if (url.endsWith('/ch-a/set-1/1')) return octetResponse(part1);
    return new Promise(() => {});
  };

  updateReactiveAudioState({
    isPlaying: true,
    channelId: 'ch-a',
    setId: 'set-1',
    isBypassed: true,
    positionSec: 59.99, // frame 1499.25 -> 25% into minute 1 frame 0
    durationSec: 180,
    peaks: [],
    volume: 1,
  });

  getReactiveSpectrumBins(0, true);
  await flushAsync();

  assert.deepEqual(calls, [
    '/api/radio/spectrum/ch-a/set-1/0',
    '/api/radio/spectrum/ch-a/set-1/1',
  ]);
  const seamBins = getReactiveSpectrumBins(0, true);
  assert.ok(seamBins[0] > 0.1 && seamBins[0] < 0.25, `expected cross-minute blend (~0.166), got ${seamBins[0]}`);

  // Switching to a different stream aborts its in-flight fetch on next switch
  updateReactiveAudioState({ channelId: 'ch-b', setId: 'set-2', positionSec: 0 });
  getReactiveSpectrumBins(0, true);
  assert.equal(calls.length, 3);
  const chBSignal = signals[2];
  assert.equal(chBSignal.aborted, false);

  updateReactiveAudioState({ channelId: 'ch-c', setId: 'set-3', positionSec: 0 });
  getReactiveSpectrumBins(0, true);
  assert.equal(chBSignal.aborted, true);
}));
