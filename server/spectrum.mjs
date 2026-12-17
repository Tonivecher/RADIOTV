import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { FFMPEG_BIN } from './media.mjs';

const run = promisify(execFile);
const HZ = 16000;
export const SEGMENT_SEC = 60;
const SAMPLES = HZ / 25;
const FRAME_BYTES = SAMPLES * 3 * 2;
const cache = new Map();
const pending = new Map();

// Measure a bounded slice of the actual set. Only three RMS values per 40 ms
// leave the server. No track metadata or PCM is included in this response.
async function decode(path, segment) {
  // Two biquads per crossover (4th-order Butterworth) keep bright mids out of the glints.
  const crossover = (type, hz) => [0.541196, 1.306563]
    .map((q) => type + '=f=' + hz + ':width_type=q:width=' + q)
    .join(',');
  const filter = [
    'aformat=sample_rates=' + HZ + ':channel_layouts=mono,asplit=3[l][m][h]',
    '[l]' + crossover('lowpass', 155) + '[lo]',
    '[m]' + crossover('highpass', 155) + ',' + crossover('lowpass', 2400) + '[mid]',
    '[h]' + crossover('highpass', 2400) + '[hi]',
    '[lo][mid][hi]join=inputs=3:channel_layout=3.0:map=0.0-FL|1.0-FR|2.0-FC',
  ].join(';');
  const { stdout } = await run(FFMPEG_BIN, [
    '-v', 'error', '-nostdin', '-ss', String(segment * SEGMENT_SEC),
    '-threads', '1', '-filter_threads', '1', '-i', path,
    '-t', String(SEGMENT_SEC), '-vn', '-af', filter, '-f', 's16le', 'pipe:1',
  ], { encoding: 'buffer', timeout: 12000, maxBuffer: HZ * SEGMENT_SEC * 6 + FRAME_BYTES });
  const result = Buffer.alloc(Math.ceil(stdout.length / FRAME_BYTES) * 3);
  for (let i = 0, out = 0; i < stdout.length; i += FRAME_BYTES) {
    const end = Math.min(stdout.length, i + FRAME_BYTES);
    for (let band = 0; band < 3; band++) {
      let sum = 0;
      for (let p = i + band * 2; p < end; p += 6) {
        const sample = stdout.readInt16LE(p) / 32768;
        sum += sample * sample;
      }
      // Square-root companding keeps quiet highs well above the quantisation floor.
      result[out++] = Math.round(255 * Math.sqrt(Math.sqrt(sum / SAMPLES)));
    }
  }
  return result;
}

export function spectrumSegment(key, path, segment) {
  const id = key + '/' + segment;
  if (cache.has(id)) return cache.get(id);
  if (pending.has(id)) return pending.get(id);
  if (pending.size >= 3) return null;
  const job = decode(path, segment).then((data) => {
    if (cache.size >= 12) cache.delete(cache.keys().next().value);
    cache.set(id, data);
    return data;
  }).finally(() => pending.delete(id));
  pending.set(id, job);
  return job;
}
