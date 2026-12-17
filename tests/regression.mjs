import { test } from 'node:test';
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
  RADIOTV_SETS_DIRS: `${root}/sets:${root}/moved`,
  RADIOTV_AUDIO_CACHE: `${root}/cache`,
  RADIOTV_SECRET: 'isolated-regression-test-secret-not-production',
});

const {
  getClientIp,
  checkRateLimit,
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
} = await import('../server/db.mjs');
const { resolvePublicFile } = await import('../server/static.mjs');
const { renderSeoHtml } = await import('../server/seo.mjs');
const {
  sanitizedAudioPath,
  hasFaststartMoovBeforeMdat,
  FFMPEG_BIN,
  FFPROBE_BIN,
} = await import('../server/media.mjs');
const { signNginxSecureLink, buildStreamUrlsForSet } = await import('../server/mediaEdge.mjs');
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
  assert.equal(
    getClientIp({
      socket: { remoteAddress: '127.0.0.1' },
      headers: { 'x-forwarded-for': 'garbage' },
    }),
    '127.0.0.1'
  );
  delete process.env.RADIOTV_TRUSTED_PROXIES;
});

test('account limiter is independent of changing IP', () => {
  for (let i = 0; i < 5; i += 1) {
    assert.equal(checkRateLimit('loginAccount', 'same-account').allowed, true);
  }
  assert.equal(checkRateLimit('loginAccount', 'same-account').allowed, false);
  assert.equal(checkRateLimit('loginAccount', 'another-account').allowed, true);
});

test('static roots, hidden names, traversal and escaping symlinks', () => {
  const dir = path.join(root, 'static-check');
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), 'ok');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'private');
  fs.writeFileSync(path.join(dir, 'public', '.env'), 'private');
  try {
    fs.symlinkSync('../secret.txt', path.join(dir, 'public', 'escape'));
  } catch {
    // Symlink creation may require elevated privileges on some filesystems
  }

  assert.equal(
    resolvePublicFile(dir, '/'),
    path.join(fs.realpathSync(dir), 'dist', 'index.html')
  );
  const blockedUrls = [
    '/secret.txt',
    '/.env',
    '/%2eenv',
    '/../secret.txt',
    '/escape',
    '/src/App.tsx',
    '/package.json',
  ];
  for (const url of blockedUrls) {
    assert.equal(resolvePublicFile(dir, url), null, url);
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

  // Tampering with the trailing HMAC signature forces stateless validation and must fail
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
  assert.equal(verifyChallenge(ch.challengeId, 'definitely-wrong-nonce').ok, false);

  // Valid solution succeeds once and replay is rejected
  assert.equal(verifyChallenge(ch.challengeId, nonce).ok, true);
  assert.equal(verifyChallenge(ch.challengeId, nonce).ok, false);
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
  assert.equal(checkChatSpam('u-spam-1', 'Hello Ether').allowed, true);
  assert.equal(checkChatSpam('u-spam-1', '  hello ether  ').allowed, false);
  assert.equal(checkChatSpam('u-spam-2', 'Hello Ether').allowed, true);
  assert.equal(checkChatSpam('u-spam-1', 'Next track hits').allowed, true);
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

  const pin = hashPin('372918');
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
  let limited = false;
  for (let i = 0; i < 18; i += 1) {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': `198.51.100.${i + 1}`,
      },
      body: '{}',
    });
    if (res.status === 429) {
      limited = true;
    }
    if (limited) {
      assert.equal(res.status, 429);
    }
  }
  assert(limited);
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
  assert(llmsText.includes('Main'));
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

  const ldMatch = enHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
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

test('renderSeoHtml injects validated GA4 + verification tags and rejects malicious IDs', () => {
  const sampleHtml = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');

  const withGaAndVerify = renderSeoHtml(sampleHtml, {
    locale: 'en',
    env: {
      RADIOTV_GA_MEASUREMENT_ID: 'G-TEST12345',
      RADIOTV_GOOGLE_SITE_VERIFICATION: 'google-token-abc_123',
      RADIOTV_YANDEX_VERIFICATION: 'yandex-token-456',
    },
  });
  assert(
    withGaAndVerify.includes('https://www.googletagmanager.com/gtag/js?id=G-TEST12345'),
    'Expected gtag.js script with G-TEST12345'
  );
  assert(
    withGaAndVerify.includes('window.__RADIOTV_CONFIG__={gaMeasurementId:"G-TEST12345"}'),
    'Expected runtime __RADIOTV_CONFIG__ injection'
  );
  assert(
    withGaAndVerify.includes('<meta name="google-site-verification" content="google-token-abc_123" />')
  );
  assert(
    withGaAndVerify.includes('<meta name="yandex-verification" content="yandex-token-456" />')
  );

  const withMalicious = renderSeoHtml(sampleHtml, {
    locale: 'en',
    env: {
      RADIOTV_GTM_ID: 'GTM-123"><script>alert(1)</script>',
      RADIOTV_GA_MEASUREMENT_ID: 'G-123"><script>alert(1)</script>',
      RADIOTV_YANDEX_METRIKA_ID: '12345;alert(1)',
      RADIOTV_CLARITY_ID: 'abc"><script>alert(1)</script>',
      RADIOTV_GOOGLE_SITE_VERIFICATION: 'bad"token><script>',
      RADIOTV_YANDEX_VERIFICATION: 'bad token with spaces',
      RADIOTV_BING_VERIFICATION: 'bad"bing><script>',
    },
  });
  assert(!withMalicious.includes('googletagmanager.com/gtag/js'));
  assert(!withMalicious.includes('googletagmanager.com/gtm.js'));
  assert(!withMalicious.includes('googletagmanager.com/ns.html'));
  assert(!withMalicious.includes('mc.yandex.ru'));
  assert(!withMalicious.includes('clarity.ms/tag'));
  assert(!withMalicious.includes('window.__RADIOTV_CONFIG__'));
  assert(!withMalicious.includes('alert(1)'));
  assert(!withMalicious.includes('google-site-verification'));
  assert(!withMalicious.includes('yandex-verification'));
  assert(!withMalicious.includes('msvalidate.01'));
  assert(!withMalicious.includes('<!--RADIOTV_ANALYTICS_HEAD-->'));
  assert(!withMalicious.includes('<!--RADIOTV_ANALYTICS_BODY-->'));
});

test('renderSeoHtml deduplicates GA4 when GTM is active and injects Metrika, Clarity, and Bing verification', () => {
  const sampleHtml = fs.readFileSync(path.resolve('dist/index.html'), 'utf8');

  const withGtmAndGa = renderSeoHtml(sampleHtml, {
    locale: 'en',
    env: {
      RADIOTV_GTM_ID: 'GTM-TEST123',
      RADIOTV_GA_MEASUREMENT_ID: 'G-TEST12345',
    },
  });
  assert(
    withGtmAndGa.includes('window.__RADIOTV_CONFIG__={gaMeasurementId:"G-TEST12345",gtmId:"GTM-TEST123"}'),
    'Expected both gaMeasurementId and gtmId in __RADIOTV_CONFIG__'
  );
  assert(
    withGtmAndGa.includes("https://www.googletagmanager.com/gtm.js?id="),
    'Expected GTM loader script in head'
  );
  assert(
    withGtmAndGa.includes('"GTM-TEST123"'),
    'Expected GTM container ID in GTM loader'
  );
  assert(
    withGtmAndGa.includes('function gtag(){dataLayer.push(arguments);}'),
    'Expected gtag bridge before GTM snippet'
  );
  assert(
    withGtmAndGa.includes(
      '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-TEST123" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>'
    ),
    'Expected GTM noscript iframe in body'
  );
  assert(
    !withGtmAndGa.includes('googletagmanager.com/gtag/js'),
    'Must not duplicate gtag/js when GTM is active'
  );
  assert(!withGtmAndGa.includes('<!--RADIOTV_ANALYTICS_BODY-->'));

  const withFullExtraStack = renderSeoHtml(sampleHtml, {
    locale: 'ru',
    env: {
      RADIOTV_YANDEX_METRIKA_ID: '12345678',
      RADIOTV_CLARITY_ID: 'abc123def4',
      RADIOTV_BING_VERIFICATION: 'BINGTOKEN123',
    },
  });
  assert(
    withFullExtraStack.includes(
      'window.__RADIOTV_CONFIG__={yandexMetrikaId:"12345678",clarityId:"abc123def4"}'
    ),
    'Expected Metrika and Clarity IDs in __RADIOTV_CONFIG__'
  );
  assert(
    withFullExtraStack.includes('https://mc.yandex.ru/metrika/tag.js'),
    'Expected Yandex Metrika tag.js script'
  );
  assert(
    withFullExtraStack.includes(
      'ym(12345678,"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:true})'
    ),
    'Expected Yandex Metrika init with webvisor:true'
  );
  assert(
    withFullExtraStack.includes(
      '<noscript><div><img src="https://mc.yandex.ru/watch/12345678" style="position:absolute;left:-9999px;" alt="" /></div></noscript>'
    ),
    'Expected Yandex Metrika noscript watch pixel in body'
  );
  assert(
    withFullExtraStack.includes('https://www.clarity.ms/tag/'),
    'Expected Microsoft Clarity loader script'
  );
  assert(
    withFullExtraStack.includes('"abc123def4"'),
    'Expected Clarity project ID in Clarity snippet'
  );
  assert(
    withFullExtraStack.includes('<meta name="msvalidate.01" content="BINGTOKEN123" />'),
    'Expected Bing msvalidate.01 verification tag'
  );
});
