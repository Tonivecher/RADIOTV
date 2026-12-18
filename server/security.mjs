import crypto from 'node:crypto';
import { isIP } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.RADIOTV_DATA_DIR || __dirname);
const SECRET_FILE = path.join(DATA_DIR, '.secret');
const MIN_SECRET_LENGTH = 32;

const DEFAULT_POW_DIFFICULTY = 3;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const CHALLENGE_SIG_LENGTH = 24;
const MAX_ACTIVE_CHALLENGES = 4096;
const MAX_NONCE_LENGTH = 64;

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PIN_SALT_BYTES = 16;
const PIN_SCRYPT_KEYLEN = 64;
const scrypt = promisify(crypto.scrypt);
const PIN_CONCURRENCY = 2;
const PIN_QUEUE_LIMIT = 8;
const waitingForScrypt = [];
let runningScrypt = 0;

const RATE_LIMIT_TTL_MS = 600_000;
const RATE_LIMIT_MAX_KEYS = 4096;
const CHAT_SPAM_WINDOW_MS = 60_000;
const CHAT_SPAM_MAX_KEYS = 4096;
const MAX_XFF_HOPS = 10;

function readSecret(filename) {
  let value;
  try {
    value = fs.readFileSync(filename, 'utf8').trim();
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  if (value.length < MIN_SECRET_LENGTH) throw new Error('Stored RADIOTV secret is too short');
  return value;
}

function loadOrCreateSecret() {
  const configured = process.env.RADIOTV_SECRET;
  if (configured) {
    if (configured.trim().length < MIN_SECRET_LENGTH) {
      throw new Error('RADIOTV_SECRET must contain at least 32 characters');
    }
    return configured;
  }
  const legacyFile = path.join(__dirname, '.secret');
  const existing = readSecret(SECRET_FILE) ??
    (SECRET_FILE === legacyFile ? null : readSecret(legacyFile));
  if (existing) return existing;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(DATA_DIR, '.secret-'));
  const temporary = path.join(dir, 'key');
  try {
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(temporary, generated, { mode: 0o600 });
    try {
      fs.linkSync(temporary, SECRET_FILE);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      return readSecret(SECRET_FILE);
    }
    return generated;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const SERVER_SECRET = loadOrCreateSecret();

const ALLOWED_REACTIONS = [
  'fire',
  'hypnotic',
  'subbass',
  'goosebumps',
  'acid',
  'heart',
];

export const REACTION_META = {
  fire: { id: 'fire', label: 'PEAK', symbol: '🔥', color: '#ff5a26' },
  hypnotic: { id: 'hypnotic', label: 'HYPNOTIC', symbol: '🌀', color: '#a78bfa' },
  subbass: { id: 'subbass', label: 'SUB-BASS', symbol: '🔊', color: '#38bdf8' },
  goosebumps: { id: 'goosebumps', label: 'CHILLS', symbol: '⚡', color: '#facc15' },
  acid: { id: 'acid', label: '303 / ACID', symbol: '🧪', color: '#4ade80' },
  heart: { id: 'heart', label: 'DEEP LOVE', symbol: '❤️', color: '#f43f5e' },
};

export const AVATAR_PALETTE = [
  '#E85D2A',
  '#38BDF8',
  '#A78BFA',
  '#4ADE80',
  '#FACC15',
  '#F43F5E',
  '#2DD4BF',
  '#FB923C',
  '#818CF8',
  '#E879F9',
];

const activeChallenges = new Map();

// Entries have the same TTL and are ordered by insertion or the latest update.
function pruneExpiredPrefix(map, now, getExpiry) {
  for (const [key, entry] of map) {
    if (getExpiry(entry) > now) break;
    map.delete(key);
  }
}

function hmacDigest(payload, encoding = 'hex') {
  return crypto.createHmac('sha256', SERVER_SECRET).update(payload).digest(encoding);
}

function timingSafeEqualStrings(aStr, bStr, encoding = 'utf8') {
  if (typeof aStr !== 'string' || typeof bStr !== 'string') {
    return false;
  }
  try {
    const a = Buffer.from(aStr, encoding);
    const b = Buffer.from(bStr, encoding);
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Generates a cryptographic PoW challenge with difficulty 3 ('000' hex prefix)
 * and a signed HMAC timestamp token embedded in challengeId.
 */
export function createChallenge(difficulty = DEFAULT_POW_DIFFICULTY) {
  const now = Date.now();
  pruneExpiredPrefix(activeChallenges, now, (entry) => entry.expiresAt);
  if (activeChallenges.size >= MAX_ACTIVE_CHALLENGES) return null;

  const nonceId = crypto.randomBytes(12).toString('hex');
  const prefix = crypto.randomBytes(12).toString('hex');
  const expiresAt = now + CHALLENGE_TTL_MS;
  const rawData = `${nonceId}.${prefix}.${difficulty}.${expiresAt}`;
  const sig = hmacDigest(rawData, 'hex').slice(0, CHALLENGE_SIG_LENGTH);
  const challengeId = `${rawData}.${sig}`;

  activeChallenges.set(challengeId, {
    prefix,
    difficulty,
    expiresAt,
  });

  return {
    challengeId,
    prefix,
    difficulty,
    target: '0'.repeat(difficulty),
    expiresAt,
  };
}

/**
 * Verifies a PoW challenge solution: sha256(prefix + nonce).startsWith('0'.repeat(difficulty))
 */
export function verifyChallenge(challengeId, nonce) {
  if (typeof challengeId !== 'string' || challengeId.length > 128) {
    return { ok: false, error: 'Отсутствует идентификатор PoW-челленджа' };
  }
  if (
    (typeof nonce !== 'string' && !Number.isSafeInteger(nonce)) ||
    String(nonce).length > MAX_NONCE_LENGTH
  ) {
    return { ok: false, error: 'Некорректный nonce PoW-челленджа' };
  }

  const stored = activeChallenges.get(challengeId);
  if (!stored) {
    return { ok: false, error: 'Челлендж уже использован, запросите новый' };
  }
  const { prefix, difficulty, expiresAt } = stored;
  if (Date.now() >= expiresAt) {
    activeChallenges.delete(challengeId);
    return { ok: false, error: 'Время челленджа истекло, обновите подключение' };
  }

  const hash = crypto.createHash('sha256').update(prefix + String(nonce)).digest('hex');
  if (!hash.startsWith('0'.repeat(difficulty))) {
    return { ok: false, error: 'PoW-проверка не пройдена' };
  }

  activeChallenges.delete(challengeId);
  return { ok: true, hash };
}

export async function hashPin(pin, existingSalt = null) {
  const salt = existingSalt || crypto.randomBytes(PIN_SALT_BYTES).toString('hex');
  if (runningScrypt >= PIN_CONCURRENCY) {
    if (waitingForScrypt.length >= PIN_QUEUE_LIMIT) {
      throw Object.assign(new Error('PIN verification queue is full'), { statusCode: 503 });
    }
    await new Promise((resolve) => waitingForScrypt.push(resolve));
  } else {
    runningScrypt += 1;
  }
  try {
    const hash = (await scrypt(String(pin), salt, PIN_SCRYPT_KEYLEN)).toString('hex');
    return { hash, salt };
  } finally {
    const next = waitingForScrypt.shift();
    if (next) next();
    else runningScrypt -= 1;
  }
}

export function hasPinCredentials(user) {
  return typeof user.pin_salt === 'string' && user.pin_salt.length > 0 &&
    typeof user.pin_hash === 'string' && /^[a-f0-9]{128}$/i.test(user.pin_hash);
}

export async function verifyPin(pin, storedHash, storedSalt) {
  if (!hasPinCredentials({ pin_hash: storedHash, pin_salt: storedSalt })) return false;
  const { hash } = await hashPin(pin, storedSalt);
  return timingSafeEqualStrings(hash, storedHash, 'hex');
}

function pinProof(user) {
  return hmacDigest(JSON.stringify(['pin', user.id, user.pin_salt, user.pin_hash]), 'base64url');
}

export function hasVerifiedTokenPin(token, user) {
  return timingSafeEqualStrings(token.pinProof, pinProof(user));
}

/**
 * HMAC-signed stateless session token
 */
export function signToken(user, verifiedCredentials = null) {
  const now = Date.now();
  const payload = {
    uid: user.id,
    callsign: user.callsign,
    avatarColor: user.avatarColor || user.avatar_color || '#E85D2A',
    isGuest: Boolean(user.isGuest || user.is_guest),
    iat: now,
    exp: now + TOKEN_TTL_MS,
    ...(verifiedCredentials ? { pinProof: pinProof(verifiedCredentials) } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacDigest(encoded, 'base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;

  const [encoded, sig] = parts;
  const expectedSig = hmacDigest(encoded, 'base64url');
  if (!timingSafeEqualStrings(sig, expectedSig, 'utf8')) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    );
    if (
      typeof payload?.uid !== 'string' || !payload.uid ||
      typeof payload.callsign !== 'string' || !payload.callsign ||
      !Number.isSafeInteger(payload.exp) || Date.now() >= payload.exp
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractAuthUser(req, body = null) {
  let rawToken = null;
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else if (req.headers['x-auth-token']) {
    rawToken = String(req.headers['x-auth-token']).trim();
  } else if (req.headers['x-session-token']) {
    rawToken = String(req.headers['x-session-token']).trim();
  } else if (body && typeof body.token === 'string') {
    rawToken = body.token.trim();
  }
  if (!rawToken) return null;
  return verifyToken(rawToken);
}

/**
 * Sanitizers
 */
export function sanitizeCallsign(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Укажите позывной' };
  }
  const cleaned = raw.trim().replace(/\s+/g, '_');
  if (cleaned.length < 2 || cleaned.length > 20) {
    return {
      ok: false,
      error: 'Позывной должен содержать от 2 до 20 символов',
    };
  }
  if (!/^[a-zA-Zа-яА-ЯёЁ0-9_.\-]+$/.test(cleaned)) {
    return {
      ok: false,
      error: 'Допустимы буквы, цифры, дефис, точка и подчеркивание',
    };
  }
  return { ok: true, value: cleaned };
}

export function sanitizeText(raw, maxLen = 280) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeReactionType(raw) {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toLowerCase();
  return ALLOWED_REACTIONS.includes(val) ? val : null;
}

export function sanitizeAvatarColor(raw) {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim();
  }
  return AVATAR_PALETTE[Math.floor(Math.random() * AVATAR_PALETTE.length)];
}

/**
 * In-memory Token Bucket Rate Limiter + Anti-Spam
 */
const lastChatByUser = new Map();

const BUCKET_CONFIGS = {
  api: { capacity: 120, refillPerSec: 25 },
  apiShared: { capacity: 512, refillPerSec: 100 },
  challenge: { capacity: 24, refillPerSec: 1 },
  challengeShared: { capacity: 128, refillPerSec: 6 },
  login: { capacity: 15, refillPerSec: 1 },
  loginShared: { capacity: 120, refillPerSec: 10 },
  loginGlobal: { capacity: 240, refillPerSec: 25 },
  guest: { capacity: 5, refillPerSec: 1 / 60 },
  guestShared: { capacity: 32, refillPerSec: 0.25 },
  guestGlobal: { capacity: 64, refillPerSec: 0.5 },
  chat: { capacity: 5, refillPerSec: 0.67, minIntervalMs: 1500 },
  chatGuestIp: { capacity: 5, refillPerSec: 0.67, minIntervalMs: 1500 },
  chatGuestShared: { capacity: 90, refillPerSec: 10 },
  moment: { capacity: 15, refillPerSec: 2 },
  momentGuestIp: { capacity: 15, refillPerSec: 0.25 },
  momentGuestShared: { capacity: 90, refillPerSec: 5 },
  reaction: { capacity: 30, refillPerSec: 5 },
  reactionGuestIp: { capacity: 30, refillPerSec: 0.5 },
  reactionGuestShared: { capacity: 90, refillPerSec: 15 },
};
const buckets = new Map(Object.keys(BUCKET_CONFIGS).map((type) => [type, new Map()]));

export function checkRateLimit(type, key) {
  const entries = buckets.get(type);
  const cfg = BUCKET_CONFIGS[type];
  const now = Date.now();
  // Keep the entry at least until its tokens would have fully refilled.
  const ttl = Math.max(RATE_LIMIT_TTL_MS, Math.ceil(cfg.capacity * 1000 / cfg.refillPerSec));
  const expiry = (entry) => entry.lastAction + ttl;
  pruneExpiredPrefix(entries, now, expiry);
  const state = entries.get(key);
  if (!state && entries.size >= RATE_LIMIT_MAX_KEYS) {
    const earliest = entries.values().next().value;
    return {
      allowed: false,
      retryAfterMs: expiry(earliest) - now,
      error: 'Превышен лимит запросов. Подождите пару секунд.',
    };
  }

  const elapsedMs = state ? Math.max(0, now - state.lastAction) : Infinity;
  if (elapsedMs < (cfg.minIntervalMs ?? 0)) {
    return {
      allowed: false,
      retryAfterMs: cfg.minIntervalMs - elapsedMs,
      error: 'Слишком часто. Выдержите паузу полторы секунды.',
    };
  }
  const tokens = state
    ? Math.min(cfg.capacity, state.tokens + elapsedMs * cfg.refillPerSec / 1000)
    : cfg.capacity;
  if (tokens < 1) {
    return {
      allowed: false,
      retryAfterMs: Math.ceil((1 - tokens) * 1000 / cfg.refillPerSec),
      error: 'Превышен лимит запросов. Подождите пару секунд.',
    };
  }

  entries.delete(key);
  entries.set(key, { tokens: tokens - 1, lastAction: now });
  return { allowed: true };
}

export function checkChatSpam(userKey, text, guestIp = null) {
  const normalized = text.toLowerCase().trim();
  const now = Date.now();
  const keys = [`uid:${userKey}`];
  if (guestIp) keys.push(`ip:${guestIp}`);

  pruneExpiredPrefix(lastChatByUser, now, (entry) => entry.time + CHAT_SPAM_WINDOW_MS);
  if (keys.some((key) => lastChatByUser.get(key)?.text === normalized)) {
    return {
      allowed: false,
      error: 'Не дублируйте одно и то же сообщение подряд.',
    };
  }
  const newKeys = keys.filter((key) => !lastChatByUser.has(key)).length;
  if (lastChatByUser.size + newKeys > CHAT_SPAM_MAX_KEYS) {
    return { allowed: false, error: 'Превышен лимит запросов. Подождите пару секунд.' };
  }
  return {
    allowed: true,
    record() {
      for (const key of keys) {
        lastChatByUser.delete(key);
        lastChatByUser.set(key, { text: normalized, time: now });
      }
    },
  };
}

const pinFailures = new Map();
const accountsVerifyingPin = new Set();
const PIN_FAILURE_WINDOW_MS = 60_000;
const PIN_FAILURE_LIMIT = 5;

export async function checkAccountPin(user, pin) {
  const now = Date.now();
  const expires = (entry) => entry.lastFailure + PIN_FAILURE_WINDOW_MS;
  pruneExpiredPrefix(pinFailures, now, expires);
  const recent = pinFailures.get(user.id);
  if (recent?.count >= PIN_FAILURE_LIMIT) {
    return { retryAfterMs: expires(recent) - now };
  }
  if (accountsVerifyingPin.has(user.id)) return { retryAfterMs: 1000 };
  if (!recent && pinFailures.size + accountsVerifyingPin.size >= RATE_LIMIT_MAX_KEYS) {
    throw Object.assign(new Error('PIN failure tracker is full'), { statusCode: 503 });
  }

  accountsVerifyingPin.add(user.id);
  try {
    const verified = await verifyPin(pin, user.pin_hash, user.pin_salt);
    pinFailures.delete(user.id);
    if (!verified) {
      pinFailures.set(user.id, { count: (recent?.count ?? 0) + 1, lastFailure: Date.now() });
    }
    return { verified };
  } finally {
    accountsVerifyingPin.delete(user.id);
  }
}

function normalizeIp(ip) {
  return String(ip || '').trim().replace(/^::ffff:/, '');
}

// Only explicitly configured proxies can supply forwarded addresses.
export function getClientIp(req) {
  const peer = normalizeIp(req.socket?.remoteAddress);
  const trusted = new Set(
    (process.env.RADIOTV_TRUSTED_PROXIES || '')
      .split(',')
      .map(normalizeIp)
      .filter(Boolean)
  );
  if (!peer || !trusted.has(peer)) {
    return peer || null;
  }

  const forwarded = req.headers['x-forwarded-for'];
  const hopCount = Number(process.env.RADIOTV_TRUSTED_PROXY_HOPS ?? 1);
  if (typeof forwarded !== 'string' || !Number.isInteger(hopCount) ||
      hopCount < 1 || hopCount > MAX_XFF_HOPS) return null;

  const hops = forwarded.split(',').slice(-hopCount).map(normalizeIp);
  if (hops.length !== hopCount) return null;
  const [client, ...proxyHops] = hops;
  if (!isIP(client) || trusted.has(client) || !proxyHops.every((hop) => trusted.has(hop))) {
    return null;
  }
  return client;
}

export function isStrongPin(pin) {
  return (
    typeof pin === 'string' &&
    /^[0-9]{6,16}$/.test(pin) &&
    !/^(.)\1+$/.test(pin) &&
    !'01234567890123456789'.includes(pin) &&
    !'98765432109876543210'.includes(pin)
  );
}
