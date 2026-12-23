import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVinylDropDetector,
  createVinylWaveScheduler,
  DROP_COOLDOWN_SEC,
  GOLDEN_ANGLE,
  LIKE_EMERALD,
  MAX_WAVE_AGE,
  MOMENT_AMBER,
  REACTION_MAGENTA,
  SLOT_COUNT,
  STATION_TONES,
  USER_TONE,
} from '../src/components/vinylWaveScheduler.ts';

function expectedPosition(seq) {
  const theta = (((seq * GOLDEN_ANGLE) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const radius = 0.26 + 0.28 * ((((seq * 0.61803398875) % 1) + 1) % 1);
  return {
    x: Math.max(-0.66, Math.min(0.66, Math.cos(theta) * radius * 1.12)),
    y: Math.max(-0.45, Math.min(0.42, Math.sin(theta) * radius * 0.7 - 0.06)),
  };
}

test('slot 0 is never returned or mutated by any scheduler operation', () => {
  const scheduler = createVinylWaveScheduler();
  assert.deepEqual(
    scheduler.getSlots().map((s) => s.slot),
    [1, 2, 3, 4, 5, 6]
  );
  assert.equal(scheduler.getSlots().length, SLOT_COUNT - 1);

  for (let i = 0; i < 10; i++) {
    const userWave = scheduler.emitUserWave(i * 0.05, -0.1, 0.49);
    assert.ok(userWave.slot >= 1 && userWave.slot <= 6);
    scheduler.stepAges(0.1);
  }

  scheduler.resetChannel('ch-deep');
  const stationWave = scheduler.emitStationWave('ch-deep', 0, -0.13, 0.45);
  assert.equal(stationWave, null);

  scheduler.reset();
  const afterResetStation = scheduler.emitStationWave('ch-deep', 0, -0.13, 0.45);
  assert.ok(afterResetStation && afterResetStation.slot >= 1 && afterResetStation.slot <= 6);

  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-deep:s-1', impulseSeq: 1, impulseKind: 'moment', impulseWeight: 1 },
      'ch-deep'
    ),
    null
  );
  const presenceWave = scheduler.observePresence(
    { channelKey: 'ch-deep:s-1', impulseSeq: 2, impulseKind: 'like', impulseWeight: 0.7 },
    'ch-deep'
  );
  assert.ok(presenceWave && presenceWave.slot >= 1 && presenceWave.slot <= 6);

  const dropWave = scheduler.observeDrop(true, STATION_TONES['ch-deep']);
  assert.ok(dropWave && dropWave.slot >= 1 && dropWave.slot <= 6);

  for (const s of scheduler.getSlots()) {
    assert.notEqual(s.slot, 0);
  }
});

test('user waves hold strict priority over presence, drop, and station events', () => {
  const scheduler = createVinylWaveScheduler();

  // Fill all 6 slots with active user waves.
  for (let i = 0; i < 6; i++) {
    const emitted = scheduler.emitUserWave(-0.5 + i * 0.2, 0.1, 0.49);
    assert.equal(emitted.owner, 'user');
    assert.deepEqual(emitted.tone, USER_TONE);
    scheduler.stepAges(0.1);
  }
  const userSnapshot = scheduler.getSlots();

  // Sync baseline impulseSeq, then send moment, like, reaction, drop, and station events.
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main:s-10', impulseSeq: 10, impulseKind: 'moment', impulseWeight: 1 },
      'ch-main'
    ),
    null
  );
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main:s-10', impulseSeq: 11, impulseKind: 'moment', impulseWeight: 1 },
      'ch-main'
    ),
    null
  );
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main:s-10', impulseSeq: 12, impulseKind: 'like', impulseWeight: 0.7 },
      'ch-main'
    ),
    null
  );
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main:s-10', impulseSeq: 13, impulseKind: 'reaction', impulseWeight: 0.6 },
      'ch-main'
    ),
    null
  );
  assert.equal(scheduler.observeDrop(true, STATION_TONES['ch-main']), null);
  assert.equal(scheduler.emitStationWave('ch-afterglow', 0.56, -0.13, 0.45), null);
  assert.deepEqual(scheduler.getSlots(), userSnapshot);

  // Now fill a fresh scheduler with 6 presence waves; a user tap evicts the oldest one.
  const presenceScheduler = createVinylWaveScheduler();
  presenceScheduler.observePresence(
    { channelKey: 'ch-main', impulseSeq: 0, impulseKind: 'moment', impulseWeight: 0 },
    'ch-main'
  );
  const emittedOrder = [];
  for (let seq = 1; seq <= 6; seq++) {
    const wave = presenceScheduler.observePresence(
      { channelKey: 'ch-main:s-1', impulseSeq: seq, impulseKind: 'moment', impulseWeight: 1 },
      'ch-main'
    );
    assert.ok(wave);
    emittedOrder.push(wave.slot);
    presenceScheduler.stepAges(0.15);
  }
  const oldestSlot = emittedOrder[0];
  const userOverride = presenceScheduler.emitUserWave(0.12, 0.24, 0.49);
  assert.equal(userOverride.slot, oldestSlot);
  assert.equal(userOverride.owner, 'user');
  assert.deepEqual(userOverride.tone, USER_TONE);
  const remainingPresence = presenceScheduler
    .getSlots()
    .filter((s) => s.slot !== oldestSlot);
  assert.ok(remainingPresence.every((s) => s.owner === 'presence'));
});

test('presence emits golden-angle positions and palette tones without phantom mount wave', () => {
  const scheduler = createVinylWaveScheduler();

  // Initial mount snapshot with positive impulseWeight must not emit.
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main', impulseSeq: 5, impulseKind: 'moment', impulseWeight: 1 },
      'ch-main'
    ),
    null
  );
  // Transition from bare channel id to channel:setId with same seq must not emit.
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main:s-42', impulseSeq: 5, impulseKind: 'moment', impulseWeight: 1 },
      'ch-main'
    ),
    null
  );
  // Stale snapshot belonging to another station is ignored.
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-deep:s-9', impulseSeq: 99, impulseKind: 'reaction', impulseWeight: 1 },
      'ch-main'
    ),
    null
  );

  const cases = [
    { seq: 6, kind: 'moment', weight: 1.0, tone: MOMENT_AMBER },
    { seq: 7, kind: 'like', weight: 0.7, tone: LIKE_EMERALD },
    { seq: 8, kind: 'reaction', weight: 0.6, tone: REACTION_MAGENTA },
  ];

  const seenCoords = new Set();
  for (const item of cases) {
    const wave = scheduler.observePresence(
      {
        channelKey: 'ch-main:s-42',
        impulseSeq: item.seq,
        impulseKind: item.kind,
        impulseWeight: item.weight,
      },
      'ch-main'
    );
    assert.ok(wave);
    assert.equal(wave.owner, 'presence');
    assert.deepEqual(wave.tone, item.tone);
    const expected = expectedPosition(item.seq);
    assert.equal(wave.x, expected.x);
    assert.equal(wave.y, expected.y);
    assert.ok(wave.x >= -0.66 && wave.x <= 0.66);
    assert.ok(wave.y >= -0.45 && wave.y <= 0.42);
    assert.ok(Math.abs(wave.amplitude - (0.24 + 0.16 * item.weight)) < 1e-12);
    const coordKey = `${wave.x.toFixed(6)},${wave.y.toFixed(6)}`;
    assert.ok(!seenCoords.has(coordKey));
    seenCoords.add(coordKey);
  }

  // Fresh external slots (< 0.35 s for presence, < 0.6 s for drop) must not be evicted.
  for (let seq = 9; seq <= 11; seq++) {
    assert.ok(
      scheduler.observePresence(
        { channelKey: 'ch-main:s-42', impulseSeq: seq, impulseKind: 'like', impulseWeight: 0.5 },
        'ch-main'
      )
    );
  }
  assert.equal(
    scheduler.observePresence(
      { channelKey: 'ch-main:s-42', impulseSeq: 12, impulseKind: 'reaction', impulseWeight: 0.6 },
      'ch-main'
    ),
    null
  );
  assert.equal(scheduler.observeDrop(true, STATION_TONES['ch-main']), null);

  scheduler.stepAges(0.4);
  const evictedByPresence = scheduler.observePresence(
    { channelKey: 'ch-main:s-42', impulseSeq: 13, impulseKind: 'moment', impulseWeight: 0.8 },
    'ch-main'
  );
  assert.ok(evictedByPresence);
  assert.equal(scheduler.observeDrop(true, STATION_TONES['ch-main']), null);

  scheduler.stepAges(0.25);
  const evictedByDrop = scheduler.observeDrop(true, STATION_TONES['ch-main']);
  assert.ok(evictedByDrop);
  assert.equal(evictedByDrop.owner, 'drop');
  assert.equal(evictedByDrop.x, 0);
  assert.equal(evictedByDrop.y, -0.05);
  assert.equal(evictedByDrop.amplitude, 0.3);
  assert.deepEqual(evictedByDrop.tone, STATION_TONES['ch-main']);
});

test('aging past MAX_WAVE_AGE returns slots to idle and resetChannel clears only external waves', () => {
  const scheduler = createVinylWaveScheduler();
  const userWave = scheduler.emitUserWave(-0.2, 0.15, 0.49);
  const stationWave = scheduler.emitStationWave('ch-main', -0.56, -0.13, 0.45);
  assert.ok(stationWave);

  scheduler.observePresence(
    { channelKey: 'ch-main:s-1', impulseSeq: 1, impulseKind: 'moment', impulseWeight: 0 },
    'ch-main'
  );
  const presenceWave = scheduler.observePresence(
    { channelKey: 'ch-main:s-1', impulseSeq: 2, impulseKind: 'like', impulseWeight: 0.8 },
    'ch-main'
  );
  assert.ok(presenceWave);
  const dropWave = scheduler.observeDrop(true, STATION_TONES['ch-main']);
  assert.ok(dropWave);

  // resetChannel clears external waves + drop cooldown while keeping active user wave.
  scheduler.resetChannel('ch-deep');
  const afterChannelReset = scheduler.getSlots();
  assert.equal(afterChannelReset.find((s) => s.slot === userWave.slot)?.owner, 'user');
  for (const slot of afterChannelReset) {
    if (slot.slot !== userWave.slot) {
      assert.equal(slot.owner, 'idle');
      assert.equal(slot.amplitude, 0);
    }
  }
  // Drop cooldown was cleared by resetChannel, so a new drop can fire immediately.
  assert.ok(scheduler.observeDrop(true, STATION_TONES['ch-deep']));

  // Advance just before MAX_WAVE_AGE, then past it.
  scheduler.stepAges(MAX_WAVE_AGE - 0.1);
  assert.equal(scheduler.getSlots().find((s) => s.slot === userWave.slot)?.owner, 'user');
  scheduler.stepAges(0.15);
  for (const slot of scheduler.getSlots()) {
    assert.equal(slot.owner, 'idle');
    assert.equal(slot.age, 0);
    assert.equal(slot.amplitude, 0);
  }
});

test('drop detector fires once after breakdown dip, obeys cooldown, and stays silent when paused or steady', () => {
  const detector = createVinylDropDetector();

  // Steady groove never dips -> never fires.
  for (let i = 0; i < 60; i++) {
    assert.equal(detector.sample(0.7, 0.45, true, 0.1), false);
  }

  // Breakdown dip.
  for (let i = 0; i < 8; i++) {
    assert.equal(detector.sample(0.12, 0.25, true, 0.1), false);
  }

  // First bass drop onset fires exactly once (even across sustained loud groove).
  assert.equal(detector.sample(0.76, 0.55, true, 0.1), true);
  assert.equal(detector.sample(0.78, 0.56, true, 0.1), false);

  // Second dip + drop inside DROP_COOLDOWN_SEC must be suppressed.
  for (let i = 0; i < 6; i++) {
    assert.equal(detector.sample(0.1, 0.2, true, 0.1), false);
  }
  assert.equal(detector.sample(0.78, 0.55, true, 0.1), false);

  // Advance past cooldown and confirm a fresh onset fires again.
  for (let elapsed = 0; elapsed < DROP_COOLDOWN_SEC; elapsed += 0.2) {
    detector.sample(0.68, 0.4, true, 0.2);
  }
  for (let i = 0; i < 6; i++) {
    assert.equal(detector.sample(0.1, 0.2, true, 0.1), false);
  }
  assert.equal(detector.sample(0.75, 0.52, true, 0.1), true);

  // Smooth 60 fps attack ramp after breakdown dip also fires once.
  const smoothDetector = createVinylDropDetector();
  for (let i = 0; i < 240; i++) {
    assert.equal(smoothDetector.sample(0.72, 0.45, true, 1 / 60), false);
  }
  for (let i = 0; i < 60; i++) {
    assert.equal(smoothDetector.sample(0.12, 0.22, true, 1 / 60), false);
  }
  let smoothHits = 0;
  let low = 0.12;
  for (let i = 0; i < 40; i++) {
    low += (0.76 - low) * (1 - Math.exp(-(1 / 60) / 0.065));
    if (smoothDetector.sample(low, 0.5, true, 1 / 60)) smoothHits += 1;
  }
  assert.equal(smoothHits, 1);

  // Paused audio resets dip state and never fires.
  const pausedDetector = createVinylDropDetector();
  for (let i = 0; i < 30; i++) pausedDetector.sample(0.7, 0.4, true, 0.1);
  for (let i = 0; i < 6; i++) pausedDetector.sample(0.1, 0.2, true, 0.1);
  assert.equal(pausedDetector.sample(0.85, 0.6, false, 0.1), false);
  assert.equal(pausedDetector.sample(0.85, 0.6, true, 0.1), false);
});
