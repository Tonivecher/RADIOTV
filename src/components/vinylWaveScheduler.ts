export const SLOT_COUNT = 7;
export const MAX_WAVE_AGE = 3.2;
export const GOLDEN_ANGLE = 2.399963229728653;
export const DROP_COOLDOWN_SEC = 4.2;

export type WaveTone = [number, number, number];
export type WaveOwner = 'idle' | 'user' | 'presence' | 'drop' | 'station';
export type WaveImpulseKind = 'moment' | 'like' | 'reaction';

export const USER_TONE: WaveTone = [0.14, 0.83, 1.0];
export const MOMENT_AMBER: WaveTone = [0.96, 0.68, 0.24];
export const LIKE_EMERALD: WaveTone = [0.16, 0.84, 0.62];
export const REACTION_MAGENTA: WaveTone = [0.88, 0.34, 0.78];

export const STATION_TONES: Record<string, WaveTone> = {
  'ch-main': [0.99, 0.74, 0.53],
  'ch-deep': [0.39, 0.87, 1.0],
  'ch-afterglow': [0.84, 0.51, 0.99],
};

export interface WaveSlot {
  slot: number;
  owner: WaveOwner;
  age: number;
  amplitude: number;
  x: number;
  y: number;
  tone: WaveTone;
}

export interface PresenceLike {
  channelKey?: string;
  impulseSeq: number;
  impulseKind: WaveImpulseKind;
  impulseWeight: number;
}

export type EmittedWave = WaveSlot;

const PRESENCE_MIN_EVICT_AGE = 0.35;
const DROP_MIN_EVICT_AGE = 0.6;
const DEFAULT_STATION_TONE: WaveTone = STATION_TONES['ch-afterglow'];
const IMPULSE_TONES: Record<WaveImpulseKind, WaveTone> = {
  moment: MOMENT_AMBER,
  like: LIKE_EMERALD,
  reaction: REACTION_MAGENTA,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function copyTone(tone: WaveTone): WaveTone {
  return [tone[0], tone[1], tone[2]];
}

function cloneSlot(slot: WaveSlot): WaveSlot {
  return {
    slot: slot.slot,
    owner: slot.owner,
    age: slot.age,
    amplitude: slot.amplitude,
    x: slot.x,
    y: slot.y,
    tone: copyTone(slot.tone),
  };
}

function resetSlotToIdle(slot: WaveSlot): void {
  slot.owner = 'idle';
  slot.age = 0;
  slot.amplitude = 0;
  slot.x = 0;
  slot.y = 0;
  slot.tone = copyTone(USER_TONE);
}

function isExternalOwner(owner: WaveOwner): boolean {
  return owner === 'presence' || owner === 'drop' || owner === 'station';
}

function writeSlot(
  slot: WaveSlot,
  owner: Exclude<WaveOwner, 'idle'>,
  x: number,
  y: number,
  amplitude: number,
  tone: WaveTone
): EmittedWave {
  slot.owner = owner;
  slot.age = 0;
  slot.amplitude = amplitude;
  slot.x = x;
  slot.y = y;
  slot.tone = copyTone(tone);
  return cloneSlot(slot);
}

export function createVinylWaveScheduler() {
  // Slot 0 is strictly reserved for the continuous cursor/hold wave in the scene.
  // Only slots 1..6 live here, so no scheduler method can inspect or mutate slot 0.
  const slots: WaveSlot[] = Array.from({ length: SLOT_COUNT - 1 }, (_, index) => ({
    slot: index + 1,
    owner: 'idle',
    age: 0,
    amplitude: 0,
    x: 0,
    y: 0,
    tone: copyTone(USER_TONE),
  }));

  let lastImpulseSeq: number | null = null;
  let dropCooldown = 0;
  let activeStation = '';

  function findOldest(
    predicate: (slot: WaveSlot) => boolean
  ): WaveSlot | null {
    let best: WaveSlot | null = null;
    for (const slot of slots) {
      if (!predicate(slot)) continue;
      if (!best || slot.age > best.age) {
        best = slot;
      }
    }
    return best;
  }

  function pickExternalSlot(minNonUserAge: number): WaveSlot | null {
    const idle = slots.find((slot) => slot.owner === 'idle');
    if (idle) return idle;
    return findOldest((slot) => isExternalOwner(slot.owner) && slot.age >= minNonUserAge);
  }

  function pickUserSlot(): WaveSlot {
    const idle = slots.find((slot) => slot.owner === 'idle');
    if (idle) return idle;
    const external = findOldest((slot) => isExternalOwner(slot.owner));
    if (external) return external;
    return findOldest((slot) => slot.owner === 'user') ?? slots[0];
  }

  function stepAges(dt: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    dropCooldown = Math.max(0, dropCooldown - safeDt);
    for (const slot of slots) {
      if (slot.owner === 'idle') continue;
      slot.age += safeDt;
      if (slot.age > MAX_WAVE_AGE || slot.amplitude <= 0.001) {
        resetSlotToIdle(slot);
      }
    }
  }

  function emitUserWave(x: number, y: number, amplitude: number): EmittedWave {
    const target = pickUserSlot();
    return writeSlot(target, 'user', x, y, amplitude, USER_TONE);
  }

  function resetChannel(stationId: string): void {
    for (const slot of slots) {
      if (isExternalOwner(slot.owner)) {
        resetSlotToIdle(slot);
      }
    }
    dropCooldown = 0;
    activeStation = stationId;
    lastImpulseSeq = null;
  }

  function emitStationWave(
    stationId: string,
    x: number,
    y: number,
    amplitude = 0.45
  ): EmittedWave | null {
    resetChannel(stationId);
    const target = pickExternalSlot(0);
    if (!target) return null;
    const tone = STATION_TONES[stationId] ?? DEFAULT_STATION_TONE;
    return writeSlot(target, 'station', x, y, amplitude, tone);
  }

  function observePresence(snapshot: PresenceLike, stationId: string): EmittedWave | null {
    const channelBase = snapshot.channelKey ? snapshot.channelKey.split(':')[0] : '';
    if (channelBase && stationId && channelBase !== stationId) {
      return null;
    }
    const stationKey = stationId || channelBase;
    const stationChanged = activeStation !== '' && stationKey !== activeStation;
    if (lastImpulseSeq === null || stationChanged) {
      if (stationChanged) {
        resetChannel(stationKey);
      } else {
        activeStation = stationKey;
      }
      lastImpulseSeq = snapshot.impulseSeq;
      return null;
    }

    if (snapshot.impulseSeq === lastImpulseSeq || snapshot.impulseWeight <= 0) {
      return null;
    }

    lastImpulseSeq = snapshot.impulseSeq;
    const target = pickExternalSlot(PRESENCE_MIN_EVICT_AGE);
    if (!target) return null;

    const seq = snapshot.impulseSeq;
    const theta = (((seq * GOLDEN_ANGLE) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const radius = 0.26 + 0.28 * ((((seq * 0.61803398875) % 1) + 1) % 1);
    const x = clamp(Math.cos(theta) * radius * 1.12, -0.66, 0.66);
    const y = clamp(Math.sin(theta) * radius * 0.7 - 0.06, -0.45, 0.42);
    const amplitude = 0.24 + 0.16 * clamp(snapshot.impulseWeight, 0, 1);
    const tone = IMPULSE_TONES[snapshot.impulseKind] ?? MOMENT_AMBER;
    return writeSlot(target, 'presence', x, y, amplitude, tone);
  }

  function observeDrop(isDropOnset: boolean, stationTone: WaveTone): EmittedWave | null {
    if (!isDropOnset || dropCooldown > 0) return null;
    const target = pickExternalSlot(DROP_MIN_EVICT_AGE);
    if (!target) return null;
    dropCooldown = DROP_COOLDOWN_SEC;
    return writeSlot(target, 'drop', 0, -0.05, 0.3, stationTone);
  }

  function getSlots(): WaveSlot[] {
    return slots.map(cloneSlot);
  }

  function reset(): void {
    for (const slot of slots) {
      resetSlotToIdle(slot);
    }
    lastImpulseSeq = null;
    dropCooldown = 0;
    activeStation = '';
  }

  return {
    stepAges,
    emitUserWave,
    resetChannel,
    emitStationWave,
    observePresence,
    observeDrop,
    getSlots,
    reset,
  };
}

export function createVinylDropDetector() {
  let baseline = 0;
  let prevLow = 0;
  let dipped = false;
  let cooldown = 0;

  function sample(
    lowBand: number,
    _midBand: number,
    isPlaying: boolean,
    dt: number
  ): boolean {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const low = Number.isFinite(lowBand) ? Math.max(0, lowBand) : 0;
    cooldown = Math.max(0, cooldown - safeDt);

    if (!isPlaying) {
      dipped = false;
      baseline *= Math.exp(-safeDt / 1.5);
      prevLow *= Math.exp(-safeDt / 0.2);
      return false;
    }

    if (baseline >= 0.22 && low < baseline * 0.65) {
      dipped = true;
    }

    const trigger =
      dipped &&
      cooldown <= 0 &&
      low >= 0.56 &&
      low > Math.max(baseline * 1.05, prevLow + 0.18);

    if (trigger) {
      dipped = false;
      cooldown = DROP_COOLDOWN_SEC;
    }

    // Slow baseline tracks sustained groove loudness; lagging prevLow lets both
    // step tests and smooth 60 fps attack ramps detect a sharp drop onset.
    const baseAlpha = -Math.expm1(-safeDt / 1.8);
    baseline += (low - baseline) * baseAlpha;
    const refAlpha = -Math.expm1(-safeDt / 0.12);
    prevLow += (low - prevLow) * refAlpha;

    return trigger;
  }

  function reset(): void {
    baseline = 0;
    prevLow = 0;
    dipped = false;
    cooldown = 0;
  }

  return {
    sample,
    reset,
  };
}
