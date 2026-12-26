import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../src/config.mjs';
import { BotDatabase } from '../src/db.mjs';
import {
  TelegramApi,
  escapeHtml,
  truncateHtmlSafe,
  inlineButton,
  replyButton,
  copyTextButton,
  makeCopyableSnapshot,
  setupBotProfile,
} from '../src/telegram.mjs';
import {
  buildMainReplyKeyboard,
  buildApprovalKeyboard,
  buildSummaryKeyboard,
  buildRadioKeyboard,
  buildTrafficKeyboard,
  buildSeoKeyboard,
  buildUxKeyboard,
  buildSettingsKeyboard,
  MENU_LABELS,
} from '../src/keyboards.mjs';
import {
  renderWelcome,
  renderSummaryReport,
  renderRadioLiveReport,
  renderRadioChatReport,
  renderRadioMomentsReport,
  renderTrafficOverview,
  renderGa4FunnelReport,
  renderGa4ChannelsReport,
  renderMetrikaReport,
  renderSeoOverviewReport,
  renderSeoAuditReport,
  renderGscReport,
  renderSearchEnginesReport,
  renderIndexNowReport,
  renderClarityReport,
  renderPageSpeedReport,
  renderSettingsReport,
  renderSourcesReport,
  renderWatchdogAlert,
  renderWatchdogRecovery,
} from '../src/reports.mjs';
import { signGoogleJwt } from '../src/collectors/google.mjs';
import { collectSeoHealth } from '../src/collectors/seoHealth.mjs';
import { collectClarity } from '../src/collectors/clarity.mjs';
import { evaluateWatchdogTransitions, getMoscowClock } from '../src/scheduler.mjs';
import { SeoBratBot } from '../src/bot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BOT_ROOT = path.resolve(__dirname, '..');

function makeTestConfig(overrides = {}) {
  return loadConfig(
    {
      TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
      OWNER_IDS: '100001',
      BOT_DB_PATH: ':memory:',
      PROJECT_NAME: 'TestRadio',
      SITE_URL: 'https://radio.example.invalid',
      RADIO_API_BASE: 'http://127.0.0.1:4321',
      SEO_RU_PATH: '/?lang=ru',
      SEO_JSONLD_REQUIRE_GRAPH: '1',
      GTM_ID: 'GTM-TEST01',
      YANDEX_METRIKA_ID: '100002',
      CLARITY_PROJECT_ID: 'clarity-test',
      EXPECTED_GOOGLE_VERIFICATION: 'google-test',
      EXPECTED_YANDEX_VERIFICATIONS: 'ym-test-one,ym-test-two',
      EXPECTED_BING_VERIFICATION: 'bing-test',
      INDEXNOW_KEY: 'test-indexnow-key',
      ...overrides,
    },
    { loadEnvFile: false }
  );
}

function makeMockApi() {
  const calls = [];
  return {
    calls,
    async sendMessage(chatId, text, extra = {}) {
      calls.push({ method: 'sendMessage', chatId, text, extra });
      return { message_id: calls.length + 100, chat: { id: chatId, type: 'private' }, text };
    },
    async editMessageText(chatId, messageId, text, extra = {}) {
      calls.push({ method: 'editMessageText', chatId, messageId, text, extra });
      return { message_id: messageId, chat: { id: chatId, type: 'private' }, text };
    },
    async deleteMessage(chatId, messageId) {
      calls.push({ method: 'deleteMessage', chatId, messageId });
      return true;
    },
    async answerCallbackQuery(callbackQueryId, opts = {}) {
      calls.push({ method: 'answerCallbackQuery', callbackQueryId, opts });
      return true;
    },
    async sendChatAction(chatId, action) {
      calls.push({ method: 'sendChatAction', chatId, action });
      return true;
    },
    async setMessageReaction(chatId, messageId, emoji) {
      calls.push({ method: 'setMessageReaction', chatId, messageId, emoji });
      return true;
    },
  };
}

function makeStubCollectors() {
  return {
    collectRadioStats: async () => ({
      status: 'ok',
      fetchedAt: Date.now(),
      api: { ok: true, status: 200, ttfbMs: 18, service: 'RADIOTV' },
      channels: [
        {
          id: 'ch-main',
          name: 'Основной',
          listenersCount: 7,
          shortCode: 'TV-042',
          positionFormatted: '18:22',
          durationFormatted: '61:10',
          progress: 0.3,
          nextShortCode: 'TV-043',
        },
      ],
      totalListeners: 7,
      setsTotal: 14,
      db: {
        status: 'ok',
        setsCount: 14,
        users: { total: 42, callsigns: 19, guests: 23, active24h: 8, active7d: 25 },
        chat: {
          total: 112,
          last24h: 6,
          last7d: 31,
          latest: [
            {
              id: 1,
              channel_id: 'ch-main',
              callsign: 'VINYL-777',
              text: 'Бас отличный сегодня!',
              set_code: 'TV-042',
              set_timestamp_sec: 412,
              created_at: Date.now() - 120_000,
            },
          ],
        },
        moments: {
          total: 54,
          last24h: 4,
          last7d: 19,
          reactionsBreakdown: [
            { type: 'fire', count: 24 },
            { type: 'bass', count: 16 },
          ],
          topLiked: [
            {
              id: 9,
              set_id: 'set-42',
              set_code: 'TV-042',
              callsign: 'SELECTOR-101',
              timestamp_sec: 890,
              reaction_type: 'fire',
              comment: 'Переход на 14 минуте космос',
              likes_count: 11,
              created_at: Date.now() - 3600_000,
            },
          ],
        },
      },
    }),
    collectSeoHealth: async () => ({
      status: 'ok',
      fetchedAt: Date.now(),
      siteUrl: 'https://radio.tonivecher.online',
      score: 96,
      ttfbMs: 145,
      homeStatus: 200,
      tls: { status: 'ok', daysRemaining: 62, detail: 'до 2027-02-17 (62 дн.)' },
      checks: [
        { key: 'home_en', label: 'Главная / (EN)', status: 'ok', weight: 12, detail: 'HTTP 200 · 145 мс' },
        { key: 'analytics_tags', label: 'Аналитика', status: 'ok', weight: 12, detail: 'GTM + YM + Clarity' },
        { key: 'tls_cert', label: 'SSL / TLS сертификат', status: 'ok', weight: 10, detail: '62 дн.' },
      ],
      counts: { ok: 12, warn: 1, fail: 0 },
    }),
    pingIndexNow: async () => ({
      status: 'ok',
      urls: ['https://radio.tonivecher.online/', 'https://radio.tonivecher.online/?lang=ru'],
      results: [
        { name: 'Яндекс IndexNow', ok: true, status: 200, detail: 'HTTP 200 (принято)' },
        { name: 'IndexNow Global', ok: true, status: 202, detail: 'HTTP 202 (принято в очередь)' },
      ],
    }),
    collectGa4Realtime: async () => ({
      status: 'ok',
      activeUsers30m: 5,
      eventCount30m: 41,
      topEvents: [{ name: 'radio_play', count: 9 }],
      countries: [{ country: 'Russia', users: 4 }],
    }),
    collectGa4Report: async (_cfg, period) => ({
      status: 'ok',
      period,
      summary: {
        activeUsers: 184,
        sessions: 279,
        engagedSessions: 201,
        engagementRate: 0.72,
        avgSessionDurationSec: 512,
        pageViews: 410,
      },
      funnel: {
        enter_ether: 160,
        radio_play: 128,
        radio_pause: 54,
        channel_switch: 62,
        view_change: 49,
        dsp_toggle: 33,
        dsp_preset_select: 27,
        waveform_moment_drop: 18,
        chat_message_send: 22,
        language_switch: 19,
      },
      countries: [
        { country: 'Russia', users: 110, sessions: 168 },
        { country: 'Germany', users: 24, sessions: 35 },
      ],
      channelGroups: [
        { channel: 'Direct', sessions: 150, users: 98 },
        { channel: 'Organic Search', sessions: 78, users: 54 },
      ],
      customDimensions: {
        channels: [
          { key: 'ch-main', count: 120 },
          { key: 'ch-deep', count: 44 },
        ],
        views: [
          { key: 'deck', count: 140 },
          { key: 'spectrum', count: 65 },
        ],
        presets: [
          { key: 'warm-vinyl', count: 29 },
          { key: 'club-sub', count: 18 },
        ],
      },
    }),
    collectGscReport: async () => ({
      status: 'ok',
      period: '28d',
      totals: { clicks: 89, impressions: 1420, ctr: 0.0626, position: 8.4 },
      topQueries: [
        { query: 'tonivecherradio', clicks: 41, impressions: 120, ctr: 0.34, position: 1.2 },
        { query: 'deep tech radio online', clicks: 15, impressions: 410, ctr: 0.036, position: 9.8 },
      ],
      topPages: [],
      sitemaps: [{ path: 'https://radio.tonivecher.online/sitemap.xml', submitted: 2, errors: 0 }],
    }),
    collectYandexMetrika: async (_cfg, period) => ({
      status: 'ok',
      period,
      summary: { visits: 245, users: 162, bounceRate: 18.4, pageDepth: 1.65, avgDurationSec: 635 },
      sources: [
        { name: 'Прямые заходы', visits: 130, users: 90 },
        { name: 'Поисковые системы', visits: 72, users: 48 },
      ],
      devices: [
        { name: 'ПК', visits: 140 },
        { name: 'Смартфоны', visits: 105 },
      ],
      goals: [{ id: 1, name: 'Старт эфира', reaches: 119 }],
    }),
    collectYandexWebmaster: async () => ({
      status: 'ok',
      sqi: 10,
      searchablePages: 2,
      excludedPages: 0,
      activeProblems: [],
    }),
    collectClarity: async () => ({
      status: 'ok',
      days: 3,
      totalSessions: 94,
      distinctUsers: 71,
      avgScrollDepth: 64,
      frustration: { rageClicks: 2, deadClicks: 4, quickbacks: 3, excessiveScroll: 1 },
      devices: [{ name: 'Desktop', sessions: 56 }, { name: 'Mobile', sessions: 38 }],
      countries: [{ name: 'RU', sessions: 62 }],
      fromCache: true,
    }),
    collectBingWebmaster: async () => ({
      status: 'ok',
      clicks28d: 14,
      impressions28d: 310,
      topQueries: [{ query: 'toni vecher radio', clicks: 8, impressions: 65, position: 2.1 }],
      crawl: { inIndex: 2, crawledPages: 6, crawlErrors: 0 },
      feeds: [],
    }),
    collectPageSpeed: async () => ({
      status: 'ok',
      mobile: {
        status: 'ok',
        scores: { performance: 88, seo: 100, accessibility: 95, bestPractices: 100 },
        vitals: { lcp: '2.1 s', cls: '0.01', fcp: '1.1 s', tbt: '120 ms', ttfb: '180 ms' },
        opportunities: [{ id: 'unused-js', title: 'Reduce unused JavaScript', displayValue: '0.25 s' }],
      },
      desktop: {
        status: 'ok',
        scores: { performance: 98, seo: 100, accessibility: 96, bestPractices: 100 },
        vitals: { lcp: '0.9 s', cls: '0', fcp: '0.5 s', tbt: '10 ms', ttfb: '110 ms' },
        opportunities: [],
      },
      fromCache: false,
    }),
  };
}

// 1. Avatar asset exists and is valid PNG
test('avatar PNG exists and has valid PNG signature', () => {
  const pngPath = path.join(BOT_ROOT, 'assets', 'avatar.png');
  assert.ok(fs.existsSync(pngPath), 'avatar.png must exist');
  const buf = fs.readFileSync(pngPath);
  assert.ok(buf.length > 5000, 'avatar.png should be a real rendered image');
  assert.deepEqual(
    Array.from(buf.subarray(0, 8)),
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    'must start with PNG magic header'
  );
});

// 2. Owner-only allowlist & pending/approve/block workflow
test('owner allowlist, single pending approval card, approve & block flow, owner cannot lock out', async () => {
  const config = makeTestConfig();
  const db = new BotDatabase(':memory:');
  const api = makeMockApi();
  const bot = new SeoBratBot({ config, db, api, collectors: makeStubCollectors() });

  const ownerId = 100001;
  const stranger = { id: 999001, username: 'guest_user', first_name: 'Иван' };

  // Stranger first contact -> polite message + ONE approval card to owner
  await bot.handleUpdate({
    message: { message_id: 1, chat: { id: stranger.id, type: 'private' }, from: stranger, text: '/start' },
  });

  const userRow = db.getUser(stranger.id);
  assert.equal(userRow.role, 'pending');
  assert.equal(userRow.notified, 1);

  const sentToStranger1 = api.calls.filter((c) => c.method === 'sendMessage' && c.chatId === stranger.id);
  const sentToOwner1 = api.calls.filter((c) => c.method === 'sendMessage' && c.chatId === ownerId);
  assert.equal(sentToStranger1.length, 1);
  assert.equal(sentToOwner1.length, 1);

  // Verify approval buttons are green (success) and red (danger)
  const approvalButtons = sentToOwner1[0].extra.reply_markup.inline_keyboard[0];
  assert.equal(approvalButtons[0].style, 'success');
  assert.equal(approvalButtons[0].callback_data, `approve:${stranger.id}`);
  assert.equal(approvalButtons[1].style, 'danger');
  assert.equal(approvalButtons[1].callback_data, `block:${stranger.id}`);

  // Stranger sends repeat message -> NO spam to owner, NO duplicate notice
  api.calls.length = 0;
  await bot.handleUpdate({
    message: { message_id: 2, chat: { id: stranger.id, type: 'private' }, from: stranger, text: 'Ау?' },
  });
  assert.equal(api.calls.filter((c) => c.method === 'sendMessage').length, 0);

  // Owner cannot block themselves
  api.calls.length = 0;
  await bot.handleUpdate({
    callback_query: {
      id: 'cb-self-block',
      from: { id: ownerId },
      data: `block:${ownerId}`,
      message: { message_id: 50, chat: { id: ownerId, type: 'private' } },
    },
  });
  const ownerSelfAccess = await bot.checkAccess({ id: ownerId, first_name: 'Owner' }, ownerId);
  assert.equal(ownerSelfAccess, true);

  // Owner approves stranger -> stranger notified with persistent keyboard
  api.calls.length = 0;
  await bot.handleUpdate({
    callback_query: {
      id: 'cb-approve',
      from: { id: ownerId },
      data: `approve:${stranger.id}`,
      message: { message_id: 102, chat: { id: ownerId, type: 'private' } },
    },
  });
  assert.equal(db.getUser(stranger.id).role, 'approved');
  const welcomeApproved = api.calls.find((c) => c.method === 'sendMessage' && c.chatId === stranger.id);
  assert.ok(welcomeApproved, 'approved user must be notified immediately');
  assert.ok(welcomeApproved.extra.reply_markup.keyboard, 'approved user receives bottom reply keyboard');

  // Now block another user -> silently ignored afterwards
  const spammer = { id: 999002, username: 'bot_spam', first_name: 'Spam' };
  await bot.handleUpdate({
    message: { message_id: 10, chat: { id: spammer.id, type: 'private' }, from: spammer, text: '/start' },
  });
  await bot.handleUpdate({
    callback_query: {
      id: 'cb-block',
      from: { id: ownerId },
      data: `block:${spammer.id}`,
      message: { message_id: 105, chat: { id: ownerId, type: 'private' } },
    },
  });
  assert.equal(db.getUser(spammer.id).role, 'blocked');

  api.calls.length = 0;
  await bot.handleUpdate({
    message: { message_id: 11, chat: { id: spammer.id, type: 'private' }, from: spammer, text: '/report' },
  });
  assert.equal(api.calls.length, 0, 'blocked user must be silently ignored');

  db.close();
});

// 3. Navigation stack push/pop/home & zero dead ends
test('navigation stack push/pop/reset works cleanly through bot callbacks', async () => {
  const config = makeTestConfig();
  const db = new BotDatabase(':memory:');
  const api = makeMockApi();
  const bot = new SeoBratBot({ config, db, api, collectors: makeStubCollectors() });
  const ownerId = 100001;

  db.resetNav(ownerId, 'summary:7d');
  db.pushNav(ownerId, 'seo:overview');
  db.pushNav(ownerId, 'seo:audit');
  assert.deepEqual(db.getNavStack(ownerId), ['summary:7d', 'seo:overview', 'seo:audit']);

  // Trigger nav:back callback
  await bot.handleUpdate({
    callback_query: {
      id: 'cb-back',
      from: { id: ownerId },
      data: 'nav:back',
      message: { message_id: 200, chat: { id: ownerId, type: 'private' } },
    },
  });
  assert.deepEqual(db.getNavStack(ownerId), ['summary:7d', 'seo:overview']);

  // Trigger menu:home callback
  await bot.handleUpdate({
    callback_query: {
      id: 'cb-home',
      from: { id: ownerId },
      data: 'menu:home',
      message: { message_id: 200, chat: { id: ownerId, type: 'private' } },
    },
  });
  assert.deepEqual(db.getNavStack(ownerId), ['summary:7d']);

  // Every nested keyboard has Back + Home + Hide
  const nestedKeyboards = [
    buildRadioKeyboard(config, { tab: 'live' }),
    buildTrafficKeyboard(config, { period: '7d', tab: 'overview' }),
    buildSeoKeyboard(config, { tab: 'overview' }),
    buildUxKeyboard(config, { tab: 'clarity' }),
    buildSettingsKeyboard(db.getSettings(ownerId)),
  ];
  for (const kb of nestedKeyboards) {
    const lastRow = kb.inline_keyboard[kb.inline_keyboard.length - 1];
    const callbacks = lastRow.map((b) => b.callback_data);
    assert.deepEqual(callbacks, ['nav:back', 'menu:home', 'msg:hide']);
    // Nav footer buttons must be neutral (style omitted)
    for (const btn of lastRow) {
      assert.equal('style' in btn, false);
    }
  }

  db.close();
});

// 4. Colored buttons payload generation & graceful API fallback
test('colored buttons set primary/success/danger and omit style for neutral buttons', async () => {
  const replyKb = buildMainReplyKeyboard();
  assert.equal(replyKb.resize_keyboard, true);
  assert.equal(replyKb.is_persistent, true);
  assert.equal(replyKb.keyboard[0][0].text, MENU_LABELS.SUMMARY);
  assert.equal(replyKb.keyboard[0][0].style, 'primary');
  assert.equal(replyKb.keyboard[0][1].text, MENU_LABELS.LIVE);
  assert.equal(replyKb.keyboard[0][1].style, 'success');
  // Settings button is neutral -> no style property
  assert.equal(replyKb.keyboard[2][1].text, MENU_LABELS.SETTINGS);
  assert.equal('style' in replyKb.keyboard[2][1], false);

  const btnPrimary = inlineButton('OK', { callbackData: 'x', style: 'primary' });
  const btnDanger = inlineButton('Block', { callbackData: 'y', style: 'danger' });
  const btnNeutral = inlineButton('Back', { callbackData: 'z' });
  const btnInvalid = replyButton('Test', 'neon-purple');
  assert.equal(btnPrimary.style, 'primary');
  assert.equal(btnDanger.style, 'danger');
  assert.equal('style' in btnNeutral, false);
  assert.equal('style' in btnInvalid, false);

  // Test TelegramApi fallback when style is rejected
  const seenPayloads = [];
  const fakeFetch = async (_url, opts) => {
    const parsed = JSON.parse(opts.body);
    seenPayloads.push(parsed);
    if (seenPayloads.length === 1) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ ok: false, error_code: 400, description: 'Bad Request: BUTTON_STYLE unsupported' }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { message_id: 1 } }),
    };
  };
  const api = new TelegramApi('TEST', { fetchImpl: fakeFetch });
  await api.sendMessage(1, 'hello', { reply_markup: buildApprovalKeyboard(42) });
  assert.equal(seenPayloads.length, 2);
  assert.equal(seenPayloads[0].reply_markup.inline_keyboard[0][0].style, 'success');
  assert.equal('style' in seenPayloads[1].reply_markup.inline_keyboard[0][0], false);
});

// 5. CopyTextButton length guard (0 < len <= 256)
test('CopyTextButton enforces strict 1..256 length guard', () => {
  assert.equal(copyTextButton('Copy', ''), null);
  assert.equal(copyTextButton('Copy', '   '), null);
  assert.equal(copyTextButton('Copy', 'a'.repeat(257)), null);

  const maxValid = copyTextButton('Copy', 'a'.repeat(256));
  assert.ok(maxValid);
  assert.equal(maxValid.copy_text.text.length, 256);

  const trimmed = makeCopyableSnapshot('x'.repeat(400), 256);
  assert.ok(trimmed.length <= 256);
  assert.ok(copyTextButton('Copy', trimmed) !== null);
});

// 6. HTML escaping & safe truncation
test('escapeHtml and truncateHtmlSafe preserve valid HTML and strip invisible unicode', () => {
  const dirty = 'Hello\u200B <script>"&"\u202Eworld\uFEFF';
  const escaped = escapeHtml(dirty);
  assert.equal(escaped, 'Hello &lt;script&gt;&quot;&amp;&quot;world');
  assert.equal(/[\u200B\u202E\uFEFF]/.test(escaped), false);

  const longHtml = `<b>Заголовок</b>\n<blockquote>${'Очень длинный текст '.repeat(250)}</blockquote>`;
  const truncated = truncateHtmlSafe(longHtml, 400);
  assert.ok(truncated.length <= 420);
  assert.ok(truncated.endsWith('</blockquote>'), 'must close open blockquote tag');
  assert.equal((truncated.match(/<blockquote>/g) || []).length, 1);
  assert.equal((truncated.match(/<\/blockquote>/g) || []).length, 1);
});

// 7. Google Service Account RS256 JWT generation & cryptographic verification
test('signGoogleJwt generates cryptographically valid RS256 JWT', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const nowSec = 1760000000;
  const jwt = signGoogleJwt(
    {
      client_email: 'seobrat@test-project.iam.gserviceaccount.com',
      private_key: privateKey,
    },
    ['https://www.googleapis.com/auth/analytics.readonly'],
    nowSec
  );

  const parts = jwt.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.equal(header.alg, 'RS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.iss, 'seobrat@test-project.iam.gserviceaccount.com');
  assert.equal(payload.iat, nowSec);
  assert.equal(payload.exp, nowSec + 3600);

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signature = Buffer.from(parts[2], 'base64url');
  assert.equal(verifier.verify(publicKey, signature), true);
});

// 8. Report rendering in both live & business tones with full AND partial/missing data
test('all reports render cleanly in live and business tones with full and missing APIs', async () => {
  const config = makeTestConfig();
  const stubs = makeStubCollectors();
  const radio = await stubs.collectRadioStats();
  const seo = await stubs.collectSeoHealth();
  const ga4 = await stubs.collectGa4Report(config, '7d');
  const ga4Realtime = await stubs.collectGa4Realtime();
  const metrika = await stubs.collectYandexMetrika(config, '7d');
  const gsc = await stubs.collectGscReport();
  const yandexWm = await stubs.collectYandexWebmaster();
  const clarity = await stubs.collectClarity();
  const bing = await stubs.collectBingWebmaster();
  const psi = await stubs.collectPageSpeed();
  const indexnow = await stubs.pingIndexNow();

  const missing = { status: 'not_configured', reason: 'не задан ключ' };
  const broken = { status: 'error', reason: 'HTTP 503' };

  for (const tone of ['live', 'business']) {
    const outputs = [
      renderWelcome({ tone, firstName: 'Тони' }),
      renderSummaryReport({ period: '7d', tone, radio, seo, ga4, ga4Realtime, metrika, gsc, yandexWm }).html,
      renderSummaryReport({
        period: '1d',
        tone,
        radio: { status: 'error', api: { error: 'ECONNREFUSED' } },
        seo,
        ga4: missing,
        ga4Realtime: missing,
        metrika: broken,
        gsc: missing,
        yandexWm: missing,
      }).html,
      renderRadioLiveReport({ radio, tone }),
      renderRadioChatReport({ radio, tone }),
      renderRadioMomentsReport({ radio, tone }),
      renderTrafficOverview({ period: '7d', tone, ga4, ga4Realtime, metrika }),
      renderTrafficOverview({ period: '30d', tone, ga4: missing, ga4Realtime: missing, metrika: broken }),
      renderGa4FunnelReport({ period: '7d', tone, ga4 }),
      renderGa4ChannelsReport({ period: '7d', ga4 }),
      renderMetrikaReport({ period: '7d', metrika }),
      renderSeoOverviewReport({ seo, gsc, yandexWm, bing, tone }).html,
      renderSeoAuditReport({ seo, tone }).html,
      renderGscReport({ gsc }),
      renderSearchEnginesReport({ yandexWm, bing }),
      renderIndexNowReport({ result: indexnow, tone }),
      renderClarityReport({ clarity, tone }),
      renderClarityReport({ clarity: missing, tone }),
      renderPageSpeedReport({ psi, tone }),
      renderPageSpeedReport({ psi: broken, tone }),
      renderSettingsReport({
        settings: { tone, digest_enabled: 1, digest_hour_msk: 9, digest_minute_msk: 30, weekly_enabled: 1, alerts_enabled: 1 },
        tone,
      }),
      renderSourcesReport(config),
      renderWatchdogAlert({ checkLabel: 'Сайт', detail: 'HTTP 502', tone }),
      renderWatchdogRecovery({ checkLabel: 'Сайт', detail: 'HTTP 200' }),
    ];

    for (const html of outputs) {
      assert.ok(typeof html === 'string' && html.length > 20);
      assert.equal(html.includes('undefined'), false, `Found undefined in: ${html}`);
      assert.equal(html.includes('NaN'), false, `Found NaN in: ${html}`);
      assert.equal(/[«»]/.test(html), false, `Found guillemets in: ${html}`);
      assert.equal(/маякуй|маякни/i.test(html), false, `Found forbidden word in: ${html}`);
    }
  }

  // Summary snapshot is guaranteed <= 256 chars and attaches CopyTextButton
  const summary = renderSummaryReport({ period: '7d', tone: 'live', radio, seo, ga4, ga4Realtime, metrika, gsc, yandexWm });
  assert.ok(summary.snapshotText.length > 0 && summary.snapshotText.length <= 256);
  const summaryKb = buildSummaryKeyboard(config, { period: '7d', snapshotText: summary.snapshotText });
  const hasCopy = summaryKb.inline_keyboard.flat().some((b) => b.copy_text?.text === summary.snapshotText);
  assert.equal(hasCopy, true);
});

// 9. Watchdog alert debounce & recovery transitions
test('watchdog alerts on ok->fail, debounces for 6h, and sends recovery on fail->ok', () => {
  const db = new BotDatabase(':memory:');
  const t0 = 1_760_000_000_000;

  const deliver = (checks, time) => {
    const events = evaluateWatchdogTransitions(db, checks, time);
    for (const event of events) db.setWatchdogState(event.nextState);
    return events;
  };

  // Initial ok -> no events
  const ev0 = deliver(
    [{ key: 'site_home', label: 'Сайт', ok: true, detail: 'HTTP 200' }],
    t0
  );
  assert.equal(ev0.length, 0);

  // Transition ok -> fail -> immediate alert
  const ev1 = deliver(
    [{ key: 'site_home', label: 'Сайт', ok: false, detail: 'HTTP 502' }],
    t0 + 60_000
  );
  assert.equal(ev1.length, 1);
  assert.equal(ev1[0].type, 'alert');

  // Still failing 1 hour later -> suppressed
  const ev2 = deliver(
    [{ key: 'site_home', label: 'Сайт', ok: false, detail: 'HTTP 502' }],
    t0 + 60_000 + 3600_000
  );
  assert.equal(ev2.length, 0);

  // Still failing after 6h + 1m -> reminder alert fires
  const ev3 = deliver(
    [{ key: 'site_home', label: 'Сайт', ok: false, detail: 'HTTP 502' }],
    t0 + 60_000 + 6 * 3600_000 + 60_000
  );
  assert.equal(ev3.length, 1);
  assert.equal(ev3[0].type, 'alert');

  // Recovered fail -> ok -> recovery notification
  const ev4 = deliver(
    [{ key: 'site_home', label: 'Сайт', ok: true, detail: 'HTTP 200' }],
    t0 + 60_000 + 7 * 3600_000
  );
  assert.equal(ev4.length, 1);
  assert.equal(ev4[0].type, 'recovery');

  // Verify Moscow clock helper produces valid fields
  const msk = getMoscowClock(Date.UTC(2026, 11, 21, 6, 30, 0)); // Mon 09:30 MSK
  assert.equal(msk.hour, 9);
  assert.equal(msk.minute, 30);
  assert.equal(msk.weekday, 'Mon');

  db.close();
});

// 10. SEO Health collector + Clarity 4h SQLite cache + setupBotProfile smoke
test('SEO health check detects all tags & Clarity honors 4-hour SQLite cache', async () => {
  const config = makeTestConfig({ CLARITY_API_TOKEN: 'clarity-secret-token' });
  const db = new BotDatabase(':memory:');

  const enHtml = `<!doctype html><html lang="en"><head>
    <link rel="canonical" href="https://radio.example.invalid/" />
    <link rel="alternate" hreflang="en" href="https://radio.example.invalid/" />
    <link rel="alternate" hreflang="ru" href="https://radio.example.invalid/?lang=ru" />
    <link rel="alternate" hreflang="x-default" href="https://radio.example.invalid/" />
    <meta property="og:image" content="https://radio.example.invalid/brand/og-cover.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="google-site-verification" content="${config.expectedGoogleVerification}" />
    <meta name="yandex-verification" content="ym-test-one" />
    <meta name="yandex-verification" content="ym-test-two" />
    <meta name="msvalidate.01" content="${config.expectedBingVerification}" />
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"RadioStation","name":"TestRadio"}]}</script>
    <script>/* ${config.gtmId} ${config.yandexMetrikaId} ${config.clarityProjectId} */</script>
  </head><body></body></html>`;

  const ruHtml = `<!doctype html><html lang="ru"><head>
    <link rel="canonical" href="https://radio.example.invalid/?lang=ru" />
    <meta property="og:locale" content="ru_RU" />
  </head><body></body></html>`;

  const mockSeoFetch = async (url) => {
    const mk = (status, text = '', headers = {}) => new Response(text, { status, headers });
    if (url === 'https://radio.example.invalid/') return mk(200, enHtml);
    if (url === 'https://radio.example.invalid/?lang=ru') return mk(200, ruHtml);
    if (url.endsWith('/robots.txt')) return mk(200, 'User-agent: *\nSitemap: https://radio.example.invalid/sitemap.xml');
    if (url.endsWith('/sitemap.xml')) return mk(200, '<urlset><url><loc>https://radio.example.invalid/</loc></url></urlset>');
    if (url.endsWith('/llms.txt')) return mk(200, 'TestRadio 24/7 deep-tech and deep house live online radio station.');
    if (url.endsWith('/brand/og-cover.jpg')) return mk(200, '', { 'content-type': 'image/jpeg', 'content-length': '84200' });
    if (url.endsWith(`/${config.indexNowKey}.txt`)) return mk(200, config.indexNowKey);
    if (url.endsWith('/api/health')) return mk(200, '{"ok":true}', { 'x-robots-tag': 'noindex, nofollow' });
    if (url.includes('googletagmanager.com/gtm.js')) return mk(200, '');
    return mk(404, '');
  };

  const seoRes = await collectSeoHealth(config, {
    fetchImpl: mockSeoFetch,
    tlsChecker: async () => ({ status: 'ok', daysRemaining: 75, detail: '75 дн.' }),
  });
  assert.equal(seoRes.score, 100, `Expected 100 score, got ${seoRes.score}: ${JSON.stringify(seoRes.checks)}`);
  assert.equal(seoRes.counts.fail, 0);

  // Clarity 4h cache check
  let clarityCalls = 0;
  const mockClarityFetch = async () => {
    clarityCalls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => [
        { metricName: 'Traffic', information: [{ totalSessionCount: '50', distantUserCount: '38' }] },
        { metricName: 'ScrollDepth', information: [{ averageScrollDepth: '71' }] },
        { metricName: 'RageClickCount', information: [{ subTotal: '1' }] },
        { metricName: 'DeadClickCount', information: [{ subTotal: '2' }] },
      ],
    };
  };

  const c1 = await collectClarity(config, db, { fetchImpl: mockClarityFetch });
  const c2 = await collectClarity(config, db, { fetchImpl: mockClarityFetch });
  assert.equal(clarityCalls, 1, 'second Clarity call must hit 4h SQLite cache');
  assert.equal(c1.totalSessions, 50);
  assert.equal(c2.fromCache, true);

  // setupBotProfile calls all 5 native Telegram profile endpoints
  const setupMethods = [];
  const fakeSetupApi = {
    setMyCommands: async () => setupMethods.push('setMyCommands'),
    setChatMenuButton: async () => setupMethods.push('setChatMenuButton'),
    setMyDescription: async () => setupMethods.push('setMyDescription'),
    setMyShortDescription: async () => setupMethods.push('setMyShortDescription'),
    setMyProfilePhoto: async () => setupMethods.push('setMyProfilePhoto'),
  };
  const setupRes = await setupBotProfile(fakeSetupApi, config.avatarPath);
  assert.deepEqual(setupMethods, [
    'setMyCommands',
    'setChatMenuButton',
    'setMyDescription',
    'setMyShortDescription',
    'setMyProfilePhoto',
  ]);
  assert.equal(setupRes.avatar, true);

  db.close();
});
