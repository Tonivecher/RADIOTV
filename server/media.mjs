import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';

const execFileAsync = promisify(execFile);

const DEFAULT_CACHE_DIR = '/var/cache/radiotv/audio';
const CACHE_DIR_MODE = 0o750;
const CACHE_FILE_MODE = 0o640;
const MEDIA_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];
const SUPPORTED_EXTENSIONS = new Set(['.m4a', '.mp3', '.flac', '.wav', '.aiff', '.ogg']);
const ALLOWED_CONTAINER_TAGS = new Set([
  'major_brand',
  'minor_version',
  'compatible_brands',
  'encoder',
  'language',
  'handler_name',
  'vendor_id',
]);
const CACHE_PROFILE_VERSION = 'v2-aac160-loudnorm';
const TARGET_BITRATE = process.env.RADIOTV_AUDIO_BITRATE || '160k';
const TARGET_SAMPLE_RATE = '44100';
const TARGET_CHANNELS = '2';
const LOUDNORM_FILTER = 'loudnorm=I=-14:TP=-1.5:LRA=11';
const ENCODE_TIMEOUT_MS = 1_800_000; // up to 30 min for very long sets under nice/ionice
const PROBE_TIMEOUT_MS = 30_000;
const EXEC_MAX_BUFFER_BYTES = 2 * 1024 * 1024;

function resolveMediaBinary(binaryName) {
  for (const dir of MEDIA_BIN_DIRS) {
    const candidate = path.join(dir, binaryName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return binaryName;
}

export const FFMPEG_BIN = resolveMediaBinary('ffmpeg');
export const FFPROBE_BIN = resolveMediaBinary('ffprobe');

const HAS_NICE = process.platform === 'linux' && fs.existsSync('/usr/bin/nice');
const HAS_IONICE = process.platform === 'linux' && fs.existsSync('/usr/bin/ionice');

const pendingJobs = new Map();
const pendingFastJobs = new Map();
let encodeQueue = Promise.resolve();
let fastQueue = Promise.resolve();
let prebakeController;
let prebakeTask;
const mediaShutdown = new AbortController();

function runMediaCommand(bin, args, { timeout, signal = mediaShutdown.signal }) {
  signal.throwIfAborted();
  const job = execFileAsync(bin, args, {
    timeout, killSignal: 'SIGKILL', maxBuffer: EXEC_MAX_BUFFER_BYTES,
  });
  const cancel = () => job.child.kill('SIGKILL');
  signal.addEventListener('abort', cancel, { once: true });
  return job.finally(() => signal.removeEventListener('abort', cancel));
}

export function getAudioCacheDir() {
  return process.env.RADIOTV_AUDIO_CACHE || DEFAULT_CACHE_DIR;
}

function getFfmpegThreads() {
  const raw = Number(process.env.RADIOTV_FFMPEG_THREADS);
  if (Number.isInteger(raw) && raw >= 1 && raw <= 4) {
    return String(raw);
  }
  return '1';
}

function getPrebakeDelayMs() {
  const raw = Number(process.env.RADIOTV_PREBAKE_DELAY_MS);
  if (Number.isFinite(raw) && raw >= 0) {
    return raw;
  }
  return process.env.NODE_ENV === 'production' ? 1500 : 0;
}

export function buildCacheKey(source, stat) {
  const fingerprint = JSON.stringify([
    CACHE_PROFILE_VERSION,
    TARGET_BITRATE,
    source,
    stat.size,
    stat.mtimeMs,
    stat.ctimeMs,
  ]);
  return crypto.createHash('sha256').update(fingerprint).digest('hex');
}

function buildEncodeArgs(source, outputPath) {
  return [
    '-nostdin',
    '-v',
    'error',
    '-threads',
    getFfmpegThreads(),
    '-i',
    source,
    '-vn',
    '-sn',
    '-dn',
    '-map',
    '0:a:0',
    '-map_metadata',
    '-1',
    '-map_metadata:s:a',
    '-1',
    '-map_chapters',
    '-1',
    '-af',
    LOUDNORM_FILTER,
    '-c:a',
    'aac',
    '-profile:a',
    'aac_low',
    '-b:a',
    TARGET_BITRATE,
    '-ar',
    TARGET_SAMPLE_RATE,
    '-ac',
    TARGET_CHANNELS,
    '-movflags',
    '+faststart',
    '-fflags',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    '-y',
    outputPath,
  ];
}

export function wrapLowPriorityCommand(bin, args) {
  if (HAS_NICE && HAS_IONICE) {
    return { bin: '/usr/bin/nice', args: ['-n', '19', '/usr/bin/ionice', '-c', '3', bin, ...args] };
  }
  if (HAS_NICE) {
    return { bin: '/usr/bin/nice', args: ['-n', '19', bin, ...args] };
  }
  return { bin, args };
}

/**
 * Verifies MP4 box layout so `moov` appears before `mdat` (+faststart).
 */
export async function hasFaststartMoovBeforeMdat(filePath) {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const stat = await fh.stat();
    let offset = 0;
    const header = Buffer.alloc(16);
    let moovOffset = -1;
    let mdatOffset = -1;

    while (offset + 8 <= stat.size) {
      const { bytesRead } = await fh.read(header, 0, 16, offset);
      if (bytesRead < 8) break;

      let size = header.readUInt32BE(0);
      const type = header.subarray(4, 8).toString('ascii');
      if (size === 1) {
        if (bytesRead < 16) break;
        const bigSize = header.readBigUInt64BE(8);
        size = Number(bigSize);
      } else if (size === 0) {
        size = stat.size - offset;
      }

      if (type === 'moov' && moovOffset === -1) moovOffset = offset;
      if (type === 'mdat' && mdatOffset === -1) mdatOffset = offset;
      if (moovOffset !== -1 && mdatOffset !== -1) break;

      if (!Number.isFinite(size) || size < 8) break;
      offset += size;
    }

    return moovOffset !== -1 && (mdatOffset === -1 || moovOffset < mdatOffset);
  } finally {
    await fh.close();
  }
}

export async function verifySanitizedAudio(filePath, signal) {
  const { stdout } = await runMediaCommand(
    FFPROBE_BIN,
    ['-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', filePath],
    { timeout: PROBE_TIMEOUT_MS, signal }
  );

  const info = JSON.parse(stdout);
  if (
    info.chapters?.length ||
    info.streams?.length !== 1 ||
    info.streams[0].codec_type !== 'audio'
  ) {
    throw new Error('Unexpected media streams');
  }

  const audioStream = info.streams[0];
  if (audioStream.codec_name !== 'aac') {
    throw new Error(`Unexpected audio codec: ${audioStream.codec_name}`);
  }
  const profile = String(audioStream.profile || '').toUpperCase();
  if (profile && !profile.includes('LC')) {
    throw new Error(`Unexpected AAC profile: ${audioStream.profile}`);
  }

  const tagContainers = [info.format?.tags, ...info.streams.map((stream) => stream.tags)];
  for (const tags of tagContainers) {
    for (const tagName of Object.keys(tags || {})) {
      if (!ALLOWED_CONTAINER_TAGS.has(tagName.toLowerCase())) {
        throw new Error(`Unexpected media metadata: ${tagName}`);
      }
    }
  }

  const faststartOk = await hasFaststartMoovBeforeMdat(filePath);
  if (!faststartOk) {
    throw new Error('Missing +faststart (moov must precede mdat)');
  }

  return info;
}

async function encodeToCache(source, key, targetPath, initialStat, signal) {
  signal.throwIfAborted();
  const cacheDir = getAudioCacheDir();
  await fs.promises.mkdir(cacheDir, { recursive: true, mode: CACHE_DIR_MODE });
  if (fs.existsSync(targetPath)) {
    return targetPath;
  }

  const tempPath = path.join(cacheDir, `.tmp-${key}-${crypto.randomUUID()}.m4a`);
  try {
    const encodeArgs = buildEncodeArgs(source, tempPath);
    const cmd = wrapLowPriorityCommand(FFMPEG_BIN, encodeArgs);
    await runMediaCommand(cmd.bin, cmd.args, { timeout: ENCODE_TIMEOUT_MS, signal });

    await verifySanitizedAudio(tempPath, signal);
    signal.throwIfAborted();

    const currentStat = await fs.promises.stat(source);
    if (
      currentStat.size !== initialStat.size ||
      currentStat.mtimeMs !== initialStat.mtimeMs ||
      currentStat.ctimeMs !== initialStat.ctimeMs
    ) {
      throw new Error('Audio source changed during preparation');
    }

    await fs.promises.chmod(tempPath, CACHE_FILE_MODE).catch(() => {});
    await fs.promises.rename(tempPath, targetPath);
    return targetPath;
  } finally {
    await fs.promises.rm(tempPath, { force: true }).catch(() => {});
  }
}

/**
 * Synchronously checks whether a source file already has a baked v2 `.m4a` in cache.
 */
export function getCachedAudioInfo(source) {
  if (!source) return null;
  let stat;
  try {
    stat = fs.statSync(source);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  const ext = path.extname(source).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) return null;

  const key = buildCacheKey(source, stat);
  const filename = `${key}.m4a`;
  const targetPath = path.join(getAudioCacheDir(), filename);
  return {
    key,
    filename,
    targetPath,
    ready: fs.existsSync(targetPath),
  };
}

/**
 * Original files are read-only. Public streams use an atomically published AAC-LC .m4a
 * with +faststart, loudnorm, and zero source metadata/chapters.
 */
export async function sanitizedAudioPath(source, signal = mediaShutdown.signal) {
  signal.throwIfAborted();
  const stat = await fs.promises.stat(source);
  if (!stat.isFile()) {
    throw new Error('Audio source unavailable');
  }

  const ext = path.extname(source).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new Error('Unsupported audio container');
  }

  const key = buildCacheKey(source, stat);
  const targetPath = path.join(getAudioCacheDir(), `${key}.m4a`);
  if (fs.existsSync(targetPath)) {
    return targetPath;
  }
  if (pendingJobs.has(key)) {
    return pendingJobs.get(key);
  }

  const job = encodeQueue
    .catch(() => {})
    .then(() => encodeToCache(source, key, targetPath, stat, signal));

  encodeQueue = job;
  pendingJobs.set(key, job);
  try {
    return await job;
  } finally {
    pendingJobs.delete(key);
  }
}

async function verifyFastRemuxedAudio(filePath) {
  const { stdout } = await runMediaCommand(
    FFPROBE_BIN,
    ['-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', filePath],
    { timeout: PROBE_TIMEOUT_MS }
  );

  const info = JSON.parse(stdout);
  if (
    info.chapters?.length ||
    info.streams?.length !== 1 ||
    info.streams[0].codec_type !== 'audio'
  ) {
    throw new Error('Unexpected media streams');
  }

  const tagContainers = [info.format?.tags, ...info.streams.map((stream) => stream.tags)];
  for (const tags of tagContainers) {
    for (const tagName of Object.keys(tags || {})) {
      if (!ALLOWED_CONTAINER_TAGS.has(tagName.toLowerCase())) {
        throw new Error(`Unexpected media metadata: ${tagName}`);
      }
    }
  }
}

/**
 * Fast (~1-2s) metadata-stripped copy fallback used ONLY when a listener hits a set
 * whose full AAC-LC + loudnorm v2 pre-bake hasn't completed yet. Never blocks on encodeQueue.
 */
export async function fastFallbackAudioPath(source) {
  const stat = await fs.promises.stat(source);
  if (!stat.isFile()) {
    throw new Error('Audio source unavailable');
  }

  const ext = path.extname(source).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new Error('Unsupported audio container');
  }

  const key = buildCacheKey(source, stat);
  const v2Path = path.join(getAudioCacheDir(), `${key}.m4a`);
  if (fs.existsSync(v2Path)) {
    return { path: v2Path, ext: '.m4a', isV2: true };
  }

  const cacheDir = getAudioCacheDir();
  const fastPath = path.join(cacheDir, `.fast-${key}${ext}`);
  if (fs.existsSync(fastPath)) {
    return { path: fastPath, ext, isV2: false };
  }

  if (pendingFastJobs.has(key)) {
    return pendingFastJobs.get(key);
  }

  const job = fastQueue.catch(() => {}).then(async () => {
    mediaShutdown.signal.throwIfAborted();
    if (fs.existsSync(v2Path)) return { path: v2Path, ext: '.m4a', isV2: true };
    await fs.promises.mkdir(cacheDir, { recursive: true, mode: CACHE_DIR_MODE });
    if (fs.existsSync(fastPath)) {
      return { path: fastPath, ext, isV2: false };
    }
    const tempPath = path.join(cacheDir, `.tmp-fast-${key}-${crypto.randomUUID()}${ext}`);
    try {
      const args = [
        '-nostdin',
        '-v',
        'error',
        '-threads',
        '1',
        '-i',
        source,
        '-vn',
        '-sn',
        '-dn',
        '-map',
        '0:a:0',
        '-map_metadata',
        '-1',
        '-map_metadata:s:a',
        '-1',
        '-map_chapters',
        '-1',
        '-c:a',
        'copy',
        '-fflags',
        '+bitexact',
        '-flags:a',
        '+bitexact',
      ];
      if (ext === '.mp3') {
        args.push('-id3v2_version', '0', '-write_id3v1', '0');
      } else if (ext === '.m4a') {
        args.push('-movflags', '+faststart');
      }
      args.push('-y', tempPath);

      const command = wrapLowPriorityCommand(FFMPEG_BIN, args);
      await runMediaCommand(command.bin, command.args, { timeout: 120_000 });
      await verifyFastRemuxedAudio(tempPath);
      mediaShutdown.signal.throwIfAborted();
      if (fs.existsSync(v2Path)) return { path: v2Path, ext: '.m4a', isV2: true };
      await fs.promises.chmod(tempPath, CACHE_FILE_MODE).catch(() => {});
      await fs.promises.rename(tempPath, fastPath);
      return { path: fastPath, ext, isV2: false };
    } finally {
      await fs.promises.rm(tempPath, { force: true }).catch(() => {});
    }
  });

  fastQueue = job;
  pendingFastJobs.set(key, job);
  try {
    return await job;
  } finally {
    pendingFastJobs.delete(key);
  }
}

/**
 * Sequentially pre-bakes all sets in the background (1 file at a time, low CPU/IO priority).
 * Re-evaluates schedule priority before every single file so on-air & upcoming slots always go first.
 */
export function startBackgroundPrebake(getPrioritizedSources, onBaked = null) {
  if (prebakeTask || mediaShutdown.signal.aborted || process.env.RADIOTV_DISABLE_PREBAKE === '1') return;
  const controller = new AbortController();
  prebakeController = controller;
  const { signal } = controller;

  const run = async () => {
    const failedRecently = new Map();
    const retryCooldownMs = 10 * 60_000;
    const delayMs = getPrebakeDelayMs();
    while (!signal.aborted) {
      let nextRetry = Infinity;
      const now = Date.now();
      const next = getPrioritizedSources().find((item) => {
        const info = getCachedAudioInfo(item.filepath);
        if (!info || info.ready) return false;
        const retryAt = failedRecently.get(info.key) ?? 0;
        if (retryAt <= now) return true;
        nextRetry = Math.min(nextRetry, retryAt);
        return false;
      });
      if (!next) {
        if (!Number.isFinite(nextRetry)) return;
        await sleep(nextRetry - now, undefined, { signal, ref: false });
        continue;
      }

      const info = getCachedAudioInfo(next.filepath);
      if (!info) continue;
      try {
        const outPath = await sanitizedAudioPath(next.filepath, signal);
        failedRecently.delete(info.key);
        if (signal.aborted) return;
        const origExt = path.extname(next.filepath).toLowerCase();
        await fs.promises.rm(path.join(getAudioCacheDir(), `.fast-${info.key}${origExt}`), {
          force: true,
        }).catch(() => {});
        if (!signal.aborted) onBaked?.(next, outPath);
      } catch (error) {
        if (signal.aborted) return;
        failedRecently.set(info.key, Date.now() + retryCooldownMs);
        console.error(`[RADIOTV] Pre-bake failed for ${next.id || 'set'}:`, error.code || error.name);
      }
      if (delayMs > 0) await sleep(delayMs, undefined, { signal, ref: false });
    }
  };

  prebakeTask = Promise.resolve().then(run).catch((error) => {
    if (!signal.aborted) console.error('[RADIOTV] Pre-bake worker failed:', error.code || error.name);
  }).finally(() => {
    prebakeController = undefined;
    prebakeTask = undefined;
  });
}

export function stopBackgroundPrebake() {
  prebakeController?.abort();
  return prebakeTask;
}

export function stopMediaWorkers() {
  mediaShutdown.abort();
  return Promise.allSettled([stopBackgroundPrebake(), ...pendingJobs.values(), ...pendingFastJobs.values()]);
}
