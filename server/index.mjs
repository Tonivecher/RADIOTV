import { stopWaveformWorker } from './waveform.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream';
import {
  db,
  cabinStats,
  recordCabinClick,
  getAvailableSets,
  CHANNELS,
  CHANNEL_IDS,
  scanAndSyncSets,
  refreshAvailableSets,
  getCurrentBroadcast,
  getInternalSetById,
  getWaveformForSet,
  getMomentsForSet,
  getMomentHeatmap,
  MOMENT_PAGE_SIZE,
  createWaveformMoment,
  likeWaveformMoment,
  getRecentChatMessages,
  createChatMessage,
  reactToChatMessage,
  sanitizeSetRow,
} from './db.mjs';
import { clickParams, readAffiliateLinks } from './cabins.mjs';
import { SEGMENT_SEC, spectrumSegment } from './spectrum.mjs';
import {
  fastFallbackAudioPath,
  getCachedAudioInfo,
  sanitizedAudioPath,
  startBackgroundPrebake,
  stopMediaWorkers,
} from './media.mjs';
import {
  buildStreamUrlsForSet,
  getEdgesStatusSummary,
  isEdgeDeliveryEnabled,
  startEdgeHealthMonitor,
  stopEdgeHealthMonitor,
} from './mediaEdge.mjs';
import { matchesIfNoneMatch, resolvePublicFile } from './static.mjs';
import { writeSse } from './sse.mjs';
import { serveSeoHtml } from './seo.mjs';
import {
  REACTION_META,
  AVATAR_PALETTE,
  createChallenge,
  verifyChallenge,
  hashPin,
  verifyPin,
  hasVerifiedTokenPin,
  hasPinCredentials,
  checkAccountPin,
  signToken,
  extractAuthUser as readAuthToken,
  isStrongPin,
  sanitizeCallsign,
  sanitizeText,
  sanitizeReactionType,
  sanitizeAvatarColor,
  checkRateLimit,
  checkChatSpam,
  getClientIp,
} from './security.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.RADIOTV_HOST || '127.0.0.1';
const DEFAULT_CHANNEL_ID = 'ch-main';

const POW_DIFFICULTY = 3;
const RECENT_CHAT_LIMIT = 50;
const MAX_JSON_BODY_BYTES = 32_768;
const STREAM_HIGH_WATER_MARK_BYTES = 64 * 1024;
const SSE_SYNC_INTERVAL_MS = 8000;
const CATALOG_REFRESH_INTERVAL_MS = 3000;
const SSE_LISTENER_UPDATE_MS = 250;
const SSE_MAX_CONNECTIONS = 512;
const SSE_MAX_CONNECTIONS_PER_IP = 16;
const LEGACY_PIN_CACHE_SIZE = 2048;
const SHUTDOWN_FORCE_EXIT_MS = 5000;
const MAX_MOMENT_COMMENT_LENGTH = 140;
const MAX_CHAT_TEXT_LENGTH = 280;
const GUEST_CALLSIGN_PREFIXES = ['SELECTOR', 'ETHER', 'SUB', 'VINYL', 'DUB'];

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.otf': 'font/otf',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const sseClients = new Set();
const sseCountsByIp = new Map();
const sseCountsByChannel = new Map();
const changedListenerChannels = new Set();
const legacyPinChecks = new Map();
const legacyPinResults = new Map();
let listenerUpdateTimer;
let catalogRefreshTimer;
let socialRevision = Date.now() * 1000;
let isShuttingDown = false;

function normalizeChannelId(channelId) {
  return typeof channelId === 'string' && Object.hasOwn(CHANNELS, channelId)
    ? channelId
    : DEFAULT_CHANNEL_ID;
}

function getChannelQueryParam(urlObj) {
  return (
    urlObj.searchParams.get('channel') ||
    urlObj.searchParams.get('channelId') ||
    DEFAULT_CHANNEL_ID
  );
}

async function allowsLegacySession(user) {
  const credential = JSON.stringify([user.id, user.pin_hash, user.pin_salt]);
  if (legacyPinResults.has(credential)) return legacyPinResults.get(credential);
  let check = legacyPinChecks.get(credential);
  if (!check) {
    check = verifyPin('0000', user.pin_hash, user.pin_salt).then((hasDefaultPin) => {
      if (legacyPinResults.size >= LEGACY_PIN_CACHE_SIZE) {
        legacyPinResults.delete(legacyPinResults.keys().next().value);
      }
      const allowed = !hasDefaultPin;
      legacyPinResults.set(credential, allowed);
      return allowed;
    }).finally(() => legacyPinChecks.delete(credential));
    legacyPinChecks.set(credential, check);
  }
  return check;
}

// Tokens issued before PIN proof was added still work after checking the stored credentials once.
async function extractAuthUser(req, body = null) {
  const token = readAuthToken(req, body);
  if (!token || token.uid.startsWith('u-seed-')) return null;

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(token.uid);
  if (!user) return null;
  if (!user.is_guest) {
    if (!hasPinCredentials(user)) return null;
    const validPin = Object.hasOwn(token, 'pinProof')
      ? hasVerifiedTokenPin(token, user)
      : await allowsLegacySession(user);
    if (!validPin) return null;
  }

  return {
    ...token,
    callsign: user.callsign,
    avatarColor: user.avatar_color,
    isGuest: Boolean(user.is_guest),
  };
}

function getListenersCount(channelId = DEFAULT_CHANNEL_ID) {
  return sseCountsByChannel.get(channelId) ?? 0;
}

function getTotalListenersCount() {
  return sseClients.size;
}

/**
 * Broadcasts an event to all connected SSE clients.
 * Sends one named event; clients resync a snapshot after reconnecting.
 */
function broadcastSse(type, payload) {
  if (payload.moment) payload.moment.revision = ++socialRevision;
  if (payload.message) payload.message.revision = ++socialRevision;

  const eventId = crypto.randomBytes(6).toString('hex');
  const dataStr = JSON.stringify({
    eventId,
    type,
    event: type,
    serverTime: Date.now(),
    ...payload,
  });
  const namedFrame = `id: ${eventId}\nevent: ${type}\ndata: ${dataStr}\n\n`;

  for (const client of sseClients) {
    writeSse(client, namedFrame);
  }
}

function adjustConnectionCount(counts, key, delta) {
  const count = (counts.get(key) ?? 0) + delta;
  if (count > 0) counts.set(key, count);
  else counts.delete(key);
}

function scheduleListenersUpdate(channelId) {
  if (isShuttingDown) return;
  changedListenerChannels.add(channelId);
  if (listenerUpdateTimer) return;

  listenerUpdateTimer = setTimeout(() => {
    listenerUpdateTimer = undefined;
    const changed = [...changedListenerChannels];
    changedListenerChannels.clear();
    for (const id of changed) {
      broadcastSse('listeners:update', {
        channelId: id,
        listenersCount: getListenersCount(id),
        totalListenersCount: getTotalListenersCount(),
      });
    }
  }, SSE_LISTENER_UPDATE_MS);
  listenerUpdateTimer.unref();
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Auth-Token, X-Session-Token, Range'
  );
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Range, Accept-Ranges, Content-Length, Content-Type'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(res, statusCode, data) {
  if (res.destroyed || res.writableEnded) return;
  setCorsHeaders(res);
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  res.end(body);
}

function createBodyError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;

    function cleanup() {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('close', onClose);
      req.off('error', fail);
    }

    function fail(err) {
      cleanup();
      reject(err);
    }

    function onClose() {
      fail(createBodyError(400, 'Запрос прерван'));
    }

    function onData(chunk) {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        fail(createBodyError(413, 'Слишком большой размер запроса'));
        req.pause();
        return;
      }
      chunks.push(chunk);
    }

    function onEnd() {
      cleanup();
      const body = Buffer.concat(chunks, bytes).toString('utf8');
      if (!body.trim()) return resolve({});
      try {
        const parsed = JSON.parse(body);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new TypeError('Expected JSON object');
        }
        resolve(parsed);
      } catch {
        reject(createBodyError(400, 'Некорректный формат JSON'));
      }
    }

    if (Number(req.headers['content-length']) > maxBytes) {
      return fail(createBodyError(413, 'Слишком большой размер запроса'));
    }
    req.on('end', onEnd);
    req.on('close', onClose);
    req.on('error', fail);
    req.on('data', onData);
  });
}

function parseByteRange(rangeHeader, totalSize) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2]) || totalSize < 1) return null;

  const start = match[1] ? Number(match[1]) : Math.max(0, totalSize - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
  return start <= end ? { start, end } : null;
}

function pipeFileStream(req, res, file, streamOptions = {}) {
  if (req.method === 'HEAD' || res.destroyed) {
    if (typeof file !== 'string') void file.close().catch(() => {});
    return res.destroyed ? undefined : res.end();
  }
  const options = { ...streamOptions, highWaterMark: STREAM_HIGH_WATER_MARK_BYTES };
  const stream = typeof file === 'string' ? fs.createReadStream(file, options) : file.createReadStream(options);
  pipeline(stream, res, (err) => {
    if (err && !['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET'].includes(err.code)) {
      console.error('[RADIOTV] File stream failed:', err.code || err.name);
    }
  });
}

/**
 * Streams an audio file with full HTTP 206 Partial Content Range support
 * and strict filename anonymization (`radiotv-live.<ext>`).
 */
async function streamAudioFile(req, res, setRow, { origin = false, pinned = true } = {}) {
  if (!setRow || !setRow.filepath) {
    return sendJson(res, 404, {
      ok: false,
      error: 'Аудиопоток временно недоступен',
    });
  }

  try {
    await fs.promises.access(setRow.filepath, fs.constants.R_OK);
  } catch {
    return sendJson(res, 404, { ok: false, error: 'Аудиопоток временно недоступен' });
  }
  const cachedInfo = getCachedAudioInfo(setRow.filepath);
  const edgeEnabled = isEdgeDeliveryEnabled() && process.env.RADIOTV_MEDIA_REDIRECT !== '0';

  // In production with Nginx media edges enabled, immediately redirect to signed Nginx URL
  // whenever the v2 baked file is ready (never pipe audio bytes through Node.js).
  if (!origin && edgeEnabled && cachedInfo?.ready) {
    const signedUrls = buildStreamUrlsForSet(setRow, '');
    const primary = signedUrls.find((item) => item.id !== 'origin' && item.url);
    if (primary) {
      setCorsHeaders(res);
      res.writeHead(302, {
        Location: primary.url,
        'Cache-Control': 'no-store',
        'X-Radio-Transmission': setRow.short_code,
        'X-Robots-Tag': 'noindex, nofollow',
      });
      return res.end();
    }
  }

  let stat;
  let audioPath;
  let handle;
  let servedExt = '.m4a';
  let servedMime = 'audio/mp4';
  let isImmutable = true;
  try {
    if (edgeEnabled) {
      // Set not baked yet during initial warm-up: serve fast (~1s) stripped copy so playback starts immediately.
      const fallback = await fastFallbackAudioPath(setRow.filepath);
      audioPath = fallback.path;
      servedExt = fallback.ext;
      servedMime = fallback.isV2 ? 'audio/mp4' : setRow.mime_type || 'audio/mp4';
      isImmutable = fallback.isV2;
    } else {
      audioPath = await sanitizedAudioPath(setRow.filepath);
    }
    try {
      handle = await fs.promises.open(audioPath, 'r');
    } catch (error) {
      // A prebake can retire the fast remux before the request opens it.
      if (isImmutable || error.code !== 'ENOENT') throw error;
      audioPath = await sanitizedAudioPath(setRow.filepath);
      handle = await fs.promises.open(audioPath, 'r');
      servedExt = '.m4a';
      servedMime = 'audio/mp4';
      isImmutable = true;
    }
    stat = await handle.stat();
  } catch {
    await handle?.close().catch(() => {});
    return sendJson(res, 404, {
      ok: false,
      error: 'Подготовка аудиопотока не удалась',
    });
  }

  const totalSize = stat.size;
  const safeFilename = `radiotv-live${servedExt}`;
  const etag = `"${path.basename(audioPath)}"`;

  setCorsHeaders(res);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', servedMime);
  res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
  res.setHeader(
    'Cache-Control',
    isImmutable && pinned ? 'public, max-age=86400, immutable' : 'no-cache, no-transform'
  );
  res.setHeader('X-Radio-Transmission', setRow.short_code); // ASCII station id; localized copy belongs in JSON.
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('ETag', etag);

  const rangeHeader =
    req.headers['if-range'] && req.headers['if-range'] !== etag
      ? undefined
      : req.headers['range'];

  if (rangeHeader && typeof rangeHeader === 'string') {
    const parsedRange = parseByteRange(rangeHeader, totalSize);
    if (!parsedRange) {
      await handle.close().catch(() => {});
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      return res.end();
    }

    const { start, end } = parsedRange;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Content-Length': end - start + 1,
    });
    return pipeFileStream(req, res, handle, { start, end });
  }

  res.writeHead(200, { 'Content-Length': totalSize });
  return pipeFileStream(req, res, handle);
}

function buildChannelSummary(id, broadcast) {
  const meta = CHANNELS[id];
  return {
    id,
    name: meta.name,
    title: meta.title,
    subtitle: meta.subtitle,
    frequency: meta.frequency,
    mhz: meta.mhz,
    accent: meta.accent,
    listenersCount: getListenersCount(id),
    setId: broadcast.setId,
    code: broadcast.code,
    shortCode: broadcast.shortCode,
    sonicTag: broadcast.sonicTag,
    durationSec: broadcast.durationSec,
    durationFormatted: broadcast.durationFormatted,
    positionSec: broadcast.positionSec,
    positionFormatted: broadcast.positionFormatted,
    progress: broadcast.progress,
    startsInSec: broadcast.startsInSec,
    nextSetId: broadcast.nextSetId,
    nextCode: broadcast.nextCode,
    nextShortCode: broadcast.nextShortCode,
    nextSonicTag: broadcast.nextSonicTag,
    streamUrl: broadcast.streamUrl,
  };
}

/**
 * Builds the complete state payload for `GET /api/radio/state`.
 */
function buildRadioStatePayload(channelId = DEFAULT_CHANNEL_ID) {
  const now = Date.now();
  const normalizedChannel = normalizeChannelId(channelId);
  const availableSets = getAvailableSets();
  const broadcastsByChannel = new Map(
    CHANNEL_IDS.map((id) => [id, getCurrentBroadcast(id, now, availableSets)])
  );

  const broadcastRaw = broadcastsByChannel.get(normalizedChannel);
  const activeSetRow = broadcastRaw.setId ? getInternalSetById(broadcastRaw.setId) : null;
  const originUrl = activeSetRow
    ? `${broadcastRaw.streamUrl}?set=${encodeURIComponent(String(activeSetRow.id))}`
    : broadcastRaw.streamUrl;
  const streamUrls = buildStreamUrlsForSet(activeSetRow, originUrl, now);
  if (streamUrls[0]?.id !== 'origin') {
    streamUrls.push({ id: 'origin', region: 'LOCAL', url: `${originUrl}&origin=1` });
  }
  const broadcast = {
    ...broadcastRaw,
    streamUrl: streamUrls[0]?.url || broadcastRaw.streamUrl,
    streamUrls,
  };
  const peaks = getWaveformForSet(broadcast.setId);
  const { moments, nextBeforeId } = getMomentsPage(broadcast.setId);
  const heatmap = getMomentHeatmap(broadcast.setId, broadcast.durationSec);
  const messages = getRecentChatMessages(RECENT_CHAT_LIMIT);
  const listenersCount = getListenersCount(normalizedChannel);
  const totalListenersCount = getTotalListenersCount();
  const channels = CHANNEL_IDS.map((id) =>
    buildChannelSummary(id, broadcastsByChannel.get(id))
  );

  return {
    ok: true,
    demoMode: false,
    socialRevision,
    audienceMetric: 'connections',
    serverTime: now,
    channelId: normalizedChannel,
    channel: channels.find((c) => c.id === normalizedChannel),
    broadcast,
    // Top-level aliases for direct destructuring
    setId: broadcast.setId,
    code: broadcast.code,
    shortCode: broadcast.shortCode,
    frequency: broadcast.frequency,
    mhz: broadcast.mhz,
    sonicTag: broadcast.sonicTag,
    durationSec: broadcast.durationSec,
    durationFormatted: broadcast.durationFormatted,
    positionSec: broadcast.positionSec,
    positionFormatted: broadcast.positionFormatted,
    progress: broadcast.progress,
    startsInSec: broadcast.startsInSec,
    startedAtMs: broadcast.startedAtMs,
    endsAtMs: broadcast.endsAtMs,
    nextSetId: broadcast.nextSetId,
    nextCode: broadcast.nextCode,
    nextShortCode: broadcast.nextShortCode,
    nextSonicTag: broadcast.nextSonicTag,
    streamUrl: broadcast.streamUrl,
    streamUrls: broadcast.streamUrls,
    preloadNextUrl: broadcast.preloadNextUrl,
    schedule: broadcast.schedule,
    peaks,
    heatmap,
    moments,
    momentsNextBeforeId: nextBeforeId,
    messages,
    listenersCount,
    totalListenersCount,
    channels,
    reactionTypes: Object.values(REACTION_META),
  };
}

function buildAuthSuccessPayload(user, isNew, credentials = null) {
  const token = signToken(user, credentials);
  const session = {
    id: user.id,
    callsign: user.callsign,
    avatarColor: user.avatarColor,
    token,
    powVerified: true,
  };

  return {
    ok: true,
    isNew,
    isGuest: user.isGuest,
    token,
    user,
    session,
  };
}

const insertUser = db.prepare(
  `INSERT INTO users (
    id, callsign, pin_hash, pin_salt, avatar_color, is_guest, created_at, last_seen_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(callsign) DO NOTHING`
);
const findUserByCallsign = db.prepare('SELECT * FROM users WHERE callsign = ? COLLATE NOCASE');

function unavailableCallsign(res) {
  return sendJson(res, 401, {
    ok: false,
    error: 'Это имя недоступно. Выберите другое или войдите гостем.',
  });
}

function sendRateLimit(res, limit) {
  if (limit.retryAfterMs) {
    res.setHeader('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
  }
  return sendJson(res, 429, { ok: false, ...limit });
}

function checkSocialRateLimit(type, authUser, ip) {
  const userLimit = checkRateLimit(type, authUser.uid);
  if (!userLimit.allowed || !authUser.isGuest) return userLimit;
  return checkRateLimit(ip ? `${type}GuestIp` : `${type}GuestShared`, ip ?? 'shared');
}

function loginAsGuest(res, rawAvatarColor) {
  const avatarColor = sanitizeAvatarColor(rawAvatarColor);
  const id = `u-${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();

  for (let attempt = 0; attempt < 12; attempt++) {
    const prefix = GUEST_CALLSIGN_PREFIXES[attempt % GUEST_CALLSIGN_PREFIXES.length];
    const suffix = attempt < GUEST_CALLSIGN_PREFIXES.length
      ? crypto.randomInt(100, 1000)
      : crypto.randomBytes(5).toString('hex');
    const callsign = `${prefix}-${suffix}`;
    if (insertUser.run(id, callsign, '', '', avatarColor, 1, now, now).changes === 1) {
      const user = { id, callsign, avatarColor, isGuest: true };
      return sendJson(res, 200, buildAuthSuccessPayload(user, true));
    }
  }

  return sendServiceUnavailable(res);
}

async function registerNewUser(res, callsign, rawPin, rawAvatarColor) {
  const avatarColor = sanitizeAvatarColor(rawAvatarColor);
  const { hash, salt } = await hashPin(rawPin);
  if (res.destroyed) return;
  const id = `u-${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  if (insertUser.run(id, callsign, hash, salt, avatarColor, 0, now, now).changes === 0) {
    const existing = findUserByCallsign.get(callsign);
    if (!existing) return sendServiceUnavailable(res);
    return authenticateExistingUser(res, existing, rawPin, rawAvatarColor);
  }

  const user = { id, callsign, avatarColor, isGuest: false };
  return sendJson(res, 200, buildAuthSuccessPayload(user, true, { id, pin_hash: hash, pin_salt: salt }));
}

async function authenticateExistingUser(res, existing, rawPin, rawAvatarColor) {
  if (existing.is_guest || existing.id.startsWith('u-seed-')) return unavailableCallsign(res);
  const { verified, retryAfterMs } = await checkAccountPin(existing, rawPin);
  if (retryAfterMs) {
    return sendRateLimit(res, { retryAfterMs, error: 'Превышен лимит запросов. Подождите пару секунд.' });
  }
  if (!verified) {
    return sendJson(res, 401, {
      ok: false,
      error: 'Имя занято или PIN-код не подходит.',
    });
  }
  if (res.destroyed) return;

  const nextColor =
    typeof rawAvatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawAvatarColor)
      ? rawAvatarColor
      : existing.avatar_color;

  const updated = db.prepare(
    'UPDATE users SET last_seen_at = ?, avatar_color = ? WHERE id = ? AND pin_hash = ? AND pin_salt = ?'
  ).run(Date.now(), nextColor, existing.id, existing.pin_hash, existing.pin_salt);
  if (updated.changes === 0) return sendServiceUnavailable(res);

  const user = {
    id: existing.id,
    callsign: existing.callsign,
    avatarColor: nextColor,
    isGuest: false,
  };
  return sendJson(res, 200, buildAuthSuccessPayload(user, false, existing));
}

function handleLoginRequest(res, body, forceGuest, ip) {
  const honeypot =
    body.websiteHoneypot ?? body.website ?? body.honeypot ?? body.companyUrl ?? '';
  if (typeof honeypot === 'string' && honeypot.trim().length > 0) {
    return sendJson(res, 403, {
      ok: false,
      error: 'Не удалось пройти проверку входа. Попробуйте ещё раз.',
    });
  }

  const powCheck = verifyChallenge(body.challengeId, body.nonce);
  if (!powCheck.ok) {
    return sendJson(res, 403, {
      ok: false,
      error: 'Не удалось проверить вход. Попробуйте ещё раз.',
    });
  }

  const isGuestMode = forceGuest || body.guest === true || body.isGuest === true || body.mode === 'guest';
  if (isGuestMode) {
    const guestLimit = checkRateLimit(ip ? 'guest' : 'guestShared', ip ?? 'shared');
    if (!guestLimit.allowed) return sendRateLimit(res, guestLimit);
    const globalLimit = checkRateLimit('guestGlobal', 'global');
    if (!globalLimit.allowed) return sendRateLimit(res, globalLimit);
    return loginAsGuest(res, body.avatarColor);
  }

  const callsignCheck = sanitizeCallsign(body.callsign);
  if (!callsignCheck.ok) {
    return sendJson(res, 400, { ok: false, error: callsignCheck.error });
  }

  const callsign = callsignCheck.value;
  const rawPin = typeof body.pin === 'string' || typeof body.pin === 'number'
    ? String(body.pin).trim()
    : '';
  if (!isStrongPin(rawPin)) {
    return sendJson(res, 400, {
      ok: false,
      error: 'PIN: 6–16 цифр без повторяющихся или последовательных комбинаций',
    });
  }

  const existing = findUserByCallsign.get(callsign);
  if (!existing) return registerNewUser(res, callsign, rawPin, body.avatarColor);
  return authenticateExistingUser(res, existing, rawPin, body.avatarColor);
}

function handleHealth(_req, res) {
  const setsCount = db.prepare(`SELECT COUNT(*) AS cnt FROM sets`).get().cnt;
  return sendJson(res, 200, {
    ok: true,
    service: 'RADIOTV Live Broadcast Server',
    setsCount,
    channels: CHANNEL_IDS,
    mediaEdges: getEdgesStatusSummary(),
    serverTime: Date.now(),
  });
}

function handleAuthChallenge(res, ip) {
  const limit = checkRateLimit(ip ? 'challenge' : 'challengeShared', ip ?? 'shared');
  if (!limit.allowed) return sendRateLimit(res, limit);
  const challenge = createChallenge(POW_DIFFICULTY);
  if (!challenge) return sendServiceUnavailable(res);
  return sendJson(res, 200, {
    ok: true,
    ...challenge,
    avatarPalette: AVATAR_PALETTE,
  });
}

async function handleAuthLogin(req, res, forceGuest, ip) {
  const limit = checkRateLimit(ip ? 'login' : 'loginShared', ip ?? 'shared');
  if (!limit.allowed) return sendRateLimit(res, limit);
  const globalLimit = checkRateLimit('loginGlobal', 'global');
  if (!globalLimit.allowed) return sendRateLimit(res, globalLimit);
  const body = await readJsonBody(req);
  return handleLoginRequest(res, body, forceGuest, ip);
}

async function handleAuthMe(req, res, ip) {
  const limit = checkRateLimit(ip ? 'api' : 'apiShared', ip ?? 'shared');
  if (!limit.allowed) return sendRateLimit(res, limit);
  const authUser = await extractAuthUser(req);
  if (!authUser) {
    return sendJson(res, 401, { ok: false, error: 'Сессия недействительна' });
  }
  return sendJson(res, 200, {
    ok: true,
    user: {
      id: authUser.uid,
      callsign: authUser.callsign,
      avatarColor: authUser.avatarColor,
      isGuest: authUser.isGuest,
    },
  });
}

function handleRadioState(_req, res, urlObj) {
  const channelId = getChannelQueryParam(urlObj);
  return sendJson(res, 200, buildRadioStatePayload(channelId));
}

function getMomentsPage(setId, beforeId) {
  const rows = getMomentsForSet(setId, { beforeId });
  const hasOlderMoments = rows.length > MOMENT_PAGE_SIZE;
  const page = rows.slice(0, MOMENT_PAGE_SIZE);
  return {
    nextBeforeId: hasOlderMoments ? page.at(-1).id : null,
    moments: page.sort((a, b) => a.timestampSec - b.timestampSec || a.id - b.id),
  };
}

function handleRadioMoments(res, urlObj) {
  const set = getInternalSetById(urlObj.searchParams.get('setId'));
  if (!set) return sendJson(res, 404, { ok: false, error: 'Сет не найден' });

  const rawBefore = urlObj.searchParams.get('beforeId');
  const beforeId = rawBefore === null ? undefined : Number(rawBefore);
  if (beforeId !== undefined && (!Number.isSafeInteger(beforeId) || beforeId < 1)) {
    return sendJson(res, 400, { ok: false, error: 'Некорректный курсор' });
  }
  return sendJson(res, 200, { ok: true, setId: set.id, ...getMomentsPage(set.id, beforeId) });
}

function handleRadioChannels(_req, res) {
  const now = Date.now();
  const availableSets = getAvailableSets();
  return sendJson(res, 200, {
    ok: true,
    serverTime: now,
    channels: CHANNEL_IDS.map((id) => buildChannelSummary(id, getCurrentBroadcast(id, now, availableSets))),
    totalListenersCount: getTotalListenersCount(),
  });
}

function handleRadioEvents(req, res, urlObj, ip) {
  if (isShuttingDown) {
    return sendJson(res, 503, { ok: false, error: 'Сервер завершает работу' });
  }
  if (ip && (sseCountsByIp.get(ip) ?? 0) >= SSE_MAX_CONNECTIONS_PER_IP) {
    return sendRateLimit(res, { retryAfterMs: 3000, error: 'Слишком много подключений' });
  }
  if (sseClients.size >= SSE_MAX_CONNECTIONS) return sendServiceUnavailable(res);

  const channelId = normalizeChannelId(getChannelQueryParam(urlObj));
  const client = {
    res,
    cleanup() {
      if (!sseClients.delete(client)) return;
      if (ip) adjustConnectionCount(sseCountsByIp, ip, -1);
      adjustConnectionCount(sseCountsByChannel, channelId, -1);
      scheduleListenersUpdate(channelId);
    },
  };
  res.once('close', client.cleanup);
  res.once('error', client.cleanup);
  if (req.destroyed || res.destroyed) return;
  sseClients.add(client);
  if (ip) adjustConnectionCount(sseCountsByIp, ip, 1);
  adjustConnectionCount(sseCountsByChannel, channelId, 1);

  setCorsHeaders(res);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Robots-Tag': 'noindex, nofollow',
  });

  const initPayload = JSON.stringify({
    type: 'connected',
    event: 'connected',
    serverTime: Date.now(),
    channelId,
    listenersCount: getListenersCount(channelId),
    totalListenersCount: getTotalListenersCount(),
  });
  writeSse(client, `event: connected\ndata: ${initPayload}\n\n`);
  scheduleListenersUpdate(channelId);
}

async function handleRadioStreamByChannel(req, res, urlObj, channelMatch) {
  const rawChannel = channelMatch
    ? decodeURIComponent(channelMatch[1])
    : urlObj.searchParams.get('channel') || DEFAULT_CHANNEL_ID;

  const requestedSet = urlObj.searchParams.get('set');
  const origin = urlObj.searchParams.get('origin') === '1';
  if (requestedSet && Object.hasOwn(CHANNELS, rawChannel)) {
    return streamAudioFile(req, res, getInternalSetById(requestedSet), { origin });
  }

  let setRow = null;
  if (Object.hasOwn(CHANNELS, rawChannel)) {
    const broadcast = getCurrentBroadcast(rawChannel);
    setRow = getInternalSetById(broadcast.setId);
  } else {
    setRow = getInternalSetById(rawChannel);
    if (!setRow) {
      const broadcast = getCurrentBroadcast(DEFAULT_CHANNEL_ID);
      setRow = getInternalSetById(broadcast.setId);
    }
  }

  return streamAudioFile(req, res, setRow, { origin, pinned: false });
}

async function handleRadioStreamBySet(req, res, setMatch) {
  const rawSetId = decodeURIComponent(setMatch[1]);
  const setRow = getInternalSetById(rawSetId);
  return streamAudioFile(req, res, setRow);
}

async function handleSpectrum(res, [, channel, setId, part]) {
  const live = getCurrentBroadcast(channel);
  const segment = Number(part);
  const start = segment * SEGMENT_SEC;
  // Limit decoding to the current broadcast, with a small handoff/prefetch window.
  if (live.setId !== setId || start >= live.durationSec ||
      start > live.positionSec + 12 || start + SEGMENT_SEC < live.positionSec - 12) {
    return sendJson(res, 404, { ok: false });
  }
  const set = getInternalSetById(setId);
  const info = getCachedAudioInfo(set?.filepath);
  if (!info) return sendJson(res, 404, { ok: false });
  try {
    const data = await spectrumSegment(info.key, info.ready ? info.targetPath : set.filepath, segment);
    if (!data?.length) return sendJson(res, 503, { ok: false });
    setCorsHeaders(res);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'private, max-age=60',
      'X-Robots-Tag': 'noindex, nofollow',
    });
    res.end(data);
  } catch {
    return sendJson(res, 503, { ok: false });
  }
}

async function handleCreateMoment(req, res, ip) {
  const body = await readJsonBody(req);
  const authUser = await extractAuthUser(req, body);
  if (!authUser) {
    return sendJson(res, 401, {
      ok: false,
      error: 'Войдите, чтобы оставить отметку на волне.',
    });
  }

  const rl = checkSocialRateLimit('moment', authUser, ip);
  if (!rl.allowed) return sendRateLimit(res, rl);

  const reactionType = sanitizeReactionType(body.type || body.reactionType) || 'fire';
  const comment = sanitizeText(
    body.comment ?? body.text ?? '',
    MAX_MOMENT_COMMENT_LENGTH
  );
  const channelId = normalizeChannelId(body.channelId || body.channel);

  const needsBroadcast =
    !body.setId || body.timestampSec === undefined || body.timestampSec === null;
  const broadcast = needsBroadcast ? getCurrentBroadcast(channelId) : null;
  const setId = body.setId || broadcast?.setId;
  if (typeof setId !== 'string' && !Number.isSafeInteger(setId)) {
    return sendJson(res, 400, { ok: false, error: 'Некорректный сет' });
  }

  if (!getInternalSetById(setId)) {
    return sendJson(res, 404, { ok: false, error: 'Сет не найден' });
  }

  const rawTimestamp = body.timestampSec ?? broadcast?.positionSec;
  const timestampSec = typeof rawTimestamp === 'number' ||
    (typeof rawTimestamp === 'string' && rawTimestamp.trim()) ? Number(rawTimestamp) : NaN;
  if (!Number.isFinite(timestampSec)) {
    return sendJson(res, 400, { ok: false, error: 'Некорректный таймкод' });
  }

  const result = createWaveformMoment({
    setId,
    userId: authUser.uid,
    callsign: authUser.callsign,
    avatarColor: authUser.avatarColor,
    timestampSec,
    reactionType,
    comment,
  });

  if (!result) {
    return sendJson(res, 403, { ok: false, error: 'Сессия недействительна' });
  }

  broadcastSse('moment:created', {
    setId: result.moment.setId,
    channelId,
    moment: result.moment,
    heatmap: result.heatmap,
  });

  return sendJson(res, 201, {
    ok: true,
    moment: result.moment,
    heatmap: result.heatmap,
  });
}

async function handleLikeMoment(req, res, momentMatch, ip) {
  const momentId = Number(momentMatch[1]);
  if (!Number.isSafeInteger(momentId)) {
    return sendJson(res, 404, { ok: false, error: 'Момент не найден' });
  }
  const body = await readJsonBody(req);
  const authUser = await extractAuthUser(req, body);
  if (!authUser) {
    return sendJson(res, 401, { ok: false, error: 'Сессия недействительна' });
  }

  const userKey = authUser.uid;
  const rl = checkSocialRateLimit('reaction', authUser, ip);
  if (!rl.allowed) return sendRateLimit(res, rl);

  const result = likeWaveformMoment(momentId, userKey);
  if (!result) {
    return sendJson(res, 404, { ok: false, error: 'Момент не найден' });
  }

  broadcastSse('moment:liked', {
    setId: result.moment.setId,
    moment: result.moment,
    heatmap: result.heatmap,
  });

  return sendJson(res, 200, {
    ok: true,
    moment: result.moment,
    heatmap: result.heatmap,
    alreadyLiked: result.alreadyLiked,
  });
}

async function handleCreateChatMessage(req, res, ip) {
  const body = await readJsonBody(req);
  const authUser = await extractAuthUser(req, body);
  if (!authUser) {
    return sendJson(res, 401, {
      ok: false,
      error: 'Войдите, чтобы написать в чат.',
    });
  }

  const rl = checkSocialRateLimit('chat', authUser, ip);
  if (!rl.allowed) return sendRateLimit(res, rl);

  const text = sanitizeText(
    body.text ?? body.message ?? body.content ?? '',
    MAX_CHAT_TEXT_LENGTH
  );
  if (!text) {
    return sendJson(res, 400, {
      ok: false,
      error: 'Сообщение не может быть пустым',
    });
  }

  const spamCheck = checkChatSpam(authUser.uid, text, authUser.isGuest ? ip : null);
  if (!spamCheck.allowed) {
    return sendJson(res, 429, { ok: false, error: spamCheck.error });
  }

  const channelId = normalizeChannelId(body.channelId || body.channel);
  const message = createChatMessage({
    channelId,
    userId: authUser.uid,
    callsign: authUser.callsign,
    avatarColor: authUser.avatarColor,
    text,
  });

  if (!message) {
    return sendJson(res, 403, { ok: false, error: 'Сессия недействительна' });
  }

  spamCheck.record();
  broadcastSse('chat:message', { channelId, message });

  return sendJson(res, 201, { ok: true, message });
}

async function handleReactToChatMessage(req, res, chatMatch, ip) {
  const messageId = Number(chatMatch[1]);
  if (!Number.isSafeInteger(messageId)) {
    return sendJson(res, 404, { ok: false, error: 'Сообщение не найдено' });
  }
  const body = await readJsonBody(req);
  const authUser = await extractAuthUser(req, body);
  if (!authUser) {
    return sendJson(res, 401, { ok: false, error: 'Сессия недействительна' });
  }

  const userId = authUser.uid;
  const rl = checkSocialRateLimit('reaction', authUser, ip);
  if (!rl.allowed) return sendRateLimit(res, rl);

  const reactionType = sanitizeReactionType(body.type || body.reactionType);
  if (!reactionType) {
    return sendJson(res, 400, {
      ok: false,
      error: 'Выберите реакцию из списка.',
    });
  }

  const result = reactToChatMessage({ messageId, userId, reactionType });
  if (!result) {
    return sendJson(res, 404, { ok: false, error: 'Сообщение не найдено' });
  }

  broadcastSse('chat:reaction', {
    messageId: result.messageId,
    action: result.action,
    reactionType: result.reactionType,
    reactions: result.reactions,
    message: result.message,
  });

  return sendJson(res, 200, { ok: true, ...result });
}

function handleRadioArchive(_req, res) {
  const rows = getAvailableSets();
  return sendJson(res, 200, {
    ok: true,
    total: rows.length,
    sets: rows.map(sanitizeSetRow),
  });
}

async function handleStaticFile(req, res, pathname) {
  const resolved = await resolvePublicFile(PROJECT_ROOT, pathname);
  if (!resolved) {
    return false;
  }

  let stat;
  try {
    stat = await fs.promises.stat(resolved, { bigint: true });
  } catch {
    return false;
  }

  const total = Number(stat.size);
  const ext = path.extname(resolved).toLowerCase();
  const contentType = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutableAsset =
    /^\/assets\/[^/]+-[\w-]{8}\.[a-z0-9]+$/i.test(pathname) ||
    pathname.startsWith('/media/metro-frames/');
  const cacheControl =
    ext === '.html'
      ? 'public, no-cache'
      : isImmutableAsset
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';

  const etag = `W/"${stat.ino.toString(16)}-${stat.size.toString(16)}-${stat.mtimeNs.toString(16)}-${stat.ctimeNs.toString(16)}"`;
  const cacheHeaders = { ETag: etag, 'Cache-Control': cacheControl };
  if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
    res.writeHead(304, cacheHeaders);
    res.end();
    return true;
  }

  // A weak validator cannot authorize a resumable partial response.
  const rangeHeader = req.headers['if-range'] ? undefined : req.headers.range;
  const headers = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    ...cacheHeaders,
  };
  if (typeof rangeHeader === 'string') {
    const range = parseByteRange(rangeHeader, total);
    if (!range) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return true;
    }
    const { start, end } = range;
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': end - start + 1,
    });
    pipeFileStream(req, res, resolved, range);
    return true;
  }

  res.writeHead(200, { ...headers, 'Content-Length': total });
  pipeFileStream(req, res, resolved);
  return true;
}

function handleCabinLink(req, res, url) {
  const slug = url.pathname.slice('/go/'.length);
  const target = readAffiliateLinks().links.get(slug);
  if (!target) return sendJson(res, 404, { ok: false });
  const click = clickParams(url.searchParams);
  if (!click) return sendJson(res, 400, { ok: false });
  if (!process.env.RADIOTV_PREVIEW_API && !req.headers['x-radiotv-preview']) {
    try {
      recordCabinClick(slug, click);
    } catch (error) {
      // Analytics should not break a valid outbound link during a write lock.
      if (!isSqliteBusy(error)) throw error;
    }
  }
  res.writeHead(302, {
    Location: target,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  return res.end();
}

async function dispatchRequest(req, res) {
  setSecurityHeaders(res);
  if (req.method === 'OPTIONS') {
    if (req.url?.startsWith('/api/')) setCorsHeaders(res);
    res.writeHead(204);
    return res.end();
  }

  const rawUrl = req.url || '/';
  const safeUrl = rawUrl.startsWith('//')
    ? `/${rawUrl.replace(/^\/+/, '')}`
    : rawUrl;
  let urlObj;
  let decodedPath;
  try {
    urlObj = new URL(safeUrl, 'http://localhost');
    decodedPath = decodeURIComponent(urlObj.pathname);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'Некорректный адрес запроса' });
  }
  const { pathname } = urlObj;
  const method = req.method;
  const ip = getClientIp(req);
  if (method === 'GET' && (pathname.startsWith('/go/') || pathname.startsWith('/api/cabins/'))) {
    const limit = checkRateLimit(ip ? 'api' : 'apiShared', 'cabins:' + (ip ?? 'shared'));
    if (!limit.allowed) return sendRateLimit(res, limit);
    if (pathname.startsWith('/go/')) return handleCabinLink(req, res, urlObj);
    if (pathname === '/api/cabins/promos') return sendJson(res, 200, readAffiliateLinks().promos);
    if (pathname === '/api/cabins/stats') return sendJson(res, 200, { clicks: cabinStats() });
  }

  if (method === 'GET') {
    if (pathname === '/api/health') return handleHealth(req, res);
    if (pathname === '/api/auth/challenge') return handleAuthChallenge(res, ip);
    if (pathname === '/api/auth/me') return handleAuthMe(req, res, ip);
    if (pathname === '/api/radio/state') return handleRadioState(req, res, urlObj);
    if (pathname === '/api/radio/channels') return handleRadioChannels(req, res);
    if (pathname === '/api/radio/events') return handleRadioEvents(req, res, urlObj, ip);
    if (pathname === '/api/radio/moments') return handleRadioMoments(res, urlObj);
    if (pathname === '/api/radio/archive') return handleRadioArchive(req, res);
    const spectrum = /^\/api\/radio\/spectrum\/(ch-[a-z]+)\/(s-\d+)\/(\d{1,5})$/.exec(pathname);
    if (spectrum && Object.hasOwn(CHANNELS, spectrum[1])) return handleSpectrum(res, spectrum);
  }

  if (method === 'POST') {
    if (pathname === '/api/auth/login') return handleAuthLogin(req, res, false, ip);
    if (pathname === '/api/auth/guest') return handleAuthLogin(req, res, true, ip);
    if (pathname === '/api/radio/moments') return handleCreateMoment(req, res, ip);
    if (pathname === '/api/radio/chat') return handleCreateChatMessage(req, res, ip);

    const momentReactMatch = /^\/api\/radio\/moments\/(\d+)\/react$/.exec(pathname);
    if (momentReactMatch) {
      return handleLikeMoment(req, res, momentReactMatch, ip);
    }

    const chatReactMatch = /^\/api\/radio\/chat\/(\d+)\/react$/.exec(pathname);
    if (chatReactMatch) {
      return handleReactToChatMessage(req, res, chatReactMatch, ip);
    }
  }

  if (method === 'GET' || method === 'HEAD') {
    const streamChMatch = /^\/api\/radio\/stream\/([^/]+)$/.exec(pathname);
    if (streamChMatch || pathname === '/api/radio/stream') {
      return handleRadioStreamByChannel(req, res, urlObj, streamChMatch);
    }

    const streamSetMatch = /^\/api\/radio\/stream-set\/([^/]+)$/.exec(pathname);
    if (streamSetMatch) {
      return handleRadioStreamBySet(req, res, streamSetMatch);
    }

    if (/^\/+index\.html$/.test(decodedPath)) {
      res.writeHead(301, { Location: `/${urlObj.search}` });
      return res.end();
    }

    if (pathname === '/') {
      if (await serveSeoHtml(req, res, PROJECT_ROOT, urlObj)) {
        return;
      }
    }

    if (await handleStaticFile(req, res, pathname)) {
      return;
    }
  }

  return sendJson(res, 404, {
    ok: false,
    error: 'Запрошенный адрес не найден.',
  });
}

function sendServiceUnavailable(res) {
  res.setHeader('Retry-After', '2');
  return sendJson(res, 503, { ok: false, error: 'Не удалось выполнить действие. Попробуйте ещё раз.' });
}

function isSqliteBusy(err) {
  // node:sqlite exposes the SQLite result (including extended codes) as errcode.
  return err?.code === 'ERR_SQLITE_ERROR' && [5, 6].includes(err.errcode & 0xff);
}

const server = http.createServer(async (req, res) => {
  // Body parsing removes its own handlers when settled; socket errors can still follow.
  req.on('error', () => {});
  try {
    await dispatchRequest(req, res);
  } catch (err) {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) return res.destroy();

    if (err?.statusCode === 503 || isSqliteBusy(err)) return sendServiceUnavailable(res);
    if (err?.statusCode >= 400 && err.statusCode < 500) {
      if (err.statusCode === 413) res.setHeader('Connection', 'close');
      return sendJson(res, err.statusCode, { ok: false, error: err.message });
    }
    console.error('[RADIOTV] Request failed:', req.method, err?.code || err?.name);
    sendJson(res, 500, { ok: false, error: 'Не удалось выполнить действие. Попробуйте ещё раз.' });
  }
});

// Periodic broadcast sync tick over SSE every 8 seconds
const syncInterval = setInterval(() => {
  if (sseClients.size === 0 || isShuttingDown) return;

  const now = Date.now();
  const availableSets = getAvailableSets();
  const channelsSummary = CHANNEL_IDS.map((id) => {
    const b = getCurrentBroadcast(id, now, availableSets);
    return {
      id,
      setId: b.setId,
      code: b.code,
      shortCode: b.shortCode,
      sonicTag: b.sonicTag,
      positionSec: b.positionSec,
      durationSec: b.durationSec,
      progress: b.progress,
      startsInSec: b.startsInSec,
      nextCode: b.nextCode,
      listenersCount: getListenersCount(id),
    };
  });

  broadcastSse('broadcast:tick', {
    channels: channelsSummary,
    totalListenersCount: getTotalListenersCount(),
  });
}, SSE_SYNC_INTERVAL_MS);
syncInterval.unref();

function shutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;

  const mediaStopped = Promise.allSettled([stopMediaWorkers(), stopWaveformWorker()]);
  stopEdgeHealthMonitor();
  clearInterval(syncInterval);
  clearTimeout(listenerUpdateTimer);
  clearTimeout(catalogRefreshTimer);
  for (const client of sseClients) {
    try {
      client.res.end();
    } catch {
      // ignore already closed socket
    }
  }
  sseClients.clear();

  const finishExit = (code) => {
    try {
      db.close();
    } catch {
      // ignore db close error
    }
    process.exit(code);
  };

  if (!server.listening) {
    void mediaStopped.then(() => finishExit(0));
    return;
  }

  const forceTimer = setTimeout(() => {
    server.closeAllConnections?.();
    finishExit(1);
  }, SHUTDOWN_FORCE_EXIT_MS);
  forceTimer.unref();

  server.close(async (err) => {
    await mediaStopped;
    clearTimeout(forceTimer);
    finishExit(err ? 1 : 0);
  });
  server.closeIdleConnections?.();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

function getPrioritizedSetsForPrebake() {
  const now = Date.now();
  const availableSets = getAvailableSets();
  if (availableSets.length === 0) return [];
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
    const b = getCurrentBroadcast(chId, now, availableSets);
    pushId(b.setId);
    for (const slot of b.schedule || []) {
      pushId(slot.setId);
    }
  }
  for (const row of availableSets) {
    pushId(row.id);
  }
  return ordered;
}

function scheduleCatalogRefresh() {
  if (isShuttingDown) return;
  catalogRefreshTimer = setTimeout(async () => {
    try {
      await refreshAvailableSets();
    } catch (err) {
      console.error('[RADIOTV] Catalog refresh failed:', err.code || err.name);
    } finally {
      scheduleCatalogRefresh();
    }
  }, CATALOG_REFRESH_INTERVAL_MS);
  catalogRefreshTimer.unref();
}

async function bootstrap() {
  const t0 = Date.now();
  const totalSets = await scanAndSyncSets();
  await refreshAvailableSets();
  scheduleCatalogRefresh();
  const elapsed = Date.now() - t0;

  startEdgeHealthMonitor();
  startBackgroundPrebake(getPrioritizedSetsForPrebake);

  server.listen(PORT, HOST, () => {
    console.log(
      `[RADIOTV] Live Broadcast Server listening on http://localhost:${PORT} (${totalSets} anonymized sets indexed in ${elapsed}ms)`
    );
  });
}

bootstrap().catch((err) => {
  console.error('[RADIOTV] Failed to start server:', err);
  process.exit(1);
});
