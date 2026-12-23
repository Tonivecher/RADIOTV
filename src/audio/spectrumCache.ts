export const SPECTRUM_PART_SEC = 60;
export const SPECTRUM_FPS = 25;
const MAX_BLOCK_BYTES = SPECTRUM_PART_SEC * SPECTRUM_FPS * 3;
const GAIN: readonly [number, number, number] = [5.4, 8, 24];
const FETCH_TIMEOUT_MS = 9000;
const RETRY_BACKOFF_MS = 4000;

interface PendingRequest {
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

export interface NativeSpectrumSample {
  raw: [number, number, number];
  bands: [number, number, number];
}

let activeKey = '';
let retryAt = 0;
const blocks = new Map<number, Uint8Array>();
const pending = new Map<number, PendingRequest>();

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

function normalizeStream(channelId: string, setId: string | number | undefined | null): string | null {
  if (typeof channelId !== 'string' || !channelId.trim()) return null;
  if (setId === undefined || setId === null) return null;
  const setKey = String(setId);
  if (!setKey.trim()) return null;
  return `${channelId}/${setKey}`;
}

function clearCache(): void {
  pending.forEach(({ controller, timer }) => {
    clearTimeout(timer);
    controller.abort();
  });
  pending.clear();
  blocks.clear();
  retryAt = 0;
}

function requestBlock(streamKey: string, index: number): void {
  if (
    index < 0 ||
    pending.has(index) ||
    blocks.has(index) ||
    performance.now() < retryAt
  ) {
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  pending.set(index, { controller, timer });

  let request: Promise<Response>;
  try {
    request = fetch(`/api/radio/spectrum/${streamKey}/${index}`, {
      signal: controller.signal,
    });
  } catch (error) {
    request = Promise.reject(error);
  }

  request
    .then(async (res) => {
      const contentType = res.headers?.get?.('content-type') ?? '';
      if (!res.ok || !contentType.startsWith('application/octet-stream')) {
        throw new Error('Spectrum unavailable');
      }
      const data = new Uint8Array(await res.arrayBuffer());
      if (!data.length || data.length > MAX_BLOCK_BYTES || data.length % 3 !== 0) {
        throw new Error('Invalid spectrum block');
      }
      if (activeKey === streamKey && !controller.signal.aborted) {
        blocks.set(index, data);
      }
    })
    .catch(() => {
      if (activeKey === streamKey && pending.get(index)?.controller === controller) {
        retryAt = performance.now() + RETRY_BACKOFF_MS;
      }
    })
    .finally(() => {
      clearTimeout(timer);
      if (activeKey === streamKey && pending.get(index)?.controller === controller) {
        pending.delete(index);
      }
    });
}

export function ensureSpectrumBlocks(
  channelId: string,
  setId: string | number,
  timeSec: number,
  durationSec: number
): boolean {
  const streamKey = normalizeStream(channelId, setId);
  if (!streamKey) return false;

  if (activeKey !== streamKey) {
    clearCache();
    activeKey = streamKey;
  }

  const safeTime = Number.isFinite(timeSec) && timeSec > 0 ? timeSec : 0;
  const index = Math.floor(safeTime / SPECTRUM_PART_SEC);

  for (const minute of blocks.keys()) {
    if (minute < index - 1 || minute > index + 1) {
      blocks.delete(minute);
    }
  }

  requestBlock(streamKey, index);

  const end = (index + 1) * SPECTRUM_PART_SEC;
  const validDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (safeTime > end - 6 && (validDuration <= 0 || validDuration > end)) {
    requestBlock(streamKey, index + 1);
  }

  return true;
}

export function getSpectrumBlock(
  channelId: string,
  setId: string | number,
  minuteIndex: number
): Uint8Array | undefined {
  const streamKey = normalizeStream(channelId, setId);
  if (!streamKey || activeKey !== streamKey) return undefined;
  if (!Number.isInteger(minuteIndex) || minuteIndex < 0) return undefined;
  return blocks.get(minuteIndex);
}

export function sampleNativeSpectrum(
  channelId: string,
  setId: string | number,
  timeSec: number,
  durationSec: number,
  volume = 1
): NativeSpectrumSample | null {
  if (!ensureSpectrumBlocks(channelId, setId, timeSec, durationSec)) return null;

  const safeTime = Number.isFinite(timeSec) && timeSec > 0 ? timeSec : 0;
  const index = Math.floor(safeTime / SPECTRUM_PART_SEC);
  const data = getSpectrumBlock(channelId, setId, index);
  if (!data || data.length < 3) return null;

  const frames = Math.floor(data.length / 3);
  const frame = Math.max(0, (safeTime - index * SPECTRUM_PART_SEC) * SPECTRUM_FPS - 0.5);
  const i = Math.min(frames - 1, Math.floor(frame));
  const frac = Math.max(0, Math.min(1, frame - i));
  const nextData = i + 1 < frames ? undefined : getSpectrumBlock(channelId, setId, index + 1);
  const safeVolume = clamp01(Number.isFinite(volume) ? volume : 1);

  const raw: [number, number, number] = [0, 0, 0];
  const bands: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const a = data[i * 3 + k] ?? 0;
    const b = i + 1 < frames
      ? (data[(i + 1) * 3 + k] ?? a)
      : (nextData && nextData.length >= 3 ? (nextData[k] ?? a) : a);
    const v = ((a + (b - a) * frac) / 255) ** 2 * safeVolume;
    raw[k] = v;
    bands[k] = 1 - Math.exp(-v * GAIN[k]);
  }

  return { raw, bands };
}

export function resetSpectrumCacheForTests(): void {
  clearCache();
  activeKey = '';
}
