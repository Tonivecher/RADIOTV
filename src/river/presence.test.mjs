import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestList } from './deck.js';
import { createPresenceTracker, presenceCrowdWave, sampleHeatmap } from './presence.js';

const baseSnapshot = (overrides = {}) => ({
  channelKey: 'ch-main:set-1',
  heatmap: [0, 0.5, 1, 0.25],
  durationSec: 300,
  positionSec: 0,
  impulseSeq: 4,
  impulseKind: 'moment',
  impulseWeight: 1,
  ...overrides,
});

test('sampleHeatmap interpolates adjacent segments and rejects invalid input', () => {
  assert.equal(sampleHeatmap([], 10, 100), 0);
  assert.equal(sampleHeatmap(null, 10, 100), 0);
  assert.equal(sampleHeatmap([0.2, 0.8], Number.NaN, 100), 0);
  assert.equal(sampleHeatmap([0.2, 0.8], 50, 0), 0);
  assert.equal(sampleHeatmap([0.2, 0.8], 50, -10), 0);
  assert.equal(sampleHeatmap([1.4], 0, 100), 1);
  assert.equal(sampleHeatmap([-0.3], 0, 100), 0);
  assert.equal(sampleHeatmap([Number.NaN, 0.8], 50, 100), 0.4);

  const map = [0, 0.4, 1, 0.2];
  assert.equal(sampleHeatmap(map, -20, 300), 0);
  assert.equal(sampleHeatmap(map, 0, 300), 0);
  assert(Math.abs(sampleHeatmap(map, 50, 300) - 0.2) < 1e-6);
  assert(Math.abs(sampleHeatmap(map, 100, 300) - 0.4) < 1e-6);
  assert(Math.abs(sampleHeatmap(map, 150, 300) - 0.7) < 1e-6);
  assert(Math.abs(sampleHeatmap(map, 200, 300) - 1) < 1e-6);
  assert(Math.abs(sampleHeatmap(map, 250, 300) - 0.6) < 1e-6);
  assert(Math.abs(sampleHeatmap(map, 300, 300) - 0.2) < 1e-6);
  assert(Math.abs(sampleHeatmap(map, 400, 300) - 0.2) < 1e-6);
});

test('createPresenceTracker ignores initial impulseSeq and reacts to new SSE impulses', () => {
  const tracker = createPresenceTracker();
  const initial = tracker.update(1 / 60, baseSnapshot({ impulseSeq: 7, heatmap: [] }), 0, false);
  assert.equal(initial.impulse, 0);
  assert.equal(initial.lightBoost, 0);
  assert.equal(initial.waveStrength, 0);

  const moment = tracker.update(
    1 / 60,
    baseSnapshot({ impulseSeq: 8, impulseKind: 'moment', impulseWeight: 1.0, heatmap: [] }),
    10,
    false
  );
  assert.equal(moment.kind, 'moment');
  assert.equal(moment.impulse, 1);
  assert(Math.abs(moment.lightBoost - 0.65) < 1e-6);
  assert.equal(moment.waveStrength, 1);

  const afterHalf = tracker.update(
    1.4,
    baseSnapshot({ impulseSeq: 8, impulseKind: 'moment', impulseWeight: 1.0, heatmap: [] }),
    11.4,
    false
  );
  assert(Math.abs(afterHalf.impulse - Math.exp(-1.4 / 2.8)) < 1e-4);

  const reaction = tracker.update(
    1 / 60,
    baseSnapshot({ impulseSeq: 9, impulseKind: 'reaction', impulseWeight: 0.6, heatmap: [] }),
    11.5,
    false
  );
  assert.equal(reaction.kind, 'reaction');
  assert(reaction.impulse >= 0.6 && reaction.impulse <= 1);
  assert(reaction.waveAge < 0.05);

  tracker.reset();
  const afterReset = tracker.update(
    1 / 60,
    baseSnapshot({ impulseSeq: 42, impulseKind: 'like', impulseWeight: 0.7, heatmap: [] }),
    0,
    false
  );
  assert.equal(afterReset.impulse, 0);
  assert.equal(afterReset.lightBoost, 0);

  const like = tracker.update(
    1 / 60,
    baseSnapshot({ impulseSeq: 43, impulseKind: 'like', impulseWeight: 0.7, heatmap: [] }),
    0,
    false
  );
  assert.equal(like.kind, 'like');
  assert.equal(like.impulse, 0.7);
});

test('createPresenceTracker decays impulses to zero and resets on channel change without flash', () => {
  const tracker = createPresenceTracker();
  tracker.update(1 / 60, baseSnapshot({ impulseSeq: 1, heatmap: [] }), 0, false);
  tracker.update(1 / 60, baseSnapshot({ impulseSeq: 2, impulseWeight: 1.0, heatmap: [] }), 0, false);

  let state;
  for (let i = 0; i < 400; i++) {
    state = tracker.update(0.05, baseSnapshot({ impulseSeq: 2, impulseWeight: 1.0, heatmap: [] }), i * 0.05, false);
  }
  assert.equal(state.impulse, 0);
  assert.equal(state.waveStrength, 0);
  assert.equal(state.lightBoost, 0);

  // Trigger another impulse, then switch channelKey with a higher monotonic impulseSeq.
  const hot = tracker.update(
    1 / 60,
    baseSnapshot({ impulseSeq: 3, impulseWeight: 1.0, heatmap: [1, 1] }),
    10,
    false
  );
  assert(hot.impulse === 1 && hot.lightBoost > 0.6);

  const switched = tracker.update(
    1 / 60,
    baseSnapshot({ channelKey: 'ch-second:set-9', impulseSeq: 4, impulseWeight: 1.0, heatmap: [] }),
    0,
    false
  );
  assert.equal(switched.heat, 0);
  assert.equal(switched.impulse, 0);
  assert.equal(switched.waveStrength, 0);
  assert.equal(switched.lightBoost, 0);
});

test('createPresenceTracker smooths heatmap faster upward than downward and enforces reduced mode cap', () => {
  const tracker = createPresenceTracker();
  const hotSnap = baseSnapshot({ heatmap: [1, 1], impulseSeq: 1 });
  const coldSnap = baseSnapshot({ heatmap: [0, 0], impulseSeq: 1 });
  tracker.update(0, coldSnap, 0, false);

  const rose = tracker.update(1.4, hotSnap, 10, false);
  assert(Math.abs(rose.heat - (1 - Math.exp(-1))) < 1e-4);

  const trackerDown = createPresenceTracker();
  trackerDown.update(0, hotSnap, 0, false);
  for (let i = 0; i < 200; i++) trackerDown.update(0.1, hotSnap, 10, false);
  const peak = trackerDown.update(0, hotSnap, 10, false).heat;
  assert(peak > 0.999);
  const fell = trackerDown.update(1.4, coldSnap, 10, false);
  assert(peak - fell.heat < rose.heat, 'downward smoothing must be slower than upward smoothing');

  const reduced = createPresenceTracker();
  reduced.update(0, baseSnapshot({ impulseSeq: 10, heatmap: [1, 1] }), 0, true);
  // First step of a new impulse in reduced mode must stay gentle (no sharp flash).
  const firstFrame = reduced.update(
    1 / 60,
    baseSnapshot({ impulseSeq: 11, impulseWeight: 1.0, heatmap: [1, 1] }),
    0,
    true
  );
  assert.equal(firstFrame.reduced, true);
  assert.equal(firstFrame.waveStrength, 0);
  assert(firstFrame.lightBoost < 0.05);

  let steady;
  for (let i = 0; i < 120; i++) {
    steady = reduced.update(
      0.1,
      baseSnapshot({ impulseSeq: 11, impulseWeight: 1.0, heatmap: [1, 1] }),
      0,
      true
    );
  }
  assert(steady.lightBoost > 0 && steady.lightBoost <= 0.5);
  assert.equal(steady.waveStrength, 0);
  assert.equal(presenceCrowdWave({ role: 'dance', index: 0, phase: 0 }, steady), 0);

  let faded;
  for (let i = 0; i < 300; i++) {
    faded = reduced.update(
      0.1,
      baseSnapshot({ impulseSeq: 11, impulseWeight: 1.0, heatmap: [0, 0] }),
      0,
      true
    );
  }
  assert.equal(faded.impulse, 0);
  assert.equal(faded.lightBoost, 0);
});

test('presenceCrowdWave stays localized to dancers, respects reduced mode and spreads across waveAge', () => {
  const cast = guestList();
  const dancers = cast.filter((g) => g.role === 'dance');
  const others = cast.filter((g) => g.role !== 'dance');
  assert(dancers.length > 20 && others.length > 0);

  const heatOnly = {
    heat: 1,
    impulse: 0,
    lightBoost: 0.45,
    warmth: 0.45,
    kind: 'moment',
    waveAge: 4.5,
    waveStrength: 0,
    originPhase: 0,
    reduced: false,
  };
  for (const guest of others) {
    assert.equal(presenceCrowdWave(guest, heatOnly), 0);
  }
  const activeHeat = dancers.filter((g) => presenceCrowdWave(g, heatOnly) > 0);
  assert(activeHeat.length > 0 && activeHeat.length < dancers.length);
  const ratio = activeHeat.length / dancers.length;
  assert(ratio > 0.2 && ratio < 0.55, `unexpected hot subset ratio ${ratio}`);

  assert.equal(presenceCrowdWave(dancers[0], null), 0);
  assert.equal(presenceCrowdWave(dancers[0], { ...heatOnly, reduced: true }), 0);

  const originPhase = dancers[0].phase;
  const near = { role: 'dance', index: 0, phase: originPhase };
  const far = { role: 'dance', index: 1, phase: originPhase + Math.PI };

  const early = { ...heatOnly, heat: 0, waveStrength: 1, waveAge: 0.2, originPhase };
  const late = { ...heatOnly, heat: 0, waveStrength: 1, waveAge: 2.3, originPhase };
  const done = { ...heatOnly, heat: 0, waveStrength: 1, waveAge: 4.5, originPhase };

  const earlyNear = presenceCrowdWave(near, early);
  const earlyFar = presenceCrowdWave(far, early);
  assert(earlyNear > 0.3 && earlyNear <= 0.72);
  assert(earlyFar < earlyNear * 0.25);

  const lateNear = presenceCrowdWave(near, late);
  const lateFar = presenceCrowdWave(far, late);
  assert(lateFar > lateNear);
  assert(lateFar > earlyFar);

  assert.equal(presenceCrowdWave(near, done), 0);
  assert.equal(presenceCrowdWave(far, done), 0);
});
