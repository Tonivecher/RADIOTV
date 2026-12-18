#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHANNEL_IDS, readAvailableSets, calculateBroadcast } from './broadcast.mjs';
import {
  validateSyncTarget, quoteRsyncShellArgs, remoteListCommand, parseRemoteState, remoteDeleteCommand,
} from './sync-args.mjs';
import { getAudioCacheDir, getCachedAudioInfo } from './media.mjs';
import { getMediaUrlTtlSec } from './mediaEdge.mjs';

const MAX_SYNC_OUTPUT = 8 * 1024 * 1024;

const DB_PATH = path.join(
  process.env.RADIOTV_DATA_DIR || path.dirname(fileURLToPath(import.meta.url)),
  'radiotv.sqlite'
);
const CACHE_DIR = getAudioCacheDir();
const REMOTE_HOST = (process.env.RADIOTV_SYNC_HOST || '').trim();
const REMOTE_DIR = (process.env.RADIOTV_SYNC_DIR || '/var/cache/radiotv/audio').trim();
const SSH_KEY = (process.env.RADIOTV_SYNC_SSH_KEY || '').trim();
const KNOWN_HOSTS = (process.env.RADIOTV_SYNC_KNOWN_HOSTS || '/etc/radiotv/known_hosts').trim();
const MANIFEST_PATH = (
  process.env.RADIOTV_SYNC_MANIFEST || path.join(path.dirname(CACHE_DIR), 'edge-pl-manifest.json')
).trim();
const BWLIMIT_KBPS = Number(process.env.RADIOTV_SYNC_BWLIMIT_KBPS) || 6000;
const MIN_FREE_GB = Number(process.env.RADIOTV_EDGE_MIN_FREE_GB) || 12;
const MIN_FREE_BYTES = MIN_FREE_GB * 1024 * 1024 * 1024;
const OWN_CACHE_NAME = /^[a-f0-9]{64}\.m4a$/;
const PRUNE_LEGACY = process.argv.includes('--prune-legacy');

function buildSshArgs() {
  const args = [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=10',
    '-o', 'ServerAliveCountMax=3',
    '-o',
    'StrictHostKeyChecking=yes',
  ];
  if (KNOWN_HOSTS) {
    const knownHosts = KNOWN_HOSTS.replace(/[\\"]/g, '\\$&');
    args.push('-o', `UserKnownHostsFile="${knownHosts}"`);
  }
  if (SSH_KEY) {
    args.push('-i', SSH_KEY, '-o', 'IdentitiesOnly=yes');
  }
  return args;
}

async function getPrioritizedReadyFiles() {
  const now = Date.now();
  const database = new DatabaseSync(DB_PATH, { readOnly: true });
  let availableSets;
  try {
    database.exec('PRAGMA busy_timeout = 20');
    availableSets = await readAvailableSets(database);
  } finally {
    database.close();
  }
  const byId = new Map(availableSets.map((row) => [row.id, row]));
  const ordered = [];
  const seen = new Set();

  const pushId = (id) => {
    if (!id || seen.has(id)) return;
    const row = byId.get(id);
    if (row) {
      seen.add(id);
      ordered.push(row);
    }
  };

  for (const chId of CHANNEL_IDS) {
    const b = calculateBroadcast(chId, now, availableSets);
    pushId(b.setId);
    for (const slot of b.schedule || []) {
      pushId(slot.setId);
    }
  }
  for (const row of availableSets) {
    pushId(row.id);
  }

  const ready = [];
  const validV2Names = new Set();
  for (const row of ordered) {
    const info = getCachedAudioInfo(row.filepath);
    if (!info) continue;
    validV2Names.add(info.filename);
    if (info.ready) {
      try {
        const stat = fs.statSync(info.targetPath);
        ready.push({
          setId: row.id,
          filename: info.filename,
          size: stat.size,
        });
      } catch {
        // skip disappearing file
      }
    }
  }
  return { ready, validV2Names };
}

function pruneLocalLegacyCache(validV2Names) {
  let removedCount = 0;
  let removedBytes = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(CACHE_DIR);
  } catch {
    return { removedCount, removedBytes };
  }

  for (const name of entries) {
    if (!OWN_CACHE_NAME.test(name)) continue;
    if (validV2Names.has(name)) continue;
    const fullPath = path.join(CACHE_DIR, name);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      fs.unlinkSync(fullPath);
      removedCount += 1;
      removedBytes += stat.size;
    } catch {
      // ignore
    }
  }
  return { removedCount, removedBytes };
}

async function runSyncCommand(bin, args, signal, timeout) {
  signal.throwIfAborted();
  const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
  const chunks = [];
  let size = 0;
  let failure;
  const stop = (error) => {
    failure ??= error;
    if (!child.pid) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (killError) {
      if (killError.code !== 'ESRCH') child.kill('SIGKILL');
    }
  };
  const cancel = () => stop(signal.reason);
  const timer = setTimeout(() => stop(new Error('Edge sync command timed out')), timeout);
  signal.addEventListener('abort', cancel, { once: true });
  child.stdout.on('data', (chunk) => {
    if (failure) return;
    size += chunk.length;
    if (size > MAX_SYNC_OUTPUT) stop(new Error('Edge sync command output exceeded limit'));
    else chunks.push(chunk);
  });
  try {
    const [exitCode] = await once(child, 'close');
    if (failure) throw failure;
    if (exitCode !== 0) throw new Error(`Edge sync command failed (${exitCode})`);
    return Buffer.concat(chunks, size);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

function runRemote(command, signal) {
  return runSyncCommand('ssh', [...buildSshArgs(), '--', REMOTE_HOST, command], signal, 60_000);
}

async function uploadFiles(toUpload, signal) {
  const temporaryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'radiotv-rsync-'));
  const listFile = path.join(temporaryDir, 'files');
  try {
    fs.writeFileSync(listFile, toUpload.join('\0') + '\0', { mode: 0o600, flag: 'wx' });
    const args = [
      '-a', '--chmod=F640', '--timeout=60', `--bwlimit=${BWLIMIT_KBPS}`,
      '-s', '--from0', '--files-from', listFile,
      '-e', quoteRsyncShellArgs(['ssh', ...buildSshArgs()]), '--',
      `${CACHE_DIR}/`, `${REMOTE_HOST}:${REMOTE_DIR}/`,
    ];
    const lowPriority = process.platform === 'linux' &&
      fs.existsSync('/usr/bin/nice') && fs.existsSync('/usr/bin/ionice');
    await runSyncCommand(lowPriority ? '/usr/bin/nice' : 'rsync',
      lowPriority ? ['-n', '19', '/usr/bin/ionice', '-c', '3', 'rsync', ...args] : args,
      signal, 60 * 60_000);
  } finally {
    fs.rmSync(temporaryDir, { recursive: true, force: true });
  }
}

export async function publishEdgeSync(ready, {
  inventory, upload, publish, remove, minFreeBytes, previous = {}, clock = Date.now,
  retireAfterMs = getMediaUrlTtlSec() * 1000 + 10_000,
}) {
  if (ready.length === 0) return false;
  const before = await inventory();
  const used = [...before.remoteFiles.values()].reduce((acc, size) => acc + size, 0);
  const totalBudget = Math.max(0, before.availBytes + used - minFreeBytes);
  const desired = new Map();
  let total = 0;
  let uploadBytes = 0;
  const toUpload = [];
  for (const { filename, size } of ready) {
    if (desired.has(filename)) continue;
    if (total + size > totalBudget) break;
    desired.set(filename, size);
    total += size;
    if (before.remoteFiles.get(filename) !== size) {
      toUpload.push(filename);
      uploadBytes += size;
    }
  }
  if (desired.size === 0) return false;
  if (toUpload.length && uploadBytes > Math.max(0, before.availBytes - minFreeBytes)) {
    throw new Error('Insufficient edge space for a safe upload before retirement');
  }
  if (toUpload.length) await upload(toUpload);
  const after = await inventory();
  for (const [filename, size] of desired) {
    if (after.remoteFiles.get(filename) !== size) {
      throw new Error('Edge inventory does not match the uploaded files');
    }
  }

  // Stop advertising retired names first. Previously issued links retain their TTL.
  const now = clock();
  const retiredAt = Object.create(null);
  const deletable = [];
  for (const name of after.remoteFiles.keys()) {
    if (desired.has(name) || !OWN_CACHE_NAME.test(name)) continue;
    const timestamp = previous.retiredAt?.[name];
    retiredAt[name] = Number.isFinite(timestamp) && timestamp <= now ? timestamp : now;
    if (now - retiredAt[name] >= retireAfterMs) deletable.push(name);
  }
  await publish({ updatedAt: now, availBytes: after.availBytes, files: [...desired.keys()].sort(), retiredAt });
  if (deletable.length) await remove(deletable);
  return true;
}

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) || {};
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return {};
  }
}

function writeManifest(data) {
  const tempDir = fs.mkdtempSync(path.join(path.dirname(MANIFEST_PATH), '.edge-manifest-'));
  const temp = path.join(tempDir, 'manifest.json');
  try {
    fs.writeFileSync(temp, JSON.stringify({ ...data, host: REMOTE_HOST }), { mode: 0o640, flag: 'wx' });
    fs.renameSync(temp, MANIFEST_PATH);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function syncToEdge() {
  if (REMOTE_HOST) validateSyncTarget(REMOTE_HOST, REMOTE_DIR);
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    const { ready, validV2Names } = await getPrioritizedReadyFiles();
    let published = false;
    if (REMOTE_HOST) {
      const inventory = async () => parseRemoteState(await runRemote(remoteListCommand(REMOTE_DIR), controller.signal));
      published = await publishEdgeSync(ready, {
        inventory,
        upload: (names) => uploadFiles(names, controller.signal),
        publish: (data) => {
          controller.signal.throwIfAborted();
          writeManifest(data);
        },
        remove: async (names) => {
          for (let i = 0; i < names.length; i += 128) {
            await runRemote(remoteDeleteCommand(REMOTE_DIR, names.slice(i, i + 128)), controller.signal);
          }
        },
        minFreeBytes: MIN_FREE_BYTES,
        previous: ready.length > 0 ? readManifest() : {},
      });
      console.log(published ? '[SYNC] Manifest updated' : '[SYNC] No publishable media');
    } else {
      console.log(`[SYNC] RADIOTV_SYNC_HOST not set; local ready=${ready.length}`);
    }

    controller.signal.throwIfAborted();
    if (PRUNE_LEGACY && ready.length > 0 && (!REMOTE_HOST || published)) {
      const { removedCount } = pruneLocalLegacyCache(validV2Names);
      if (removedCount > 0) console.log(`[SYNC] Pruned ${removedCount} legacy local cache files`);
    }
  } finally {
    process.removeListener('SIGINT', abort);
    process.removeListener('SIGTERM', abort);
  }
}

// The dedicated SQLite file only holds an OS lock. No transaction touches the radio database.
export async function withSyncLock(lockPath, run) {
  const lock = new DatabaseSync(lockPath);
  try {
    try {
      lock.exec('PRAGMA busy_timeout = 0; BEGIN IMMEDIATE');
    } catch (error) {
      if (error.errcode === 5) return false; // SQLITE_BUSY
      throw error;
    }
    await run();
    return true;
  } finally {
    lock.close();
  }
}

async function runLocked() {
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  const executed = await withSyncLock(`${MANIFEST_PATH}.lock.sqlite`, syncToEdge);
  if (!executed) console.log('[SYNC] Lock held; skipping overlapping run');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runLocked().catch((err) => {
    console.error('[SYNC] Edge sync failed:', err.code || err.name);
    process.exitCode = 1;
  });
}
