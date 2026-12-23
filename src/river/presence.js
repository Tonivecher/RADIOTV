const TWO_PI = Math.PI * 2;
const GOLDEN_ANGLE = 2.399963229728653;
const HEAT_TAU_UP = 1.4;
const HEAT_TAU_DOWN = 2.2;
const IMPULSE_TAU_NORMAL = 2.8;
const IMPULSE_TAU_REDUCED = 3.6;
const REDUCED_IMPULSE_RISE_TAU = 1.8;
const SNAP_EPSILON = 0.001;
const WAVE_DURATION = 4.5;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

const smoothstep = (x, edge0, edge1) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const isImpulseKind = (value) => value === 'moment' || value === 'like' || value === 'reaction';

const heatValue = (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? clamp(raw, 0, 1) : 0);

export function sampleHeatmap(heatmap, positionSec, durationSec) {
  if (!Array.isArray(heatmap) || heatmap.length === 0) return 0;
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) return 0;
  if (heatmap.length === 1) return heatValue(heatmap[0]);

  const u = clamp(positionSec / durationSec, 0, 1) * (heatmap.length - 1);
  const i0 = Math.floor(u);
  const i1 = Math.min(heatmap.length - 1, i0 + 1);
  const t = u - i0;
  const v0 = heatValue(heatmap[i0]);
  const v1 = heatValue(heatmap[i1]);
  return clamp(v0 + (v1 - v0) * t, 0, 1);
}

export function createPresenceTracker() {
  let heat = 0;
  let impulse = 0;
  let slowImpulse = 0;
  let kind = 'moment';
  let waveAge = WAVE_DURATION;
  let originPhase = 0;
  let lastSeq = 0;
  let lastChannelKey = null;
  let hasSeenSnapshot = false;

  function clearSignal() {
    heat = 0;
    impulse = 0;
    slowImpulse = 0;
    kind = 'moment';
    waveAge = WAVE_DURATION;
    originPhase = 0;
  }

  function reset() {
    clearSignal();
    lastSeq = 0;
    lastChannelKey = null;
    hasSeenSnapshot = false;
  }

  function update(dt, snapshot, playheadSec, reduced = false) {
    const isReduced = Boolean(reduced);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

    let triggeredImpulse = false;
    let channelSwitched = false;

    if (snapshot && typeof snapshot === 'object') {
      const channelKey = typeof snapshot.channelKey === 'string' ? snapshot.channelKey : '';
      const seq = Number.isFinite(snapshot.impulseSeq) ? snapshot.impulseSeq : 0;

      if (!hasSeenSnapshot) {
        hasSeenSnapshot = true;
        lastChannelKey = channelKey;
        lastSeq = seq;
      } else if (channelKey !== lastChannelKey) {
        clearSignal();
        lastChannelKey = channelKey;
        lastSeq = seq;
        channelSwitched = true;
      } else if (seq !== lastSeq) {
        lastSeq = seq;
        const weight = Number.isFinite(snapshot.impulseWeight)
          ? clamp(snapshot.impulseWeight, 0, 1)
          : 0;
        if (weight > 0) {
          if (safeDt > 0 && impulse > 0) {
            const decayTau = isReduced ? IMPULSE_TAU_REDUCED : IMPULSE_TAU_NORMAL;
            impulse *= Math.exp(-safeDt / decayTau);
            if (impulse < SNAP_EPSILON) impulse = 0;
          }
          kind = isImpulseKind(snapshot.impulseKind) ? snapshot.impulseKind : 'moment';
          impulse = Math.max(impulse, weight);
          waveAge = 0;
          originPhase = ((seq * GOLDEN_ANGLE) % TWO_PI + TWO_PI) % TWO_PI;
          triggeredImpulse = true;
        }
      }
    }

    const pos = Number.isFinite(playheadSec) ? playheadSec : snapshot?.positionSec ?? 0;
    const targetHeat = snapshot
      ? sampleHeatmap(snapshot.heatmap, pos, snapshot.durationSec)
      : 0;

    if (safeDt > 0) {
      const heatTau = targetHeat > heat ? HEAT_TAU_UP : HEAT_TAU_DOWN;
      heat += (targetHeat - heat) * (1 - Math.exp(-safeDt / heatTau));
      if (targetHeat === 0 && heat < SNAP_EPSILON) heat = 0;

      if (!triggeredImpulse && impulse > 0) {
        const decayTau = isReduced ? IMPULSE_TAU_REDUCED : IMPULSE_TAU_NORMAL;
        impulse *= Math.exp(-safeDt / decayTau);
        if (impulse < SNAP_EPSILON) impulse = 0;
      }

      if (!channelSwitched) {
        if (impulse > slowImpulse) {
          slowImpulse += (impulse - slowImpulse) * (1 - Math.exp(-safeDt / REDUCED_IMPULSE_RISE_TAU));
        } else if (slowImpulse > 0) {
          slowImpulse *= Math.exp(-safeDt / IMPULSE_TAU_REDUCED);
        }
        if (slowImpulse < SNAP_EPSILON && impulse < SNAP_EPSILON) slowImpulse = 0;
      }

      if (!triggeredImpulse && waveAge < WAVE_DURATION) {
        waveAge = Math.min(WAVE_DURATION, waveAge + safeDt);
      }
    }

    const waveStrength =
      !isReduced && impulse > 0 && waveAge < WAVE_DURATION ? clamp(impulse, 0, 1) : 0;
    const lightBoost = isReduced
      ? clamp(0.35 * heat + 0.25 * slowImpulse, 0, 0.5)
      : clamp(0.45 * heat + 0.65 * impulse, 0, 1);
    const warmth = isReduced
      ? clamp(0.35 * heat + 0.25 * slowImpulse, 0, 0.5)
      : clamp(0.45 * heat + 0.55 * impulse, 0, 1);

    return {
      heat,
      impulse,
      lightBoost,
      warmth,
      kind,
      waveAge,
      waveStrength,
      originPhase,
      reduced: isReduced,
    };
  }

  return { update, reset };
}

export function presenceCrowdWave(guest, presence) {
  if (!guest || guest.role !== 'dance' || !presence || presence.reduced) return 0;

  const heat = Number.isFinite(presence.heat) ? clamp(presence.heat, 0, 1) : 0;
  const idx = Number.isFinite(guest.index) ? guest.index : 0;
  const phase = Number.isFinite(guest.phase) ? guest.phase : 0;

  let subtleHeat = 0;
  if (heat > 0.35 && ((idx * 7 + 3) % 20 + 20) % 20 < 7) {
    const heatFactor = clamp((heat - 0.35) / 0.65, 0, 1);
    subtleHeat = 0.28 * heatFactor * (0.72 + 0.28 * Math.sin(phase * 1.3));
  }

  let wave = 0;
  const waveStrength = Number.isFinite(presence.waveStrength)
    ? clamp(presence.waveStrength, 0, 1)
    : 0;
  const waveAge = Number.isFinite(presence.waveAge) ? presence.waveAge : WAVE_DURATION;

  if (waveStrength > 0 && waveAge >= 0 && waveAge < WAVE_DURATION) {
    const originPhase = Number.isFinite(presence.originPhase) ? presence.originPhase : 0;
    const delta = Math.abs((((phase - originPhase) % TWO_PI) + TWO_PI + Math.PI) % TWO_PI - Math.PI);
    const dist = delta / Math.PI;
    const front = (waveAge / 2.6) * 1.15;
    const spread = (dist - front) / 0.26;
    const band = Math.exp(-spread * spread);
    const rise = waveAge < 0.08 ? 0.6 + 0.4 * (waveAge / 0.08) : 1;
    const fade = 1 - smoothstep(waveAge, 1.8, WAVE_DURATION);
    wave = 0.72 * waveStrength * band * rise * fade;
  }

  return clamp(subtleHeat + wave, 0, 0.72);
}
