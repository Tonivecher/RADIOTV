import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { solvePow } from './helpers.mjs';

const root =
  process.env.RADIOTV_TEST_DATA_DIR ||
  fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'radiotv-regression-')));

Object.assign(process.env, {
  RADIOTV_DATA_DIR: root,
  RADIOTV_SETS_DIRS: `${root}/sets${path.delimiter}${root}/moved`,
  RADIOTV_AUDIO_CACHE: `${root}/cache`,
  RADIOTV_SECRET: 'isolated-regression-test-secret-not-production',
});

const {
  getClientIp,
  checkRateLimit,
  checkAccountPin,
  checkChatSpam,
  isStrongPin,
  signToken,
  hashPin,
  createChallenge,
  verifyChallenge,
} = await import('../server/security.mjs');
const {
  db,
  scanAndSyncSets,
  getAvailableSets,
  getCurrentBroadcast,
  getMomentsForSet,
  getRecentChatMessages,
  sanitizeSetRow,
  getMomentHeatmap,
  MOMENT_PAGE_SIZE,
} = await import('../server/db.mjs');
const { resolvePublicFile } = await import('../server/static.mjs');
const { writeSse } = await import('../server/sse.mjs');
const {
  sanitizedAudioPath,
  hasFaststartMoovBeforeMdat,
  FFMPEG_BIN,
  FFPROBE_BIN,
} = await import('../server/media.mjs');
const { signNginxSecureLink, buildStreamUrlsForSet } = await import('../server/mediaEdge.mjs');
const { validateSyncTarget, parseRemoteState, quoteRemoteArg, quoteRsyncShellArgs, remoteDeleteCommand, remoteListCommand } =
  await import('../server/sync-args.mjs');
const { computeHeatmap } = await import('../server/waveform.mjs');

const base = process.env.RADIOTV_TEST_URL || 'http://127.0.0.1:44321';

async function fetchJson(url, init) {
  const response = await fetch(base + url, init);
  return { status: response.status, data: await response.json() };
}

async function login(body = {}, endpoint = 'guest') {
  const { data: challenge } = await fetchJson('/api/auth/challenge');
  const nonce = solvePow(challenge.prefix, challenge.difficulty);
  return fetchJson(`/api/auth/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...body,
      challengeId: challenge.challengeId,
      nonce,
    }),
  });
}

function postJson(url, body, token) {
  return fetchJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

let guest;
let second;
let message;
let moment;

test('PIN defaults and weak combinations are rejected', () => {
  for (const pin of ['', '0000', '9090', '111111', '123456', '654321']) {
    assert.equal(isStrongPin(pin), false);
  }
  assert.equal(isStrongPin('372918'), true);
});

test('untrusted XFF is ignored; configured proxies are traversed from the socket', () => {
  delete process.env.RADIOTV_TRUSTED_PROXIES;
  assert.equal(
    getClientIp({
      socket: { remoteAddress: '::ffff:203.0.113.7' },
      headers: { 'x-forwarded-for': '1.2.3.4' },
    }),
    '203.0.113.7'
  );

  process.env.RADIOTV_TRUSTED_PROXIES = '127.0.0.1';
  assert.equal(
    getClientIp({
      socket: { remoteAddress: '127.0.0.1' },
      headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' },
    }),
    '203.0.113.9'
  );
  for (const forwarded of ['garbage', '198.51.100.10, 127.0.0.1']) {
    assert.equal(getClientIp({
      socket: { remoteAddress: '127.0.0.1' },
      headers: { 'x-forwarded-for': forwarded },
    }), null);
  }
  assert.equal(getClientIp({
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-forwarded-for': 'garbage, 203.0.113.9' },
  }), '203.0.113.9');

  process.env.RADIOTV_TRUSTED_PROXY_HOPS = '2';
  assert.equal(getClientIp({
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-forwarded-for': '198.51.100.10, 127.0.0.1' },
  }), '198.51.100.10');
  assert.equal(getClientIp({
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-forwarded-for': '198.51.100.10, 203.0.113.9' },
  }), null);
  delete process.env.RADIOTV_TRUSTED_PROXY_HOPS;
  delete process.env.RADIOTV_TRUSTED_PROXIES;
});

test('PIN failures are account-wide, serialize checks, and expire without extending on rejection', async (t) => {
  const { hash, salt } = await hashPin('372918');
  const user = { id: 'account-limit', pin_hash: hash, pin_salt: salt };
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const pending = checkAccountPin(user, '372918');
  assert((await checkAccountPin(user, '372918')).retryAfterMs > 0);
  assert.equal((await pending).verified, true);
  for (let i = 0; i < 5; i++) {
    assert.equal((await checkAccountPin(user, '919273')).verified, false);
  }
  assert.equal((await checkAccountPin(user, '372918')).retryAfterMs, 60_000);
  now += 59_000;
  assert.equal((await checkAccountPin(user, '372918')).retryAfterMs, 1000);
  now += 1000;
  assert.equal((await checkAccountPin(user, '372918')).verified, true);
  assert.equal((await checkAccountPin(user, '919273')).verified, false);
  assert.equal((await checkAccountPin(user, '372918')).verified, true);
});

test('scrypt limits pending work and lets timers run while hashing', async () => {
  const hashes = Array.from({ length: 11 }, () => hashPin('372918'));
  const all = Promise.allSettled(hashes);
  let completed = false;
  void all.then(() => { completed = true; });
  await sleep(0);
  assert.equal(completed, false);
  const results = await all;
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 10);
  assert.equal(results[10].reason.statusCode, 503);
});

test('bounded rate buckets retain existing keys when full and reopen after expiry', (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (let i = 0; i < 4096; i++) assert(checkRateLimit('api', `rate-test-${i}`).allowed);
  assert.equal(checkRateLimit('api', 'rate-test-overflow').allowed, false);
  assert(checkRateLimit('api', 'rate-test-0').allowed);
  now += 600_000;
  assert(checkRateLimit('api', 'rate-test-overflow').allowed);
});

test('static roots, hidden names, traversal and escaping symlinks', async () => {
  const dir = path.join(root, 'static-check');
  fs.mkdirSync(path.join(dir, 'dist', 'fonts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'public', 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist', 'fonts', 'Aeonik-Regular.woff2'), 'stale build copy');
  fs.writeFileSync(path.join(dir, 'public', 'fonts', 'Aeonik-Medium.woff2'), 'stale public copy');
  fs.symlinkSync('fonts/Aeonik-Regular.woff2', path.join(dir, 'dist', 'font-alias.woff2'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), 'ok');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'private');
  fs.writeFileSync(path.join(dir, 'public', '.env'), 'private');
  try {
    fs.symlinkSync('../secret.txt', path.join(dir, 'public', 'escape'));
  } catch {
    // Symlink creation may require elevated privileges on some filesystems
  }

  assert.equal(
    await resolvePublicFile(dir, '/'),
    path.join(fs.realpathSync(dir), 'dist', 'index.html')
  );
  const blockedUrls = [
    '/fonts/Aeonik-Regular.woff2',
    '/fonts%2FAeonik%2DMedium.woff2',
    '/fonts//Aeonik-Regular.woff2',
    '/font-alias.woff2',
    '/secret.txt',
    '/.env',
    '/%2eenv',
    '/../secret.txt',
    '/escape',
    '/src/App.tsx',
    '/package.json',
  ];
  for (const url of blockedUrls) {
    assert.equal(await resolvePublicFile(dir, url), null, url);
  }
});

test('all supported containers bake to clean AAC-LC .m4a with +faststart; originals survive', async () => {
  const formatsDir = path.join(root, 'formats');
  fs.mkdirSync(formatsDir, { recursive: true });

  const fileHash = (filePath) =>
    crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

  for (const ext of ['wav', 'mp3', 'm4a', 'flac', 'aiff', 'ogg']) {
    const src = path.join(formatsDir, `private-name.${ext}`);
    execFileSync(FFMPEG_BIN, [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=333:duration=2',
      '-metadata',
      'title=RADIOTV_CANARY_TITLE',
      '-metadata',
      'artist=RADIOTV_CANARY_ARTIST',
      '-y',
      src,
    ]);

    const before = fileHash(src);
    const clean = await sanitizedAudioPath(src);
    assert.notEqual(clean, src);
    assert.equal(path.extname(clean), '.m4a', ext);
    assert.equal(fileHash(src), before);

    const rawInfo = execFileSync(
      FFPROBE_BIN,
      ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', clean],
      { encoding: 'utf8' }
    );
    assert(!rawInfo.includes('RADIOTV_CANARY_'), ext);
    assert(!fs.readFileSync(clean).includes(Buffer.from('RADIOTV_CANARY_')), ext);

    const parsed = JSON.parse(rawInfo);
    assert.equal(parsed.streams.length, 1, ext);
    assert.equal(parsed.streams[0].codec_name, 'aac', ext);
    assert(String(parsed.streams[0].profile || '').toUpperCase().includes('LC'), ext);
    assert.equal(await hasFaststartMoovBeforeMdat(clean), true, ext);
  }
});

test('mediaEdge signs Nginx secure_link URLs and filters remote edge by manifest', async () => {
  const set = db.prepare('SELECT * FROM sets ORDER BY seq_num LIMIT 1').get();
  const bakedPath = await sanitizedAudioPath(set.filepath);
  const bakedName = path.basename(bakedPath);

  const secret = 'test-secure-link-secret-32chars!!';
  const exp = 1900000000;
  const signed = signNginxSecureLink('https://tonivecher.online/radio-media', bakedName, secret, exp);
  const parsedUrl = new URL(signed);
  assert.equal(parsedUrl.pathname, `/radio-media/${bakedName}`);
  assert.equal(parsedUrl.searchParams.get('expires'), String(exp));
  const expectedMd5 = crypto
    .createHash('md5')
    .update(`${exp}/radio-media/${bakedName} ${secret}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  assert.equal(parsedUrl.searchParams.get('md5'), expectedMd5);

  const manifestFile = path.join(root, 'edge-pl-manifest.json');
  fs.writeFileSync(manifestFile, JSON.stringify({ files: [bakedName] }), 'utf8');

  const prevSecret = process.env.RADIOTV_MEDIA_SIGN_SECRET;
  const prevEdges = process.env.RADIOTV_MEDIA_EDGES;
  try {
    process.env.RADIOTV_MEDIA_SIGN_SECRET = secret;
    process.env.RADIOTV_MEDIA_EDGES = JSON.stringify([
      { id: 'fi', region: 'FI', baseUrl: 'https://radio.tonivecher.online/media', priority: 1, local: true },
      { id: 'pl', region: 'PL', baseUrl: 'https://tonivecher.online/radio-media', priority: 2, manifestPath: manifestFile },
    ]);

    const urls = buildStreamUrlsForSet(set, '/api/radio/stream/ch-main', 1800000000000);
    assert.equal(urls.length, 2);
    assert.equal(urls[0].id, 'fi');
    assert.equal(urls[1].id, 'pl');
    assert(urls[0].url.startsWith(`https://radio.tonivecher.online/media/${bakedName}?md5=`));
    assert(urls[1].url.startsWith(`https://tonivecher.online/radio-media/${bakedName}?md5=`));
  } finally {
    if (prevSecret === undefined) delete process.env.RADIOTV_MEDIA_SIGN_SECRET;
    else process.env.RADIOTV_MEDIA_SIGN_SECRET = prevSecret;
    if (prevEdges === undefined) delete process.env.RADIOTV_MEDIA_EDGES;
    else process.env.RADIOTV_MEDIA_EDGES = prevEdges;
  }
});

test('new database has no fabricated users, moments, messages or listeners', async () => {
  const { data } = await fetchJson('/api/radio/state');
  assert.equal(data.demoMode, false);
  assert.equal(data.audienceMetric, 'connections');
  assert.equal(data.listenersCount, 0);
  assert.equal(data.messages.length, 0);
  assert.equal(data.moments.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('train cabin promos, analytics and redirects stay unavailable', async () => {
  for (const path of ['/api/cabins/promos', '/api/cabins/stats', '/go/tonivpn?cabin=1']) {
    const response = await fetch(base + path, { redirect: 'manual' });
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get('location'), null, path);
  }
});

test('vinyl spectrum follows the live 440 Hz fixture and rejects unrelated segments', async () => {
  const { data: live } = await fetchJson('/api/radio/state');
  const path = base + '/api/radio/spectrum/' + live.channelId + '/' + live.setId;
  const response = await fetch(path + '/' + Math.floor(live.positionSec / 60));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  const frames = new Uint8Array(await response.arrayBuffer());
  assert.equal(frames.length, 60 * 25 * 3);
  const [low, mid, high] = frames.slice(75, 78);
  assert(mid > 20 && mid > 2 * low && mid > 2 * high);
  assert.equal((await fetch(path + '/99999')).status, 404);
});

test('API contracts expose demoMode=false, audienceMetric=connections, and consistent archive counts', async () => {
  const [{ status: healthStatus, data: health }, { status: archiveStatus, data: archive }, { status: chStatus, data: channels }] =
    await Promise.all([
      fetchJson('/api/health'),
      fetchJson('/api/radio/archive'),
      fetchJson('/api/radio/channels'),
    ]);

  assert.equal(healthStatus, 200);
  assert.equal(health.ok, true);
  assert.equal(health.setsCount, 3);

  assert.equal(archiveStatus, 200);
  assert.equal(archive.ok, true);
  assert.equal(archive.total, health.setsCount);
  assert.equal(archive.sets.length, health.setsCount);
  for (const setItem of archive.sets) {
    assert.equal(setItem.filepath, undefined);
    assert.equal(setItem.original_name, undefined);
  }

  assert.equal(chStatus, 200);
  assert.equal(channels.ok, true);
  assert.equal(channels.channels.length, 3);
});

test('verifyChallenge rejects tampered HMAC signatures, invalid formats, bad nonces, and replays', () => {
  const ch = createChallenge(3);
  const nonce = solvePow(ch.prefix, ch.difficulty);

  // Tampering with the trailing HMAC signature forces lookup of an ID that the server never issued
  const parts = ch.challengeId.split('.');
  assert.equal(parts.length, 5);
  const badSig = (parts[4][0] === 'a' ? 'b' : 'a') + parts[4].slice(1);
  const tamperedSigId = [...parts.slice(0, 4), badSig].join('.');
  assert.equal(verifyChallenge(tamperedSigId, nonce).ok, false);

  // Tampering with signed payload (expiry) also fails signature verification
  const tamperedPayloadId = [
    parts[0],
    parts[1],
    parts[2],
    String(Number(parts[3]) + 60_000),
    parts[4],
  ].join('.');
  assert.equal(verifyChallenge(tamperedPayloadId, nonce).ok, false);

  // Missing / malformed challengeId or oversized nonce is rejected
  assert.equal(verifyChallenge('', nonce).ok, false);
  assert.equal(verifyChallenge('malformed.id', nonce).ok, false);
  assert.equal(verifyChallenge(ch.challengeId, 'x'.repeat(65)).ok, false);
  const unsolved = ['bad-nonce-1', 'bad-nonce-2', 'bad-nonce-3'].find((value) =>
    !crypto.createHash('sha256').update(ch.prefix + value).digest('hex').startsWith(ch.target)
  );
  assert(unsolved);
  assert.equal(verifyChallenge(ch.challengeId, unsolved).ok, false);

  // Valid solution succeeds once and replay is rejected
  assert.equal(verifyChallenge(ch.challengeId, nonce).ok, true);
  assert.equal(verifyChallenge(ch.challengeId, nonce).ok, false);
});

test('PoW capacity recovers after consumption and expiry without accepting replay', (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const first = createChallenge(3);
  const nonce = solvePow(first.prefix, first.difficulty);
  for (let i = 1; i < 4096; i++) assert(createChallenge(3));
  assert.equal(createChallenge(3), null);
  assert(verifyChallenge(first.challengeId, nonce).ok);
  const last = createChallenge(3);
  assert(last);
  assert.equal(verifyChallenge(first.challengeId, nonce).ok, false);
  now += 10 * 60_000;
  assert(createChallenge(3));
  assert.equal(verifyChallenge(last.challengeId, solvePow(last.prefix, last.difficulty)).ok, false);
});

test('computeHeatmap normalizes reaction density and handles edge cases', () => {
  assert.deepEqual(computeHeatmap([], 100, 0), []);
  assert.deepEqual(computeHeatmap([], 0, 5), [0, 0, 0, 0, 0]);
  assert.deepEqual(computeHeatmap([], 120, 4), [0, 0, 0, 0]);

  const single = computeHeatmap([{ timestampSec: 60, likesCount: 0 }], 120, 12);
  assert.equal(single.length, 12);
  assert.equal(single[6], 1);
  assert.equal(single[5], 0.45);
  assert.equal(single[7], 0.45);
  assert.equal(single[4], 0.15);
  assert.equal(single[8], 0.15);
  assert.equal(single[0], 0);

  const weighted = computeHeatmap(
    [
      { timestampSec: 10, likesCount: 0 },
      { timestampSec: 90, likesCount: 10 },
    ],
    100,
    10
  );
  assert.equal(weighted[9], 1);
  assert(weighted[1] < weighted[9]);
});

test('sanitizeSetRow strips internal paths and original filenames', () => {
  assert.equal(sanitizeSetRow(null), null);

  const sanitized = sanitizeSetRow({
    id: 's-001',
    seq_num: 1,
    code: 'Эфир S-001',
    short_code: 'S-001',
    channel_id: 'ch-main',
    filepath: '/secret/server/sets/01. Secret Artist - Track.wav',
    original_name: '01. Secret Artist - Track.wav',
    dedup_key: '123456:secret artist - track',
    file_size: 123456,
    mime_type: 'audio/wav',
    ext: '.wav',
    duration_sec: 3665,
    waveform_json: '[0.1,0.2]',
  });

  assert.deepEqual(sanitized, {
    id: 's-001',
    setId: 's-001',
    seqNum: 1,
    code: 'Эфир S-001',
    shortCode: 'S-001',
    channelId: 'ch-main',
    frequency: '',
    sonicTag: 'Deep-tech и tech',
    durationSec: 3665,
    durationFormatted: '1:01:05',
  });
  assert.equal('filepath' in sanitized, false);
  assert.equal('original_name' in sanitized, false);
  assert.equal('dedup_key' in sanitized, false);
});

test('checkChatSpam blocks immediate duplicate messages per user', () => {
  const first = checkChatSpam('u-spam-1', 'Hello Ether');
  assert.equal(first.allowed, true);
  assert.equal(checkChatSpam('u-spam-1', '  hello ether  ').allowed, true);
  first.record();
  assert.equal(checkChatSpam('u-spam-1', '  hello ether  ').allowed, false);
  assert.equal(checkChatSpam('u-spam-2', 'Hello Ether').allowed, true);
  assert.equal(checkChatSpam('u-spam-1', 'Next track hits').allowed, true);
  const guestMessage = checkChatSpam('guest-a', 'Same text', '198.51.100.15');
  assert.equal(guestMessage.allowed, true);
  guestMessage.record();
  assert.equal(checkChatSpam('guest-b', 'same text', '198.51.100.15').allowed, false);
  assert.equal(checkChatSpam('guest-c', 'same text', '198.51.100.16').allowed, true);
});

test('guest is unique session-only; missing PIN and seeded identities cannot log in', async () => {
  guest = (await login()).data;
  second = (await login()).data;
  assert(guest.session.token);
  assert(guest.user.isGuest);
  assert.notEqual(guest.user.id, second.user.id);
  assert.equal(guest.generatedPin, undefined);

  assert.equal((await login({ callsign: 'no_pin' }, 'login')).status, 400);
  assert.equal(
    (await login({ callsign: guest.user.callsign, pin: '372918' }, 'login')).status,
    401
  );

  const pin = await hashPin('372918');
  db.prepare('INSERT INTO users VALUES (?,?,?,?,?,0,?,?)').run(
    'u-seed-test',
    'seed_test',
    pin.hash,
    pin.salt,
    '#123456',
    Date.now(),
    Date.now()
  );
  assert.equal(
    (await login({ callsign: 'seed_test', pin: '372918' }, 'login')).status,
    401
  );

  const token = signToken({ id: 'u-seed-test', callsign: 'seed_test' });
  const meResponse = await fetchJson('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(meResponse.status, 401);

  const normal = await login({ callsign: 'normal_test', pin: '372918' }, 'login');
  assert.equal(normal.status, 200);
  assert.equal(
    (await login({ callsign: 'normal_test', pin: '372918' }, 'login')).data.user.id,
    normal.data.user.id
  );
});

test('legacy sessions preserve real users and reject default PIN, bad credentials, and mismatched proof', async () => {
  const insert = db.prepare('INSERT INTO users VALUES (?,?,?,?,?,0,?,?)');
  const now = Date.now();
  const credentials = await hashPin('372918');
  const outdated = await hashPin('0000');
  insert.run('u-legacy', 'Legacy_user', credentials.hash, credentials.salt, '#123456', now, now);
  insert.run('u-default', 'Default_user', outdated.hash, outdated.salt, '#123456', now, now);
  insert.run('u-invalid', 'Invalid_user', '', '', '#123456', now, now);

  async function me(token) {
    return fetchJson('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
  }
  const legacyToken = signToken({ id: 'u-legacy', callsign: 'Legacy_user' });
  assert.equal((await me(legacyToken)).status, 200);
  assert.equal((await me(legacyToken)).data.user.id, 'u-legacy');
  assert.equal((await me(signToken({ id: 'u-default', callsign: 'Default_user' }))).status, 401);
  assert.equal((await me(signToken({ id: 'u-invalid', callsign: 'Invalid_user' }))).status, 401);

  const changedToken = signToken({ id: 'u-legacy', callsign: 'Legacy_user' },
    { id: 'u-legacy', pin_hash: outdated.hash, pin_salt: outdated.salt });
  assert.equal((await me(changedToken)).status, 401);
  const matchingToken = signToken({ id: 'u-legacy', callsign: 'Legacy_user' },
    { id: 'u-legacy', pin_hash: credentials.hash, pin_salt: credentials.salt });
  assert.equal((await me(matchingToken)).status, 200);
  db.prepare('UPDATE users SET pin_hash = ?, pin_salt = ? WHERE id = ?')
    .run(outdated.hash, outdated.salt, 'u-legacy');
  assert.equal((await me(legacyToken)).status, 401);
  assert.equal((await me(matchingToken)).status, 401);
});

test('concurrent registration of ASCII case variants creates one account', async () => {
  const [a, b] = await Promise.all([
    login({ callsign: 'Race_test', pin: '372918' }, 'login'),
    login({ callsign: 'rACE_TEST', pin: '372918' }, 'login'),
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(Number(a.data.isNew) + Number(b.data.isNew), 1);
  assert.equal(a.data.user.id, b.data.user.id);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE callsign = 'race_test'").get().n, 1);
});

test('API stores server IDs; unauthorized writes fail; reactions toggle and likes deduplicate', async () => {
  const tok = guest.token;
  const state = (await fetchJson('/api/radio/state')).data;
  assert.equal((await postJson('/api/radio/chat', { text: 'unauthorized' }, 'bad')).status, 401);

  let response = await postJson(
    '/api/radio/chat',
    { text: 'Server integration message' },
    tok
  );
  assert.equal(response.status, 201);
  message = response.data.message;
  assert(message.id > 0 && message.id < 1e10);

  response = await postJson(
    '/api/radio/moments',
    {
      setId: state.setId,
      timestampSec: 12,
      reactionType: 'heart',
      comment: 'Integration moment',
    },
    tok
  );
  assert.equal(response.status, 201);
  moment = response.data.moment;

  response = await postJson(
    `/api/radio/chat/${message.id}/react`,
    { reactionType: 'heart' },
    tok
  );
  assert.equal(response.data.reactions.heart, 1);

  response = await postJson(
    `/api/radio/chat/${message.id}/react`,
    { reactionType: 'heart' },
    tok
  );
  assert.equal(response.data.reactions.heart, undefined);

  response = await postJson(`/api/radio/moments/${moment.id}/react`, {}, second.token);
  const initialLikes = response.data.moment.likesCount;

  response = await postJson(`/api/radio/moments/${moment.id}/react`, {}, second.token);
  assert.equal(response.data.alreadyLiked, true);
  assert.equal(response.data.moment.likesCount, initialLikes);

  assert.equal((await postJson('/api/radio/moments', { setId: 'missing' }, tok)).status, 404);
});

test('SSE emits one canonical named frame and truthful connection counts', async () => {
  const controller = new AbortController();
  const res = await fetch(`${base}/api/radio/events?channel=ch-deep`, {
    signal: controller.signal,
  });
  const reader = res.body.getReader();
  let frames = '';

  const consume = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        frames += new TextDecoder().decode(value);
      }
    } catch {
      // Expected AbortError when controller aborts in finally
    }
  })();

  try {
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await fetchJson('/api/radio/state?channel=ch-deep')).data.listenersCount, 1);
    assert.equal((await fetchJson('/api/radio/state?channel=ch-main')).data.listenersCount, 0);

    await postJson(
      `/api/radio/chat/${message.id}/react`,
      { reactionType: 'fire' },
      second.token
    );
    await new Promise((resolve) => setTimeout(resolve, 100));

    const social = frames
      .split('\n\n')
      .filter((frame) => frame.includes('"type":"chat:reaction"'));
    assert.equal(social.length, 1);
    assert(social[0].includes('event: chat:reaction'));
  } finally {
    controller.abort();
    await consume;
  }
});

test('SSE closes a backpressured response before accepting further frames', () => {
  let writes = 0;
  let cleanups = 0;
  const res = {
    write() { writes++; return false; },
    destroy() { this.destroyed = true; },
  };
  writeSse({ res, cleanup() { cleanups++; } }, 'event: test\n\n');
  assert.equal(writes, 1);
  assert.equal(cleanups, 1);
  assert.equal(res.destroyed, true);
});

test('request parsing, channel lookup, and range validation return their intended status', async () => {
  for (const body of ['null', '123', '[]', '{']) {
    assert.equal((await fetchJson('/api/radio/chat', { method: 'POST', body })).status, 400);
  }
  const oversized = await fetchJson('/api/radio/chat', { method: 'POST', body: 'x'.repeat(33_000) });
  assert.equal(oversized.status, 413);
  const chunks = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(20_000));
      controller.enqueue(new Uint8Array(20_000));
      controller.close();
    },
  });
  assert.equal((await fetchJson('/api/radio/chat', {
    method: 'POST', body: chunks, duplex: 'half',
  })).status, 413);
  assert.equal((await fetchJson('/api/radio/stream-set/%ZZ')).status, 400);
  assert.equal((await fetchJson('/api/radio/state?channel=constructor')).data.channelId, 'ch-main');
  const asset = await fetch(`${base}/robots.txt`, { headers: { Range: 'bytes=-' } });
  assert.equal(asset.status, 416);
  await asset.arrayBuffer();
  const suffix = await fetch(`${base}/robots.txt`, { headers: { Range: 'bytes=-4' } });
  assert.equal(suffix.status, 206);
  assert.equal((await suffix.arrayBuffer()).byteLength, 4);
  assert.equal(suffix.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(suffix.headers.get('access-control-allow-origin'), null);
});

test('studio background can stream a byte range from the static server', async () => {
  for (const viewport of ['desktop', 'mobile']) {
    const response = await fetch(`${base}/media/evening-${viewport}.mp4`, {
      headers: { Range: 'bytes=0-63' },
    });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-type'), 'video/mp4');
    assert.match(response.headers.get('content-range'), /^bytes 0-63\/\d+$/);
    assert.equal((await response.arrayBuffer()).byteLength, 64);
  }
});

test('SQLite writer contention returns a bounded retryable response', async () => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const started = performance.now();
    const response = await fetch(`${base}/api/radio/moments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${second.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ setId: moment.setId, timestampSec: 8 }),
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('retry-after'), '2');
    await response.json();
    assert(performance.now() - started < 900);
  } finally {
    db.exec('ROLLBACK');
  }
  assert.equal((await postJson('/api/radio/moments', {
    setId: moment.setId, timestampSec: 8,
  }, second.token)).status, 201);
});

test('moment history is paginated, heatmap includes older records, and old markers remain reactable', async () => {
  const set = getAvailableSets()[0];
  const fixture = Array.from({ length: MOMENT_PAGE_SIZE + 10 }, (_, i) => ({
    timestampSec: i < 10 ? 5 : 100,
    likesCount: 0,
  }));
  const insert = db.prepare(`
    INSERT INTO waveform_moments (set_id, user_id, callsign, avatar_color, timestamp_sec, reaction_type, created_at)
    VALUES (?, 'u-history', 'History', '#123456', ?, 'heart', ?)
  `);
  db.exec('BEGIN');
  try {
    for (const row of fixture) row.id = Number(insert.run(set.id, row.timestampSec, Date.now()).lastInsertRowid);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const page = await fetchJson(`/api/radio/moments?setId=${set.id}`);
  assert.equal(page.status, 200);
  assert.equal(page.data.moments.length, MOMENT_PAGE_SIZE);
  assert(page.data.moments.every((row) => row.timestampSec === 100));
  const older = await fetchJson(`/api/radio/moments?setId=${set.id}&beforeId=${page.data.nextBeforeId}`);
  assert(older.data.moments.some((row) => row.id === fixture[0].id));
  assert.equal(older.data.nextBeforeId, null);

  const all = db.prepare(`
    SELECT m.timestamp_sec AS timestampSec,
      (SELECT COUNT(*) FROM moment_likes l WHERE l.moment_id = m.id AND l.user_key NOT GLOB 'u-seed-*') AS likesCount
    FROM waveform_moments m WHERE set_id = ? AND user_id NOT GLOB 'u-seed-*'
  `);
  assert.deepEqual(getMomentHeatmap(set.id, set.duration_sec), computeHeatmap(all.all(set.id), set.duration_sec, 60));
  const liked = await postJson(`/api/radio/moments/${fixture[0].id}/react`, {}, second.token);
  assert.equal(liked.status, 200);
  assert.equal(liked.data.moment.id, fixture[0].id);
  assert.equal(liked.data.moment.likesCount, 1);
  assert.deepEqual(liked.data.heatmap, computeHeatmap(all.all(set.id), set.duration_sec, 60));
});

test('sync argument handling preserves spaces, apostrophes and newlines in filenames', () => {
  const location = "/mnt/Radio Cache/DJ's archive";
  const name = "DJ's track\npart 2.m4a";
  const listing = Buffer.from(`Avail\n 12345\n\0${92}\0${name}\0`);
  assert.deepEqual(parseRemoteState(listing), { availBytes: 12345, remoteFiles: new Map([[name, 92]]) });
  assert.equal(execFileSync('/bin/sh', ['-c', `printf %s ${quoteRemoteArg(name)}`], { encoding: 'utf8' }), name);
  validateSyncTarget('radio@edge.example.test', location);
  assert.throws(() => validateSyncTarget('-invalid-host', location));
  assert.throws(() => validateSyncTarget('edge.example.test', '/'));
  assert.throws(() => parseRemoteState(Buffer.from('Avail\n 12345\n\0' + '6\0../track.m4a\0')));
  assert.equal(remoteDeleteCommand(location, [name]), `rm -f -- ${quoteRemoteArg(`${location}/${name}`)}`);
  assert(remoteListCommand(location).includes(quoteRemoteArg(location)));
  assert.equal(quoteRsyncShellArgs(['ssh', '-i', "/key path/key's name"]),
    "'ssh' '-i' '/key path/key''s name'");
});

test('stream GET/HEAD/Range serve sanitized bytes; missing original never falls back', async () => {
  const set = db.prepare('SELECT * FROM sets ORDER BY seq_num LIMIT 1').get();
  const url = `${base}/api/radio/stream-set/${set.id}`;

  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert(head.headers.get('content-disposition').includes('radiotv-live.m4a'));
  assert.equal(head.headers.get('content-type'), 'audio/mp4');
  assert.equal(head.headers.get('cache-control'), 'public, max-age=86400, immutable');
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  assert(head.headers.get('etag'));

  const staleIfRange = await fetch(url, {
    method: 'HEAD',
    headers: { Range: 'bytes=0-99', 'If-Range': '"old-audio"' },
  });
  assert.equal(staleIfRange.status, 200);

  const invalidRangeHead = await fetch(url, {
    method: 'HEAD',
    headers: { Range: 'bytes=-' },
  });
  assert.equal(invalidRangeHead.status, 416);

  const range = await fetch(url, { headers: { Range: 'bytes=0-4095' } });
  assert.equal(range.status, 206);
  const bytes = Buffer.from(await range.arrayBuffer());
  assert.equal(bytes.length, 4096);
  assert(!bytes.includes(Buffer.from('RADIOTV_CANARY')));

  const outOfRange = await fetch(url, { headers: { Range: 'bytes=999999999-' } });
  assert.equal(outOfRange.status, 416);

  const removed = `${set.filepath}.offline`;
  fs.renameSync(set.filepath, removed);
  try {
    assert.equal((await fetch(url)).status, 404);
  } finally {
    fs.renameSync(removed, set.filepath);
  }
});

test('rescan repairs moved paths without changing IDs or social records; missing sets leave rotation', async () => {
  const rows = getAvailableSets();
  const set = rows[0];
  const target = path.join(root, 'moved', path.basename(set.filepath));
  const beforeMoments = db.prepare('SELECT COUNT(*) AS n FROM waveform_moments').get().n;

  fs.renameSync(set.filepath, target);
  await scanAndSyncSets();

  assert.equal(
    db.prepare('SELECT filepath FROM sets WHERE id = ?').get(set.id).filepath,
    target
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sets').get().n, 3);
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM waveform_moments').get().n,
    beforeMoments
  );

  const offlineTarget = `${target}.offline`;
  fs.renameSync(target, offlineTarget);
  try {
    assert(!getAvailableSets().some((item) => item.id === set.id));
    for (const ch of ['ch-main', 'ch-deep', 'ch-afterglow']) {
      assert.notEqual(getCurrentBroadcast(ch).setId, set.id);
    }
  } finally {
    fs.renameSync(offlineTarget, target);
  }
});

test('legacy demo rows survive but are hidden from normal API reads', () => {
  const now = Date.now();
  const set = getAvailableSets()[0];

  db.prepare(
    `INSERT INTO waveform_moments(
      set_id, user_id, callsign, avatar_color, timestamp_sec,
      reaction_type, comment, likes_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(set.id, 'u-seed-test', 'seed_test', '#123456', 1, 'fire', 'demo', 90, now);

  db.prepare(
    `INSERT INTO chat_messages(
      channel_id, user_id, callsign, avatar_color, text,
      set_id, set_code, set_timestamp_sec, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('ch-main', 'u-seed-test', 'seed_test', '#123456', 'demo', set.id, set.code, 1, now);

  assert(!getMomentsForSet(set.id).some((item) => item.userId === 'u-seed-test'));
  assert(!getRecentChatMessages().some((item) => item.userId === 'u-seed-test'));
  assert(
    db.prepare("SELECT COUNT(*) AS n FROM waveform_moments WHERE user_id = 'u-seed-test'").get()
      .n > 0
  );
});

test('changing forged XFF does not reset HTTP login limit', async () => {
  const started = performance.now();
  const statuses = await Promise.all(Array.from({ length: 40 }, async (_, i) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `198.51.100.${i + 1}`,
      },
      body: '{}',
    });
    await res.json();
    return res.status;
  }));
  assert(statuses.every((status) => status === 403 || status === 429));
  assert(statuses.includes(429));
  const admitted = statuses.filter((status) => status === 403).length;
  const refilledTokens = Math.ceil((performance.now() - started) / 1000);
  assert(admitted <= 15 + refilledTokens);
});

test('SEO static crawlability assets and OG image are served with proper MIME types', async () => {
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);
  assert(robots.headers.get('content-type')?.startsWith('text/plain'));
  const robotsText = await robots.text();
  assert(robotsText.includes('Disallow: /api/'));
  assert(robotsText.includes('Sitemap: https://radio.tonivecher.online/sitemap.xml'));

  const sitemap = await fetch(`${base}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert(sitemap.headers.get('content-type')?.startsWith('application/xml'));
  const sitemapXml = await sitemap.text();
  assert(sitemapXml.includes('<loc>https://radio.tonivecher.online/</loc>'));
  assert(sitemapXml.includes('<loc>https://radio.tonivecher.online/?lang=ru</loc>'));
  assert(sitemapXml.includes('hreflang="en"'));
  assert(sitemapXml.includes('hreflang="ru"'));
  assert(sitemapXml.includes('hreflang="x-default"'));

  const llms = await fetch(`${base}/llms.txt`);
  assert.equal(llms.status, 200);
  assert(llms.headers.get('content-type')?.startsWith('text/plain'));
  const llmsText = await llms.text();
  assert(llmsText.includes('ToniVecherRadio'));
  assert(llmsText.includes('Terrace'));
  assert(llmsText.includes('Deep'));
  assert(llmsText.includes('DeepTech'));

  const og = await fetch(`${base}/brand/og-cover.jpg`);
  assert.equal(og.status, 200);
  assert.equal(og.headers.get('content-type'), 'image/jpeg');
  const ogBytes = new Uint8Array(await og.arrayBuffer());
  assert(ogBytes.length > 10_000, `Expected og-cover.jpg > 10KB, got ${ogBytes.length}`);
  // JPEG SOI marker check (0xFF 0xD8)
  assert.equal(ogBytes[0], 0xff);
  assert.equal(ogBytes[1], 0xd8);

  const indexNow = await fetch(`${base}/e84f9b2c71a04d6f8b3e5c1a9d7f204b.txt`);
  assert.equal(indexNow.status, 200);
  assert(indexNow.headers.get('content-type')?.startsWith('text/plain'));
  const indexNowBody = await indexNow.text();
  assert.equal(indexNowBody, 'e84f9b2c71a04d6f8b3e5c1a9d7f204b');
});

test('SSR SEO metadata serves EN default, RU localized HTML, valid JSON-LD, and noindex API headers', async () => {
  const enRes = await fetch(`${base}/`);
  assert.equal(enRes.status, 200);
  assert(enRes.headers.get('content-type')?.startsWith('text/html'));
  assert.equal(enRes.headers.get('x-robots-tag'), null);
  const enHtml = await enRes.text();
  assert(enHtml.includes('<html lang="en"'));
  assert(enHtml.includes('<link rel="canonical" href="https://radio.tonivecher.online/"'));
  assert(enHtml.includes('hreflang="en"'));
  assert(enHtml.includes('hreflang="ru"'));
  assert(enHtml.includes('hreflang="x-default"'));
  assert(enHtml.includes('property="og:image" content="https://radio.tonivecher.online/brand/og-cover.jpg"'));
  assert(enHtml.includes('name="twitter:card" content="summary_large_image"'));

  const ldMatch = enHtml.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  assert(ldMatch, 'Expected JSON-LD script tag in / HTML');
  const ldJson = JSON.parse(ldMatch[1]);
  assert.equal(ldJson['@context'], 'https://schema.org');
  assert(Array.isArray(ldJson['@graph']) && ldJson['@graph'].length >= 4);

  const ruRes = await fetch(`${base}/?lang=ru`);
  assert.equal(ruRes.status, 200);
  assert(ruRes.headers.get('content-type')?.startsWith('text/html'));
  const ruHtml = await ruRes.text();
  assert(ruHtml.includes('<html lang="ru"'));
  assert(ruHtml.includes('<link rel="canonical" href="https://radio.tonivecher.online/?lang=ru"'));
  assert(ruHtml.includes('property="og:locale" content="ru_RU"'));
  assert(ruHtml.includes('Вагон 4:20'));
  assert(ruHtml.includes('Слушай ToniVecherRadio 24/7'));

  const healthRes = await fetch(`${base}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('x-robots-tag'), 'noindex, nofollow');
});
