import { radioDsp } from './dspEngine.ts';
import {
  SPECTRUM_PART_SEC,
  getSpectrumBlock,
  sampleNativeSpectrum,
} from './spectrumCache.ts';

const GAIN = [5.4, 8, 24];

export interface VinylSource {
  channelId: string;
  setId: string | number;
  getActiveAudio: () => HTMLAudioElement | null;
}

// Direct playback must stay on the native media path, including during iOS lock-screen handoff.
// Block fetching and minute retention live in spectrumCache so every scene shares one request.
export class GrooveEnvelope {
  private key = '';
  private channelId = '';
  private setId = '';
  private raw = new Float32Array(3);
  private follower = new Float32Array(3);
  readonly bands = new Float32Array(3);

  // Share the existing analysis with the panoramic scene without starting a second fetch.
  rhythmData(time: number) {
    if (!this.channelId || !this.setId) return undefined;
    return getSpectrumBlock(this.channelId, this.setId, Math.floor(time / SPECTRUM_PART_SEC));
  }

  get liveLevel() {
    return this.raw;
  }

  update(source: VinylSource, dt: number) {
    const setId = source.setId === undefined || source.setId === null ? '' : String(source.setId);
    const key = source.channelId + '/' + setId;
    if (this.key !== key) {
      this.reset();
      this.key = key;
      this.channelId = source.channelId;
      this.setId = setId;
    }
    const audio = source.getActiveAudio();
    this.raw.fill(0);
    if (audio && !audio.paused && !audio.muted && !audio.seeking && audio.readyState >= 3) {
      if (radioDsp.isAttachedTo(audio)) {
        radioDsp.readVinylBands(this.raw);
      } else if (setId) {
        const sampled = sampleNativeSpectrum(
          source.channelId,
          setId,
          audio.currentTime,
          audio.duration,
          audio.volume
        );
        if (sampled) {
          this.raw[0] = sampled.raw[0];
          this.raw[1] = sampled.raw[1];
          this.raw[2] = sampled.raw[2];
        }
      }
    }
    for (let i = 0; i < 3; i++) {
      const target = 1 - Math.exp(-this.raw[i] * GAIN[i]);
      const tau = target > this.follower[i] ? 0.055 + i * 0.025 : 0.28 + i * 0.07;
      this.follower[i] += (target - this.follower[i]) * -Math.expm1(-dt / tau);
      this.bands[i] += (this.follower[i] - this.bands[i]) * -Math.expm1(-dt / 0.065);
    }
    return this.bands;
  }

  // Instance-only reset: never abort/clear spectrumCache when switching views on the same broadcast.
  reset() {
    this.key = '';
    this.channelId = '';
    this.setId = '';
    this.raw.fill(0);
    this.follower.fill(0);
    this.bands.fill(0);
  }
}
