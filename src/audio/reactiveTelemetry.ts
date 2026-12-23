import { radioDsp } from './dspEngine.ts';
import {
  type NativeSpectrumSample,
  resetSpectrumCacheForTests,
  sampleNativeSpectrum,
} from './spectrumCache.ts';

export interface ReactiveSnapshot {
  isPlaying: boolean;
  channelId: string;
  setId?: string | number;
  isBypassed?: boolean;
  positionSec: number;
  durationSec: number;
  peaks: number[];
  volume?: number;
  getActiveAudio?: () => HTMLAudioElement | null;
}

interface InternalReactiveState {
  isPlaying: boolean;
  channelId: string;
  setId: string | number;
  isBypassed: boolean;
  positionSec: number;
  durationSec: number;
  peaks: number[];
  volume: number;
  getActiveAudio?: () => HTMLAudioElement | null;
}

interface BinWeights {
  low: number;
  mid: number;
  high: number;
  gain: number;
}

const BIN_COUNT = 32;
const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

function buildBinWeights(): readonly BinWeights[] {
  const weights: BinWeights[] = [];
  for (let i = 0; i < BIN_COUNT; i++) {
    const t = i / (BIN_COUNT - 1);
    const hz = 30 * Math.pow(16000 / 30, t);
    const lowToMid = sigmoid(Math.log2(hz / 122) * 3.8);
    const midToHigh = sigmoid(Math.log2(hz / 2350) * 3.0);

    const wLow = 1 - lowToMid;
    const wMid = lowToMid * (1 - midToHigh);
    const wHigh = midToHigh;
    const sum = wLow + wMid + wHigh || 1;

    // Subtle spectral contour & natural high-end rolloff (multiplicative only: 0 -> exact 0).
    const airTaper = hz > 4000 ? 1 - 0.34 * Math.min(1, Math.log2(hz / 4000) / 2) : 1;
    const comb = 1 + 0.055 * Math.sin(i * 1.9 + 0.4) * Math.cos(i * 0.7);
    weights.push({
      low: wLow / sum,
      mid: wMid / sum,
      high: wHigh / sum,
      gain: airTaper * comb,
    });
  }
  return weights;
}

const SPECTRUM_BIN_WEIGHTS = buildBinWeights();

const createDefaultState = (): InternalReactiveState => ({
  isPlaying: false,
  channelId: 'ch-main',
  setId: '',
  isBypassed: true,
  positionSec: 0,
  durationSec: 0,
  peaks: [],
  volume: 1,
  getActiveAudio: undefined,
});

let state: InternalReactiveState = createDefaultState();

export function updateReactiveAudioState(patch: Partial<ReactiveSnapshot>): void {
  if (patch.isPlaying !== undefined) state.isPlaying = patch.isPlaying;
  if (patch.channelId !== undefined) state.channelId = patch.channelId;
  if (patch.setId !== undefined) state.setId = patch.setId;
  if (patch.isBypassed !== undefined) state.isBypassed = patch.isBypassed;
  if (patch.positionSec !== undefined) state.positionSec = patch.positionSec;
  if (patch.durationSec !== undefined) state.durationSec = patch.durationSec;
  if (patch.peaks !== undefined) state.peaks = patch.peaks;
  if (patch.volume !== undefined) state.volume = patch.volume;
  if ('getActiveAudio' in patch) state.getActiveAudio = patch.getActiveAudio;
}

export function resetReactiveTelemetryForTests(): void {
  state = createDefaultState();
  resetSpectrumCacheForTests();
}

function isLiveDspActive(): boolean {
  if (state.isBypassed || !radioDsp.isRunning()) return false;
  if (!state.getActiveAudio) return true;
  const activeAudio = state.getActiveAudio();
  return Boolean(activeAudio && radioDsp.isAttachedTo(activeAudio) && !activeAudio.paused);
}

function resolveDirectPlayback(): { playheadSec: number; volume: number } {
  const audio = state.getActiveAudio?.() ?? null;
  if (audio && Number.isFinite(audio.currentTime) && !audio.paused && !audio.seeking) {
    return {
      playheadSec: Math.max(0, audio.currentTime),
      volume: audio.muted ? 0 : clamp01(Number.isFinite(audio.volume) ? audio.volume : 1),
    };
  }
  return {
    playheadSec: Math.max(0, Number.isFinite(state.positionSec) ? state.positionSec : 0),
    volume: clamp01(Number.isFinite(state.volume) ? state.volume : 1),
  };
}

function readNativeSample(): {
  sample: NativeSpectrumSample | null;
  playheadSec: number;
  volume: number;
} {
  const { playheadSec, volume } = resolveDirectPlayback();
  const setKey = state.setId === undefined || state.setId === null ? '' : String(state.setId);
  if (!setKey.trim()) {
    return { sample: null, playheadSec, volume };
  }
  return {
    sample: sampleNativeSpectrum(state.channelId, setKey, playheadSec, state.durationSec, volume),
    playheadSec,
    volume,
  };
}

function samplePeakFallback(playheadSec: number, volume: number): number {
  const peaks = state.peaks;
  if (!peaks.length || volume <= 0) return 0;
  const ratio =
    state.durationSec > 0
      ? Math.max(0, Math.min(0.9999, playheadSec / state.durationSec))
      : 0;
  const pos = ratio * (peaks.length - 1);
  const idx = Math.floor(pos);
  const frac = pos - idx;
  const a = peaks[idx] ?? 0;
  const b = peaks[Math.min(peaks.length - 1, idx + 1)] ?? a;
  const peakVal = Math.max(0, a + (b - a) * frac);
  return clamp01(peakVal * 0.62 * volume);
}

function distributeBandsToBins(bands: [number, number, number]): number[] {
  const [low, mid, high] = bands;
  const bins = new Array<number>(BIN_COUNT);
  for (let i = 0; i < BIN_COUNT; i++) {
    const w = SPECTRUM_BIN_WEIGHTS[i];
    bins[i] = clamp01((low * w.low + mid * w.mid + high * w.high) * w.gain);
  }
  return bins;
}

/**
 * Returns a normalized 0..1 musical energy level for reactive visuals.
 * Uses real Web Audio stereo RMS when DSP is actively processing the current <audio>,
 * otherwise reads the shared 25 Hz server spectrum block (with soft peaks fallback).
 */
export function getReactiveAudioEnergy(_nowSec: number): {
  level: number;
  left: number;
  right: number;
  isPlaying: boolean;
} {
  if (!state.isPlaying) {
    return { level: 0, left: 0, right: 0, isPlaying: false };
  }

  if (isLiveDspActive()) {
    const realLevels = radioDsp.getStereoLevels();
    if (realLevels) {
      const left = clamp01(realLevels.rmsL * 2.6);
      const right = clamp01(realLevels.rmsR * 2.6);
      return {
        level: Math.max(left, right),
        left,
        right,
        isPlaying: true,
      };
    }
  }

  const { sample, playheadSec, volume } = readNativeSample();
  if (sample) {
    const [low, mid, high] = sample.bands;
    const level = clamp01(Math.max(low * 0.86, 0.54 * low + 0.34 * mid + 0.16 * high));
    const spread = (0.5 * mid + 0.5 * high) * 0.045 * Math.sin(playheadSec * 2.3);
    return {
      level,
      left: clamp01(level + spread),
      right: clamp01(level - spread),
      isPlaying: true,
    };
  }

  const peakLevel = samplePeakFallback(playheadSec, volume);
  return {
    level: peakLevel,
    left: peakLevel,
    right: peakLevel,
    isPlaying: true,
  };
}

export interface ReactiveAudioStateSnapshot {
  isPlaying: boolean;
  channelId: string;
  level: number;
  left: number;
  right: number;
  bass: number;
  mid: number;
  high: number;
}

/**
 * Unified snapshot for 3D WebGL container & distortion shaders.
 * Works identically in direct native <audio> mode (iOS Lock Screen safe) and Web Audio DSP mode.
 */
export function getReactiveAudioState(
  nowSec: number = performance.now() * 0.001
): ReactiveAudioStateSnapshot {
  if (!state.isPlaying) {
    return {
      isPlaying: false,
      channelId: state.channelId,
      level: 0,
      left: 0,
      right: 0,
      bass: 0,
      mid: 0,
      high: 0,
    };
  }

  const energy = getReactiveAudioEnergy(nowSec);
  const bins = getReactiveSpectrumBins(nowSec, true);

  let bassSum = 0;
  for (let i = 0; i < 6; i++) bassSum += bins[i] || 0;
  let midSum = 0;
  for (let i = 6; i < 18; i++) midSum += bins[i] || 0;
  let highSum = 0;
  for (let i = 18; i < BIN_COUNT; i++) highSum += bins[i] || 0;

  return {
    isPlaying: true,
    channelId: state.channelId,
    level: energy.level,
    left: energy.left,
    right: energy.right,
    bass: clamp01(bassSum / 6),
    mid: clamp01(midSum / 12),
    high: clamp01(highSum / 14),
  };
}

/**
 * Returns 32-bin spectrum values for the DSP console canvas and WebGL consumers.
 * Uses raw Web Audio FFT bins when DSP is actively running on the playing element,
 * otherwise distributes the real 25 Hz server spectrum block across log frequencies.
 */
export function getReactiveSpectrumBins(_nowSec: number, isPlaying: boolean): number[] {
  if (!isPlaying) {
    return new Array<number>(BIN_COUNT).fill(0);
  }

  if (isLiveDspActive()) {
    return radioDsp.getRawFrequencyBins() ?? new Array<number>(BIN_COUNT).fill(0);
  }

  const { sample, playheadSec, volume } = readNativeSample();
  if (sample) {
    return distributeBandsToBins(sample.bands);
  }

  const peakLevel = samplePeakFallback(playheadSec, volume);
  const bins = new Array<number>(BIN_COUNT);
  for (let i = 0; i < BIN_COUNT; i++) {
    const t = i / (BIN_COUNT - 1);
    bins[i] = clamp01(peakLevel * Math.pow(1 - t * 0.68, 1.3));
  }
  return bins;
}
