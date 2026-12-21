import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scheduleFfmpegWaveform, renderHeatmap } from './waveform.mjs';
import { CHANNELS, CHANNEL_IDS, calculateBroadcast, formatTimecode, listIndexedSets, readAvailableSets } from './broadcast.mjs';
import { FFPROBE_BIN } from './media.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.RADIOTV_DATA_DIR || __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'radiotv.sqlite');
const SOCIAL_FILTER = "user_id NOT GLOB 'u-seed-*'";
const SETS_DIRS = process.env.RADIOTV_SETS_DIRS
  ? process.env.RADIOTV_SETS_DIRS.split(path.delimiter).filter(Boolean)
  : [path.join(DATA_DIR, 'sets')];

const MIN_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const FFPROBE_TIMEOUT_MS = 6000;
const MIN_VALID_DURATION_SEC = 30;
const REFINED_WAVEFORM_POINTS = 240;
const HEATMAP_SEGMENTS = 60;
export const MOMENT_PAGE_SIZE = 240;
const FFPROBE_CONCURRENCY = 4;
const DEFAULT_CHAT_LIMIT = 50;

const AUDIO_EXT_MIME = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.aiff': 'audio/aiff',
  '.ogg': 'audio/ogg',
};

export { CHANNELS, CHANNEL_IDS };

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA busy_timeout = 20;
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS cabin_clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    cabin INTEGER,
    step TEXT,
    locale TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cabin_clicks_slug ON cabin_clicks(slug);
  CREATE INDEX IF NOT EXISTS idx_cabin_clicks_cabin ON cabin_clicks(cabin);

  CREATE TABLE IF NOT EXISTS sets (
    id TEXT PRIMARY KEY,
    seq_num INTEGER NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    short_code TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    frequency TEXT NOT NULL,
    sonic_tag TEXT NOT NULL,
    filepath TEXT NOT NULL,
    original_name TEXT NOT NULL,
    dedup_key TEXT NOT NULL UNIQUE,
    file_size INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    ext TEXT NOT NULL,
    duration_sec INTEGER NOT NULL,
    waveform_json TEXT,
    waveform_refined INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    callsign TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pin_hash TEXT NOT NULL,
    pin_salt TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    is_guest INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS waveform_moments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    set_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    callsign TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    timestamp_sec INTEGER NOT NULL,
    reaction_type TEXT NOT NULL,
    comment TEXT NOT NULL DEFAULT '',
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_moments_set_id ON waveform_moments(set_id, timestamp_sec);

  CREATE INDEX IF NOT EXISTS idx_moments_set_recent ON waveform_moments(set_id, id DESC)
    WHERE user_id NOT GLOB 'u-seed-*';

  CREATE TABLE IF NOT EXISTS moment_likes (
    moment_id INTEGER NOT NULL,
    user_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (moment_id, user_key)
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id TEXT NOT NULL DEFAULT 'ch-main',
    user_id TEXT NOT NULL,
    callsign TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    text TEXT NOT NULL,
    set_id TEXT NOT NULL,
    set_code TEXT NOT NULL,
    set_timestamp_sec INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_chat_visible ON chat_messages(id DESC)
    WHERE user_id NOT GLOB 'u-seed-*';

  CREATE TABLE IF NOT EXISTS chat_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    reaction_type TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(message_id, user_id, reaction_type)
  );

  CREATE INDEX IF NOT EXISTS idx_chat_reactions_msg ON chat_reactions(message_id);
`);

const insertClick = db.prepare(
  'INSERT INTO cabin_clicks (slug, cabin, step, locale, created_at) VALUES (?, ?, ?, ?, ?)'
);
export function recordCabinClick(slug, { cabin, step, locale }) {
  insertClick.run(slug, cabin, step, locale, Date.now());
}

export function cabinStats() {
  return db.prepare(`
    SELECT cabin, slug, COUNT(*) AS clicks FROM cabin_clicks
    GROUP BY cabin, slug ORDER BY cabin, slug
  `).all();
}

/**
 * Normalizes a filename for deduplication by stripping track index prefixes (e.g. "01. ", "31. ").
 */
function buildDedupKey(filename, fileSize) {
  const ext = path.extname(filename).toLowerCase();
  const base = path
    .basename(filename, ext)
    .replace(/^\d+[\s._-]+/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return `${fileSize}:${base}`;
}

/**
 * Probes exact audio duration in seconds via ffprobe.
 */
function probeDurationAsync(filepath) {
  return new Promise((resolve) => {
    execFile(
      FFPROBE_BIN,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filepath,
      ],
      { timeout: FFPROBE_TIMEOUT_MS },
      (err, stdout) => {
        if (err || !stdout) {
          return resolve(0);
        }
        const parsed = parseFloat(stdout.trim());
        if (Number.isFinite(parsed) && parsed > MIN_VALID_DURATION_SEC) {
          resolve(Math.round(parsed));
        } else {
          resolve(0);
        }
      }
    );
  });
}

function repairMovedSetPath(existingByKey, dedupKey, fullPath, name) {
  const existing = existingByKey.get(dedupKey);
  if (existing && !fs.existsSync(existing.filepath)) {
    db.prepare('UPDATE sets SET filepath = ?, original_name = ? WHERE id = ?').run(
      fullPath,
      name,
      existing.id
    );
    existing.filepath = fullPath;
  }
}

/**
 * Scans SETS_DIRS, deduplicates audio files > 5MB, probes exact durations via ffprobe,
 * and stores verified durations. Waveforms are decoded on demand for the active set.
 */
export async function scanAndSyncSets() {
  for (const dir of SETS_DIRS) {
    if (dir.startsWith(__dirname) && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const existingRows = db.prepare('SELECT * FROM sets ORDER BY seq_num ASC').all();
  const existingByKey = new Map(existingRows.map((r) => [r.dedup_key, r]));
  const seenDedupKeys = new Set(existingByKey.keys());
  let maxSeq = existingRows.reduce((m, r) => Math.max(m, r.seq_num), 0);

  const candidates = [];

  for (const dir of SETS_DIRS) {
    if (!fs.existsSync(dir)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(dir).sort();
    } catch {
      continue;
    }

    for (const name of entries) {
      if (name.startsWith('.')) continue;
      const ext = path.extname(name).toLowerCase();
      if (!AUDIO_EXT_MIME[ext]) continue;

      const fullPath = path.join(dir, name);
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size < MIN_FILE_SIZE_BYTES) continue;

      const dedupKey = buildDedupKey(name, stat.size);
      repairMovedSetPath(existingByKey, dedupKey, fullPath, name);

      if (seenDedupKeys.has(dedupKey)) {
        continue;
      }
      seenDedupKeys.add(dedupKey);
      candidates.push({
        name,
        fullPath,
        ext,
        mimeType: AUDIO_EXT_MIME[ext],
        fileSize: stat.size,
        dedupKey,
      });
    }
  }

  if (candidates.length > 0) {
    const durations = [];
    for (let i = 0; i < candidates.length; i += FFPROBE_CONCURRENCY) {
      durations.push(...await Promise.all(
        candidates.slice(i, i + FFPROBE_CONCURRENCY).map((c) => probeDurationAsync(c.fullPath))
      ));
    }

    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO sets (
        id, seq_num, code, short_code, channel_id, frequency, sonic_tag,
        filepath, original_name, dedup_key, file_size, mime_type, ext,
        duration_sec, waveform_json, waveform_refined, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);

    const now = Date.now();
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (!durations[i]) continue;
      maxSeq += 1;
      const numStr = String(maxSeq).padStart(3, '0');
      const id = `s-${numStr}`;
      const shortCode = `S-${numStr}`;
      const code = `Эфир S-${numStr}`;

      const chId = CHANNEL_IDS[(maxSeq - 1) % CHANNEL_IDS.length];
      const channelMeta = CHANNELS[chId];

      insertStmt.run(
        id,
        maxSeq,
        code,
        shortCode,
        chId,
        channelMeta.frequency,
        channelMeta.subtitle,
        c.fullPath,
        c.name,
        c.dedupKey,
        c.fileSize,
        c.mimeType,
        c.ext,
        durations[i],
        null,
        now
      );
    }
  }

  if (availableSetsSnapshot) await refreshAvailableSets();
  return db.prepare('SELECT COUNT(*) AS cnt FROM sets').get().cnt;
}

/**
 * Strips all internal file paths and original filenames before returning any set info.
 * CRITICAL: ZERO TRACK-ID LEAK.
 */
export function sanitizeSetRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    setId: row.id,
    seqNum: row.seq_num,
    code: row.code,
    shortCode: row.short_code,
    channelId: row.channel_id,
    frequency: '',
    sonicTag: Object.hasOwn(CHANNELS, row.channel_id) ? CHANNELS[row.channel_id].subtitle : '',
    durationSec: row.duration_sec,
    durationFormatted: formatTimecode(row.duration_sec),
  };
}

/**
 * Resolves a set row (including internal filepath for streaming ONLY) by id, shortCode, code, or seq_num.
 */
const SET_LOOKUP_COLUMNS = `
  id, seq_num, code, short_code, channel_id, frequency, sonic_tag,
  filepath, original_name, dedup_key, file_size, mime_type, ext, duration_sec, waveform_refined, created_at
`;

export function getInternalSetById(rawId) {
  if (!rawId || (typeof rawId !== 'string' && !Number.isSafeInteger(rawId))) return null;
  const val = String(rawId).trim();
  const lower = val.toLowerCase();

  let row = db
    .prepare(
      `SELECT ${SET_LOOKUP_COLUMNS} FROM sets
       WHERE id = ? COLLATE NOCASE OR lower(short_code) = ? OR lower(code) = ?`
    )
    .get(lower, lower, lower);

  if (!row && /^\d+$/.test(val)) {
    row = db.prepare(`SELECT ${SET_LOOKUP_COLUMNS} FROM sets WHERE seq_num = ?`).get(Number(val));
  }
  return row || null;
}

let availableSetsSnapshot;

export async function refreshAvailableSets() {
  availableSetsSnapshot = await readAvailableSets(db);
}

/**
 * HTTP uses a periodically refreshed catalog. Direct callers without a refresher
 * (e.g. maintenance tools) get the current filesystem state on every call.
 */
export function getAvailableSets() {
  return availableSetsSnapshot ?? listIndexedSets(db).filter((row) => {
    try {
      return fs.statSync(row.filepath).isFile();
    } catch {
      return false;
    }
  });
}

export function getCurrentBroadcast(channelId = 'ch-main', nowMs = Date.now(), availableSets = getAvailableSets()) {
  const broadcast = calculateBroadcast(channelId, nowMs, availableSets);
  const currentRow = availableSets.find((row) => row.id === broadcast.setId);
  if (currentRow && !currentRow.waveform_refined && currentRow.filepath) {
    scheduleFfmpegWaveform(currentRow.id, currentRow.filepath, (refinedPeaks) => {
      try {
        db.prepare(
          `UPDATE sets SET waveform_json = ?, waveform_refined = 1 WHERE id = ?`
        ).run(JSON.stringify(refinedPeaks), currentRow.id);
        currentRow.waveform_refined = 1;
        const cached = availableSetsSnapshot?.find((row) => row.id === currentRow.id);
        if (cached) cached.waveform_refined = 1;
      } catch (err) {
        console.error('[RADIOTV] Waveform update failed:', err.code || err.name);
      }
    });
  }
  return broadcast;
}

/**
 * Only verified ffmpeg peaks are public. Legacy byte envelopes remain private.
 */
export function getWaveformForSet(setId) {
  const row = db.prepare('SELECT waveform_json, waveform_refined FROM sets WHERE id = ?').get(setId);
  if (!row || row.waveform_refined !== 1 || !row.waveform_json) return [];
  try {
    const parsed = JSON.parse(row.waveform_json);
    if (
      Array.isArray(parsed) &&
      parsed.length === REFINED_WAVEFORM_POINTS &&
      parsed.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    ) {
      return parsed;
    }
  } catch {
    // Unusable cache stays unavailable; never stamp fabricated peaks as refined.
  }
  return [];
}

function formatMomentRow(r) {
  return {
    id: r.id,
    setId: r.set_id,
    userId: r.user_id,
    callsign: r.callsign,
    avatarColor: r.avatar_color,
    timestampSec: r.timestamp_sec,
    timecodeFormatted: formatTimecode(r.timestamp_sec),
    type: r.reaction_type,
    reactionType: r.reaction_type,
    comment: r.comment || '',
    likesCount: Number(r.real_likes_count ?? 0),
    createdAt: r.created_at,
  };
}

function momentLikeCount(momentId) {
  return `(SELECT COUNT(*) FROM moment_likes
    WHERE moment_id = ${momentId} AND user_key NOT GLOB 'u-seed-*')`;
}

export function getMomentsForSet(setId, { beforeId } = {}) {
  const hasCursor = beforeId !== undefined;
  const rows = db.prepare(`
    SELECT m.*, ${momentLikeCount('m.id')} AS real_likes_count
    FROM waveform_moments m
    WHERE set_id = ? AND ${SOCIAL_FILTER} ${hasCursor ? 'AND id < ?' : ''}
    ORDER BY id DESC LIMIT ${MOMENT_PAGE_SIZE + 1}
  `).all(...(hasCursor ? [setId, beforeId] : [setId]));
  return rows.map(formatMomentRow);
}

const momentDensityCache = new Map();
const dataVersion = db.prepare('PRAGMA data_version');
let momentDensityVersion;

function getMomentDensity(setId, durationSec) {
  if (!(durationSec > 0)) return new Float64Array(HEATMAP_SEGMENTS);
  const version = dataVersion.get().data_version;
  if (version !== momentDensityVersion) {
    momentDensityCache.clear();
    momentDensityVersion = version;
  }
  const cached = momentDensityCache.get(setId);
  if (cached?.durationSec === durationSec) return cached.density;

  const density = new Float64Array(HEATMAP_SEGMENTS);
  const groups = db.prepare(`
    SELECT CAST(MAX(0, MIN(0.9999, CAST(m.timestamp_sec AS REAL) / ?)) * ? AS INTEGER) AS bucket,
      SUM(1.0 + MIN(5.0, 0.35 * (
        SELECT COUNT(*) FROM (
          SELECT 1 FROM moment_likes
          WHERE moment_id = m.id AND user_key NOT GLOB 'u-seed-*' LIMIT 15
        )
      ))) AS weight
    FROM waveform_moments m
    WHERE m.set_id = ? AND ${SOCIAL_FILTER}
    GROUP BY bucket
  `).all(durationSec, HEATMAP_SEGMENTS, setId);
  for (const { bucket, weight } of groups) density[bucket] = weight;
  if (momentDensityCache.size >= 32) momentDensityCache.delete(momentDensityCache.keys().next().value);
  momentDensityCache.set(setId, { durationSec, density });
  return density;
}

export function getMomentHeatmap(setId, durationSec) {
  return renderHeatmap(getMomentDensity(setId, durationSec));
}

function addMomentDensity(density, durationSec, timestampSec, weight) {
  if (!(durationSec > 0) || weight === 0) return;
  const bucket = Math.floor(Math.max(0, Math.min(0.9999, timestampSec / durationSec)) * HEATMAP_SEGMENTS);
  density[bucket] += weight;
}

/**
 * Creates a new moment / reaction marker on the waveform.
 */
export function createWaveformMoment({
  setId,
  userId,
  callsign,
  avatarColor,
  timestampSec,
  reactionType,
  comment = '',
}) {
  if (String(userId).startsWith('u-seed-')) return null;

  const setRow = getInternalSetById(setId);
  const resolvedSetId = setRow ? setRow.id : String(setId);
  const maxDur = setRow ? setRow.duration_sec : 0;
  const clampedTs = Math.max(
    0,
    Math.min(maxDur - 1, Math.floor(Number(timestampSec) || 0))
  );
  const now = Date.now();
  const density = getMomentDensity(resolvedSetId, maxDur);
  const beforeWriteVersion = momentDensityVersion;

  const res = db
    .prepare(
      `INSERT INTO waveform_moments (
        set_id, user_id, callsign, avatar_color, timestamp_sec,
        reaction_type, comment, likes_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      resolvedSetId,
      userId,
      callsign,
      avatarColor,
      clampedTs,
      reactionType,
      comment,
      now
    );

  const created = db
    .prepare(`SELECT * FROM waveform_moments WHERE id = ?`)
    .get(res.lastInsertRowid);

  if (dataVersion.get().data_version !== beforeWriteVersion) {
    return { moment: formatMomentRow(created), heatmap: getMomentHeatmap(resolvedSetId, maxDur) };
  }
  addMomentDensity(density, maxDur, clampedTs, 1);
  return { moment: formatMomentRow(created), heatmap: renderHeatmap(density) };
}

export function likeWaveformMoment(momentId, userKey) {
  if (String(userKey).startsWith('u-seed-')) return null;
  let existing;
  let changes;
  let durationSec;
  let density;
  db.exec('BEGIN IMMEDIATE');
  try {
    existing = db.prepare(`
      SELECT m.*, ${momentLikeCount('m.id')} AS real_likes_count
      FROM waveform_moments m WHERE id = ? AND ${SOCIAL_FILTER}
    `).get(momentId);
    if (existing) {
      durationSec = getInternalSetById(existing.set_id)?.duration_sec ?? 0;
      density = getMomentDensity(existing.set_id, durationSec);
      ({ changes } = db.prepare(`
        INSERT INTO moment_likes (moment_id, user_key, created_at) VALUES (?, ?, ?)
        ON CONFLICT(moment_id, user_key) DO NOTHING
      `).run(existing.id, userKey, Date.now()));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (!existing) return null;

  const previousLikes = existing.real_likes_count;
  existing.real_likes_count += changes;
  const delta = Math.min(5, existing.real_likes_count * 0.35) - Math.min(5, previousLikes * 0.35);
  addMomentDensity(density, durationSec, existing.timestamp_sec, delta);

  return {
    moment: formatMomentRow(existing),
    heatmap: renderHeatmap(density),
    alreadyLiked: changes === 0,
  };
}

function formatChatMessageRow(r, reactions = {}) {
  const timecode = formatTimecode(r.set_timestamp_sec);
  return {
    id: r.id,
    channelId: r.channel_id,
    userId: r.user_id,
    callsign: r.callsign,
    avatarColor: r.avatar_color,
    text: r.text,
    message: r.text,
    setId: r.set_id,
    setCode: r.set_code,
    setTimestampSec: r.set_timestamp_sec,
    timecodeFormatted: timecode,
    badge: `[${r.set_code} · ${timecode}]`,
    reactions,
    createdAt: r.created_at,
  };
}

/**
 * Returns the latest chat messages with aggregated reactions by type.
 */
export function getRecentChatMessages(limit = DEFAULT_CHAT_LIMIT, channelId = null) {
  const rows = channelId
    ? db
        .prepare(
          `SELECT * FROM chat_messages
           WHERE (channel_id = ? OR channel_id = 'all') AND ${SOCIAL_FILTER}
           ORDER BY id DESC LIMIT ?`
        )
        .all(channelId, limit)
    : db
        .prepare(
          `SELECT * FROM chat_messages WHERE ${SOCIAL_FILTER} ORDER BY id DESC LIMIT ?`
        )
        .all(limit);

  rows.reverse();
  if (rows.length === 0) return [];

  const msgIds = rows.map((r) => r.id);
  const placeholders = msgIds.map(() => '?').join(',');
  const reactionRows = db
    .prepare(
      `SELECT message_id, reaction_type, COUNT(*) AS cnt
       FROM chat_reactions
       WHERE message_id IN (${placeholders}) AND ${SOCIAL_FILTER}
       GROUP BY message_id, reaction_type`
    )
    .all(...msgIds);

  const reactionsByMsg = new Map();
  for (const r of reactionRows) {
    if (!reactionsByMsg.has(r.message_id)) {
      reactionsByMsg.set(r.message_id, {});
    }
    reactionsByMsg.get(r.message_id)[r.reaction_type] = r.cnt;
  }

  return rows.map((r) => formatChatMessageRow(r, reactionsByMsg.get(r.id) || {}));
}

/**
 * Inserts a new live chat message automatically stamped with current set code & second.
 */
export function createChatMessage({
  channelId = 'ch-main',
  userId,
  callsign,
  avatarColor,
  text,
}) {
  if (String(userId).startsWith('u-seed-')) return null;

  const broadcast = getCurrentBroadcast(channelId);
  const now = Date.now();

  const res = db
    .prepare(
      `INSERT INTO chat_messages (
        channel_id, user_id, callsign, avatar_color, text,
        set_id, set_code, set_timestamp_sec, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      broadcast.channelId,
      userId,
      callsign,
      avatarColor,
      text,
      broadcast.setId,
      broadcast.shortCode,
      broadcast.positionSec,
      now
    );

  const created = db
    .prepare(`SELECT * FROM chat_messages WHERE id = ?`)
    .get(res.lastInsertRowid);

  return formatChatMessageRow(created, {});
}

/**
 * Adds or toggles a reaction on a chat message and returns aggregated counts.
 */
export function reactToChatMessage({ messageId, userId, reactionType }) {
  const msg = db
    .prepare(`SELECT * FROM chat_messages WHERE id = ?`)
    .get(Number(messageId));
  if (
    !msg ||
    msg.user_id.startsWith('u-seed-') ||
    String(userId).startsWith('u-seed-')
  ) {
    return null;
  }

  let action;
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db
      .prepare(
        `SELECT id FROM chat_reactions
         WHERE message_id = ? AND user_id = ? AND reaction_type = ?`
      )
      .get(msg.id, userId, reactionType);

    action = 'added';
    if (existing) {
      db.prepare(`DELETE FROM chat_reactions WHERE id = ?`).run(existing.id);
      action = 'removed';
    } else {
      db.prepare(
        `INSERT INTO chat_reactions (message_id, user_id, reaction_type, created_at)
         VALUES (?, ?, ?, ?)`
      ).run(msg.id, userId, reactionType, Date.now());
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const rows = db
    .prepare(
      `SELECT reaction_type, COUNT(*) AS cnt
       FROM chat_reactions
       WHERE message_id = ? AND ${SOCIAL_FILTER}
       GROUP BY reaction_type`
    )
    .all(msg.id);

  const reactions = {};
  for (const r of rows) {
    reactions[r.reaction_type] = r.cnt;
  }

  return {
    messageId: msg.id,
    action,
    reactionType,
    reactions,
    message: formatChatMessageRow(msg, reactions),
  };
}
