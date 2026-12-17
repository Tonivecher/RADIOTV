import { radioDsp } from './dspEngine';

const PART = 60;
const FPS = 25;
const GAIN = [5.4, 8, 24];

export interface VinylSource {
  channelId: string;
  setId: string | number;
  getActiveAudio: () => HTMLAudioElement | null;
}

// Direct playback must stay on the native media path, including during iOS lock-screen handoff.
// Fetch only the minute under the playhead (+ the following minute close to a boundary).
export class GrooveEnvelope {
  private key = '';
  private blocks = new Map<number, Uint8Array>();
  private pending = new Map<number, AbortController>();
  private retryAt = 0;
  private raw = new Float32Array(3);
  private follower = new Float32Array(3);
  readonly bands = new Float32Array(3);

  // Share the existing analysis with the panoramic scene without starting a second fetch.
  rhythmData(time: number) {
    return this.blocks.get(Math.floor(time / PART));
  }

  get liveLevel() {
    return this.raw;
  }

  private request(index: number) {
    if (this.pending.has(index) || this.blocks.has(index) || performance.now() < this.retryAt)
      return;
    const controller = new AbortController();
    this.pending.set(index, controller);
    const timeout = setTimeout(() => controller.abort(), 9000);
    fetch('/api/radio/spectrum/' + this.key + '/' + index, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok || !res.headers.get('content-type')?.startsWith('application/octet-stream')) {
          throw new Error('Spectrum unavailable');
        }
        const data = new Uint8Array(await res.arrayBuffer());
        if (!data.length || data.length > PART * FPS * 3 || data.length % 3) {
          throw new Error('Invalid spectrum block');
        }
        if (!controller.signal.aborted) this.blocks.set(index, data);
      })
      .catch(() => {
        if (this.pending.get(index) === controller) this.retryAt = performance.now() + 4000;
      })
      .finally(() => {
        clearTimeout(timeout);
        if (this.pending.get(index) === controller) this.pending.delete(index);
      });
  }

  private readNative(audio: HTMLAudioElement) {
    const time = audio.currentTime;
    const index = Math.floor(time / PART);
    for (const n of this.blocks.keys()) {
      if (n !== index && n !== index + 1) this.blocks.delete(n);
    }
    this.request(index);
    const end = (index + 1) * PART;
    if (time > end - 6 && audio.duration > end) this.request(index + 1);
    const data = this.blocks.get(index);
    if (!data) return;
    const frame = Math.max(0, (time - index * PART) * FPS - 0.5);
    const i = Math.floor(frame);
    for (let k = 0; k < 3; k++) {
      const a = data[i * 3 + k] ?? 0;
      const b = data[i * 3 + k + 3] ?? a;
      this.raw[k] = ((a + (b - a) * (frame - i)) / 255) ** 2 * audio.volume;
    }
  }

  update(source: VinylSource, dt: number) {
    const key = source.channelId + '/' + source.setId;
    if (this.key !== key) {
      this.reset();
      this.key = key;
    }
    const audio = source.getActiveAudio();
    this.raw.fill(0);
    if (audio && !audio.paused && !audio.muted && !audio.seeking && audio.readyState >= 3) {
      if (radioDsp.isAttachedTo(audio)) radioDsp.readVinylBands(this.raw);
      else if (source.setId) this.readNative(audio);
    }
    for (let i = 0; i < 3; i++) {
      const target = 1 - Math.exp(-this.raw[i] * GAIN[i]);
      const tau = target > this.follower[i] ? 0.055 + i * 0.025 : 0.28 + i * 0.07;
      this.follower[i] += (target - this.follower[i]) * -Math.expm1(-dt / tau);
      this.bands[i] += (this.follower[i] - this.bands[i]) * -Math.expm1(-dt / 0.065);
    }
    return this.bands;
  }

  reset() {
    this.pending.forEach((op) => op.abort());
    this.pending.clear();
    this.blocks.clear();
    this.key = '';
    this.retryAt = 0;
    this.bands.fill(0);
    this.follower.fill(0);
  }
}
