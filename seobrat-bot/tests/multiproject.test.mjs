import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.mjs';
import { BotDatabase } from '../src/db.mjs';
import { SeoBratBot } from '../src/bot.mjs';
import { BotScheduler } from '../src/scheduler.mjs';
import { collectSeoHealth } from '../src/collectors/seoHealth.mjs';
import { collectGa4Report, getGoogleAccessToken } from '../src/collectors/google.mjs';
import {
  collectProductStats,
  collectProductUsers,
  collectProductPayments,
  collectProductSheetUnlocks,
  computeSrmCheck,
} from '../src/collectors/product.mjs';
import {
  collectYandexDirect,
  collectDirectSearchQueries,
  parseDirectReportTsv,
  parseDirectSearchQueryTsv,
  setDirectCampaignAction,
  updateDirectCampaignWeeklyBudget,
} from '../src/collectors/direct.mjs';
import { collectYandexMetrika } from '../src/collectors/yandex.mjs';
import { pollTelegram } from '../src/polling.mjs';
import { TelegramApi, TelegramError } from '../src/telegram.mjs';
import { extractSitemapUrls, pingIndexNow } from '../src/collectors/indexnow.mjs';
import { renderIndexNowReport, renderMetrikaReport, renderDirectSearchQueriesReport } from '../src/reports.mjs';
import { buildExternalLinks, buildSummaryKeyboard, MENU_LABELS } from '../src/keyboards.mjs';

globalThis.fetch = () => { throw new Error('Tests require an injected fetch'); };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, '..', 'src');

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'seobrat-multi-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

test('src/ contains zero hardcoded production domains, project brands, or bot handles', () => {
  const forbidden = [
    /tonivecher/i,
    /radiotv/i,
    /toniminus/i,
    /seobratkabot/i,
    /og-cover\.jpg/i,
    /127\.0\.0\.1:4321/,
  ];
  for (const file of listJsFiles(SRC_ROOT)) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      assert.equal(
        pattern.test(content),
        false,
        `Forbidden hardcoded pattern ${pattern} found in ${path.relative(SRC_ROOT, file)}`
      );
    }
  }
});

test('multi-project config loads from PROJECTS_CONFIG_PATH, resolves *Env secrets, and switches projects cleanly', async (t) => {
  const dir = temp(t);
  const cfgPath = join(dir, 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [
      {
        id: 'radio',
        name: 'Radio One',
        shortName: 'Radio',
        icon: '📻',
        siteUrl: 'https://radio.example.invalid',
        radioApiBaseEnv: 'RADIO_API_BASE',
        ga4PropertyId: '111111111',
        gscSiteUrl: 'https://radio.example.invalid/',
        gtmId: 'GTM-AAA111',
        yandexMetrikaId: '222222',
        yandexOauthTokenEnv: 'YM_TOKEN',
      },
      {
        id: 'web',
        name: 'Web App Two',
        shortName: 'WebApp',
        icon: '🎵',
        siteUrl: 'https://app.example.invalid',
        ga4PropertyId: '571685157',
        gaMeasurementId: 'G-9QDTZET7RR',
        gtmId: 'GTM-5SFJPKLL',
        gscSiteUrl: 'sc-domain:app.example.invalid',
        analyticsMode: 'gtag',
        funnelEvents: [
          { key: 'file_uploaded', label: 'Загружен файл' },
          { key: 'purchase', label: 'Покупка' },
          { key: 'job_started', label: 'Запуск задачи' },
        ],
        funnelConversion: { from: 'file_uploaded', to: 'purchase', label: 'Файл → Покупка', minFrom: 5, minRate: 0.1 },
        customDimensions: [
          { key: 'tool_id', dimension: 'customEvent:tool_id', title: 'Инструменты (tool_id)' },
          { key: 'method', dimension: 'customEvent:method', title: 'Способы оплаты (method)' },
        ],
        seo: {
          defaultLocale: 'ru',
          alternateLocales: [],
          healthPath: '/api/health',
          requireApiNoindex: false,
          requireLlmsTxt: false,
          googleDnsVerification: 'dns-verif-token',
        },
      },
    ],
  }));

  const config = loadConfig({
    OWNER_IDS: '100001',
    TELEGRAM_BOT_TOKEN: 'synthetic-token',
    PROJECTS_CONFIG_PATH: cfgPath,
    RADIO_API_BASE: 'http://127.0.0.1:4321',
    YM_TOKEN: 'secret-ym-token',
  }, { loadEnvFile: false });

  assert.equal(config.projects.length, 2);
  assert.equal(config.projects[0].hasRadio, true);
  assert.equal(config.projects[0].yandexOauthToken, 'secret-ym-token');
  assert.equal(config.projects[1].hasRadio, false);
  assert.equal(config.projects[1].ga4PropertyId, '571685157');
  assert.equal(config.projects[1].gscSiteUrl, 'sc-domain:app.example.invalid');

  // External links omit unconfigured providers on web project
  const webLinks = buildExternalLinks(config.projects[1]);
  assert.match(webLinks.ga4, /p571685157/);
  assert.match(webLinks.gsc, /sc-domain%3Aapp\.example\.invalid/);
  assert.equal(webLinks.metrika, null);
  assert.equal(webLinks.clarity, null);
  assert.equal(webLinks.bing, null);

  // Summary keyboard has project switcher and replaces Radio Live button with Sources on non-radio project
  const webKb = buildSummaryKeyboard(config.projects[1], { period: '7d', projects: config.projects });
  assert.deepEqual(
    webKb.inline_keyboard[0].map((b) => b.callback_data),
    ['project:set:radio', 'project:set:web']
  );
  assert.equal(webKb.inline_keyboard.flat().some((b) => b.callback_data === 'radio:live'), false);

  // Switch active project via callback
  const db = new BotDatabase(':memory:');
  const sent = [];
  const api = {
    async sendMessage(chatId, text, extra) { sent.push({ method: 'send', chatId, text, extra }); return { message_id: 1 }; },
    async editMessageText(chatId, msgId, text, extra) { sent.push({ method: 'edit', chatId, text, extra }); return { message_id: msgId }; },
    async answerCallbackQuery() { return true; },
    async sendChatAction() { return true; },
    async setMessageReaction() { return true; },
  };
  const seenProjects = [];
  const bot = new SeoBratBot({
    config, db, api, username: 'seobrat_test',
    collectors: {
      collectRadioStats: async (proj) => { seenProjects.push(`radio:${proj.id}`); return { status: 'ok', totalListeners: 1, channels: [], setsTotal: 1 }; },
      collectSeoHealth: async (proj) => { seenProjects.push(`seo:${proj.id}`); return { status: 'ok', siteUrl: proj.siteUrl, score: 100, ttfbMs: 50, counts: { ok: 8, warn: 0, fail: 0 }, checks: [] }; },
      collectGa4Report: async (proj) => { seenProjects.push(`ga4:${proj.id}`); return { status: 'ok', summary: { activeUsers: 12, sessions: 15, engagedSessions: 10, engagementRate: 0.66, avgSessionDurationSec: 90, pageViews: 30 }, funnel: { file_uploaded: 8, purchase: 2, job_started: 5 }, customDimensions: { tool_id: [{ key: 'stems', count: 5 }] } }; },
      collectGa4Realtime: async () => ({ status: 'ok', activeUsers30m: 2, eventCount30m: 9 }),
      collectGscReport: async () => ({ status: 'ok', totals: { clicks: 3, impressions: 40, ctr: 0.075, position: 6.2 }, topQueries: [], sitemaps: [] }),
      collectYandexMetrika: async () => ({ status: 'not_configured', reason: 'no key' }),
      collectYandexWebmaster: async () => ({ status: 'not_configured', reason: 'no key' }),
    },
  });

  await bot.handleUpdate({
    callback_query: {
      id: 'cb-switch',
      from: { id: 100001 },
      data: 'project:set:web',
      message: { message_id: 77, chat: { id: 100001, type: 'private' } },
    },
  });

  assert.equal(db.getSettings(100001).active_project, 'web');
  assert.ok(seenProjects.includes('seo:web'));
  assert.ok(seenProjects.includes('ga4:web'));
  assert.equal(seenProjects.includes('radio:web'), false);
  assert.match(sent.at(-1).text, /Web App Two/);
  assert.doesNotMatch(sent.at(-1).text, /Эфир сейчас/);

  // GA4 funnel and custom dimensions render TONIMINUS-style events
  const funnelScreen = await bot.buildScreen('traffic:ga4:7d', 100001);
  assert.match(funnelScreen.html, /Загружен файл: <b>8<\/b>/);
  assert.match(funnelScreen.html, /Покупка: <b>2<\/b>/);
  assert.match(funnelScreen.html, /Файл → Покупка.*25%/);

  const dimsScreen = await bot.buildScreen('traffic:channels:7d', 100001);
  assert.match(dimsScreen.html, /Инструменты \(tool_id\)/);
  assert.match(dimsScreen.html, /stems.*5/);

  db.close();
});

test('collectSeoHealth scores 100 on single-locale direct gtag.js site with WebApplication JSON-LD and DNS TXT verification', async () => {
  const site = 'https://app.example.invalid';
  const project = loadConfig({
    OWNER_IDS: '101',
    SITE_URL: site,
    GA_MEASUREMENT_ID: 'G-9QDTZET7RR',
    ANALYTICS_MODE: 'gtag',
    GOOGLE_DNS_VERIFICATION: 'vvqljCWhZGoLsGCSYHELlUD1IeYSfEzFwl1YEjytdLU',
    SEO_REQUIRE_LLMS_TXT: '0',
    SEO_REQUIRE_API_NOINDEX: '0',
  }, { loadEnvFile: false });

  const html = `<!doctype html><html lang="ru"><head>
    <link rel="canonical" href="${site}" />
    <meta property="og:image" content="${site}/icon-512.png" />
    <meta name="twitter:card" content="summary" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebApplication","name":"App"}</script>
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-9QDTZET7RR"></script>
  </head><body></body></html>`;

  const res = await collectSeoHealth(project, {
    fetchImpl: async (url) => {
      if (url === `${site}/`) return new Response(html, { status: 200 });
      if (url === `${site}/icon-512.png`) return new Response('', { status: 200, headers: { 'content-type': 'image/png', 'content-length': '12000' } });
      if (url === `${site}/robots.txt`) return new Response(`User-agent: *\nSitemap: ${site}/sitemap.xml`, { status: 200 });
      if (url === `${site}/sitemap.xml`) return new Response(`<urlset><url><loc>${site}</loc></url></urlset>`, { status: 200 });
      if (url === `${site}/api/health`) return new Response('{"ok":true}', { status: 200 });
      if (url === 'https://www.googletagmanager.com/gtag/js?id=G-9QDTZET7RR') return new Response('', { status: 200 });
      return new Response('', { status: 404 });
    },
    tlsChecker: async () => ({ status: 'ok', daysRemaining: 80, detail: '80 дн.' }),
  });

  assert.equal(res.score, 100, JSON.stringify(res.checks));
  assert.equal(res.counts.fail, 0);
});

test('Google OAuth2 refresh token works alongside dynamic GA4 funnel and custom dimensions', async () => {
  const project = {
    ga4PropertyId: '571685157',
    googleOauthClientId: 'cid',
    googleOauthClientSecret: 'csec',
    googleOauthRefreshToken: 'rtok',
    funnelEvents: [{ key: 'file_uploaded', label: 'Upload' }, { key: 'purchase', label: 'Purchase' }],
    customDimensions: [{ key: 'tool_id', dimension: 'customEvent:tool_id', title: 'Tools' }],
  };
  const gaBodies = [];
  const fetchImpl = async (url, opts) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(opts.body);
      assert.equal(form.get('grant_type'), 'refresh_token');
      return Response.json({ access_token: 'oauth-tok-1', expires_in: 3600 });
    }
    const body = JSON.parse(opts.body);
    gaBodies.push(body);
    if (body.dimensions?.[0]?.name === 'customEvent:tool_id') {
      return Response.json({ rows: [{ dimensionValues: [{ value: 'stems' }], metricValues: [{ value: '14' }] }] });
    }
    if (body.dimensions?.[0]?.name === 'eventName') {
      return Response.json({
        rows: [
          { dimensionValues: [{ value: 'file_uploaded' }], metricValues: [{ value: '20' }] },
          { dimensionValues: [{ value: 'purchase' }], metricValues: [{ value: '4' }] },
        ],
      });
    }
    return Response.json({ rows: [{ metricValues: [{ value: '30' }, { value: '40' }, { value: '25' }, { value: '0.62' }, { value: '120' }, { value: '80' }] }] });
  };

  const auth = await getGoogleAccessToken(project, { fetchImpl });
  assert.equal(auth.status, 'ok');
  const report = await collectGa4Report(project, '7d', { fetchImpl });
  assert.equal(report.status, 'ok');
  assert.equal(report.funnel.file_uploaded, 20);
  assert.equal(report.funnel.purchase, 4);
  assert.deepEqual(report.customDimensions.tool_id, [{ key: 'stems', count: 14 }]);
  assert.ok(gaBodies.some((b) => b.dimensions?.[0]?.name === 'customEvent:tool_id'));

  // Fresh GA4 property returns 200 with kind="analyticsData#runReport" and no rows/metricHeaders
  const emptyReport = await collectGa4Report(project, '1d', {
    fetchImpl: async (url) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return Response.json({ access_token: 'oauth-tok-2', expires_in: 3600 });
      }
      return Response.json({ metadata: { currencyCode: 'USD' }, kind: 'analyticsData#runReport' });
    },
  });
  assert.equal(emptyReport.status, 'ok');
  assert.equal(emptyReport.summary.activeUsers, 0);
  assert.equal(emptyReport.funnel.file_uploaded, 0);
});

test('multi-project watchdog monitors all projects independently without radio checks on web projects', async (t) => {
  const dir = temp(t);
  const cfgPath = join(dir, 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [
      { id: 'radio', name: 'Radio One', siteUrl: 'https://radio.example.invalid', radioApiBase: 'http://127.0.0.1:4321' },
      { id: 'web', name: 'Web App', siteUrl: 'https://app.example.invalid', seo: { healthPath: '/api/health', requireApiNoindex: false } },
    ],
  }));
  const config = loadConfig({ OWNER_IDS: '100001', PROJECTS_CONFIG_PATH: cfgPath }, { loadEnvFile: false });
  const db = new BotDatabase(':memory:');
  const sent = [];
  const scheduler = new BotScheduler({
    config, db,
    api: { async sendMessage(chatId, text) { sent.push({ chatId, text }); } },
    sendDigestForChat: async () => true,
    collectors: {
      collectSeoHealth: async (proj) => ({
        checks: [
          { key: 'home_en', status: proj.id === 'web' ? 'fail' : 'ok', detail: proj.id === 'web' ? 'HTTP 502' : 'HTTP 200' },
        ],
      }),
      collectRadioStats: async (proj) => {
        assert.equal(proj.id, 'radio');
        return { status: 'ok', api: { ttfbMs: 10 }, channelsAvailable: true };
      },
    },
  });

  const events = await scheduler.runWatchdog(1_760_000_000_000);
  assert.equal(events.length, 1);
  assert.equal(events[0].key, 'web:site_home');
  assert.match(sent[0].text, /Web App/);
  assert.match(sent[0].text, /app\.example\.invalid/);
  db.close();
});

test('collectProductStats reads health, A/B stats with SRM, and SQLite excluding mock payments', async (t) => {
  const dir = temp(t);
  const dbPath = join(dir, 'product.db');
  const nowSec = Math.floor(Date.now() / 1000);
  const pdb = new DatabaseSync(dbPath);
  pdb.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, access_status TEXT, created_at REAL, last_seen_at REAL, ab_topup_variant TEXT);
    CREATE TABLE jobs (token TEXT PRIMARY KEY, tool_id TEXT, status TEXT, created_at REAL);
    CREATE TABLE platega_payments (id INTEGER PRIMARY KEY, user_id INTEGER, provider_mode TEXT, amount_kopeks INTEGER, status TEXT, is_paid INTEGER, paid_at REAL, created_at REAL);
    INSERT INTO users VALUES (1, 'approved', ${nowSec - 100}, ${nowSec - 50}, 'A'), (2, 'pending', ${nowSec - 200}, ${nowSec - 100}, 'B');
    INSERT INTO jobs VALUES ('j1', 'stems', 'done', ${nowSec - 120}), ('j2', 'stems', 'failed', ${nowSec - 60});
    INSERT INTO platega_payments VALUES
      (1, 1, '2328', 500000, 'CONFIRMED', 1, ${nowSec - 90}, ${nowSec - 100}),
      (2, 2, 'mock', 999900, 'CONFIRMED', 1, ${nowSec - 90}, ${nowSec - 100}),
      (3, 2, 'platega', 300000, 'PENDING', 0, NULL, ${nowSec - 30});
  `);
  pdb.close();

  const project = {
    name: 'Studio',
    hasProduct: true,
    productApiBase: 'http://127.0.0.1:8710',
    productInternalSecret: 'synthetic-secret',
    productDbPath: dbPath,
  };
  const res = await collectProductStats(project, {
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/api/health')) {
        return Response.json({
          ok: true, service: 'STUDIO', worker_alive: true, queue_paused: false,
          queued_count: 1, running_count: 2, tools_count: 31,
          payment_provider_mode: '2328', access_control_mode: 'open',
        });
      }
      assert.equal(opts.headers['X-Internal-Secret'], 'synthetic-secret');
      return Response.json({
        enabled: true,
        experiment_id: 'topup_anchor_v1',
        variants: {
          A: { users: 50, invoices_total: 20, paid_count: 10, paid_users: 8, revenue_kopeks: 3000000, avg_deposit_kopeks: 300000 },
          B: { users: 50, invoices_total: 18, paid_count: 9, paid_users: 9, revenue_kopeks: 4500000, avg_deposit_kopeks: 500000 },
        },
      });
    },
  });

  assert.equal(res.status, 'ok');
  assert.equal(res.workerAlive, true);
  assert.equal(res.queuedCount, 1);
  assert.equal(res.db.users.total, 2);
  assert.equal(res.db.jobs.last24h, 2);
  assert.equal(res.db.jobs.failed24h, 1);
  assert.equal(res.db.payments.paid24h, 1);
  assert.equal(res.db.payments.revenue24hRub, 5000);
  assert.equal(res.db.payments.pendingCount, 1);
  assert.equal(res.abTest.status, 'ok');
  assert.equal(res.abTest.variants.B.revenueRub, 45000);
  assert.equal(res.abTest.srm.warning, false);
  assert.equal(computeSrmCheck(80, 20).warning, true);
});

test('collectYandexDirect fetches campaigns, balance, and TSV report with cache and safe errors', async () => {
  const db = new BotDatabase(':memory:');
  try {
    const tsv = 'CampaignId\tCampaignName\tImpressions\tClicks\tCtr\tAvgCpc\tCost\tConversions\n718048995\tSearch\t1000\t50\t5.00\t20.00\t1000.00\t4\n';
    assert.equal(parseDirectReportTsv(tsv).length, 1);
    let calls = 0;
    const project = {
      yandexDirectLogin: 'test-login',
      yandexDirectToken: 'synthetic-direct-token',
      yandexDirectCampaignIds: [718048995],
    };
    const fetchImpl = async (url, opts) => {
      calls++;
      assert.equal(opts.redirect, 'error');
      if (url.includes('/v501/campaigns')) {
        return Response.json({
          result: {
            Campaigns: [{
              Id: 718048995, Name: 'Search', State: 'ON', Status: 'ACCEPTED',
              Currency: 'RUB', DailyBudget: { Amount: 500000000 },
            }],
          },
        });
      }
      if (url.includes('/live/v4/json/')) {
        return Response.json({ data: { Accounts: [{ Amount: '8000', Currency: 'RUB' }] } });
      }
      return new Response(tsv, { status: 200 });
    };

    const r1 = await collectYandexDirect(project, '7d', { db, fetchImpl });
    assert.equal(r1.status, 'ok');
    assert.equal(r1.account.balance, 8000);
    assert.equal(r1.totals.clicks, 50);
    assert.equal(r1.totals.cost, 1000);
    assert.equal(r1.totals.cpa, 250);
    assert.equal(r1.campaigns[0].dailyBudget, 500);

    const r2 = await collectYandexDirect(project, '7d', { db, fetchImpl });
    assert.equal(r2.fromCache, true);
    assert.equal(calls, 3);
  } finally {
    db.close();
  }
});

test('bot routes /studio, /direct, product:ab and watchdog alerts on dead worker or low Direct balance', async (t) => {
  const dir = temp(t);
  const cfgPath = join(dir, 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [{
      id: 'app',
      name: 'Studio App',
      shortName: 'Studio',
      siteUrl: 'https://app.example.invalid',
      productApiBase: 'http://127.0.0.1:8710',
      yandexDirectLogin: 'login-1',
      yandexDirectToken: 'tok-1',
      yandexDirectLowBalanceRub: 1500,
    }],
  }));
  const config = loadConfig({ OWNER_IDS: '100001', PROJECTS_CONFIG_PATH: cfgPath }, { loadEnvFile: false });
  const db = new BotDatabase(':memory:');
  const sent = [];
  const api = {
    async sendMessage(chatId, text, extra) { sent.push({ chatId, text, extra }); return { message_id: sent.length }; },
    async editMessageText(chatId, msgId, text, extra) { sent.push({ chatId, text, extra }); return { message_id: msgId }; },
    async answerCallbackQuery() { return true; },
    async sendChatAction() { return true; },
    async setMessageReaction() { return true; },
  };
  const collectors = {
    collectProductStats: async () => ({
      status: 'ok', api: { ok: true, ttfbMs: 9 }, workerAlive: false, queuePaused: false,
      queuedCount: 3, runningCount: 0, toolsCount: 31, paymentProviderMode: '2328', accessControlMode: 'open',
      abTest: {
        status: 'ok', enabled: true, experimentId: 'topup_anchor_v1',
        variants: {
          A: { users: 30, invoicesTotal: 10, paidCount: 5, paidUsers: 5, revenueRub: 15000, avgDepositRub: 3000, arpuRub: 500, userConversionRate: 5 / 30, invoiceConversionRate: 0.5 },
          B: { users: 30, invoicesTotal: 8, paidCount: 4, paidUsers: 4, revenueRub: 20000, avgDepositRub: 5000, arpuRub: 667, userConversionRate: 4 / 30, invoiceConversionRate: 0.5 },
        },
        srm: { ready: true, total: 60, ratioA: 0.5, chiSquare: 0, warning: false },
      },
      db: { status: 'not_configured', reason: 'test' },
    }),
    collectYandexDirect: async () => ({
      status: 'ok', period: '7d', login: 'login-1',
      account: { available: true, balance: 900, currency: 'RUB', pausedByDayBudget: false },
      reportAvailable: true,
      totals: { impressions: 500, clicks: 25, ctr: 5, avgCpc: 18, cost: 450, conversions: 2, cpa: 225 },
      campaigns: [{ id: 1, name: 'Search', state: 'ON', status: 'ACCEPTED', clicks: 25, cost: 450, conversions: 2 }],
    }),
    collectSeoHealth: async () => ({ status: 'ok', score: 100, ttfbMs: 20, counts: { ok: 1, warn: 0, fail: 0 }, checks: [{ key: 'home_en', status: 'ok', detail: 'HTTP 200' }] }),
  };

  const bot = new SeoBratBot({ config, db, api, collectors });
  await bot.handleUpdate({ message: { message_id: 1, chat: { id: 100001, type: 'private' }, from: { id: 100001 }, text: MENU_LABELS.LIVE } });
  assert.match(sent.at(-1).text, /Статус студии/);
  assert.match(sent.at(-1).text, /остановлен/);

  const abScreen = await bot.buildScreen('product:ab', 100001);
  assert.match(abScreen.html, /topup_anchor_v1/);
  assert.match(abScreen.html, /20 000 ₽/);

  const directScreen = await bot.buildScreen('traffic:direct:7d', 100001);
  assert.match(directScreen.html, /Яндекс Директ/);
  assert.match(directScreen.html, /900 RUB/);

  const scheduler = new BotScheduler({ config, db, api, sendDigestForChat: async () => true, collectors });
  const events = await scheduler.runWatchdog(1_760_000_000_000);
  const keys = events.map((e) => e.key).sort();
  assert.deepEqual(keys, ['direct_balance', 'product_worker']);
  db.close();
});

test('collectSeoHealth supports bilingual xDefaultLocale and partially deferred analytics providers', async () => {
  const site = 'https://app.example.invalid';
  const tmpDir = mkdtempSync(join(tmpdir(), 'seobrat-seo-'));
  const cfgPath = join(tmpDir, 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [{
      id: 'bilingual',
      name: 'Bilingual App',
      siteUrl: site,
      gaMeasurementId: 'G-EXAMPLE999',
      yandexMetrikaId: '123456789',
      clarityProjectId: 'abc123def',
      analyticsMode: 'gtag',
      indexNowKey: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
      seo: {
        defaultLocale: 'ru',
        xDefaultLocale: 'en',
        alternateLocales: [{ lang: 'en', path: '/en', ogLocale: 'en_US' }],
        deferredAnalyticsProviders: ['ga4', 'clarity'],
        ogImagePath: '/og-image.png',
        expectedTwitterCards: ['summary_large_image'],
        jsonLdRequireGraph: false,
        healthPath: '/api/health',
        requireApiNoindex: false,
        requireLlmsTxt: true,
        requireIndexNow: true,
        googleDnsVerification: 'dns-tok',
      },
    }],
  }));
  const config = loadConfig({ OWNER_IDS: '101', PROJECTS_CONFIG_PATH: cfgPath }, { loadEnvFile: false });
  const project = config.projects[0];
  rmSync(tmpDir, { recursive: true, force: true });

  const ruHtml = `<!doctype html><html lang="ru"><head>
    <link rel="canonical" href="${site}" />
    <link rel="alternate" hreflang="ru" href="${site}" />
    <link rel="alternate" hreflang="en" href="${site}/en" />
    <link rel="alternate" hreflang="x-default" href="${site}/en" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:image" content="${site}/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">{"@type":"WebApplication","name":"App"}</script>
    <script src="https://mc.yandex.ru/metrika/tag.js?id=123456789"></script>
    <script>window.__GA4__ = "G-EXAMPLE999"; window.__CLARITY__ = "abc123def";</script>
  </head><body></body></html>`;
  const enHtml = `<!doctype html><html lang="en"><head>
    <link rel="canonical" href="${site}/en" />
    <meta property="og:locale" content="en_US" />
  </head><body></body></html>`;

  const makeFetch = (homeBody) => async (url) => {
    if (url === `${site}/`) return new Response(homeBody, { status: 200 });
    if (url === `${site}/en`) return new Response(enHtml, { status: 200 });
    if (url === `${site}/og-image.png`) return new Response('', { status: 200, headers: { 'content-type': 'image/png', 'content-length': '2048' } });
    if (url === `${site}/robots.txt`) return new Response(`User-agent: *\nSitemap: ${site}/sitemap.xml`, { status: 200 });
    if (url === `${site}/sitemap.xml`) return new Response(`<urlset><url><loc>${site}</loc></url></urlset>`, { status: 200 });
    if (url === `${site}/llms.txt`) return new Response('Detailed AI description for the application exceeding forty chars.', { status: 200 });
    if (url === `${site}/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6.txt`) return new Response('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', { status: 200 });
    if (url === `${site}/api/health`) return new Response('{"ok":true}', { status: 200 });
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const okRes = await collectSeoHealth(project, {
    fetchImpl: makeFetch(ruHtml),
    tlsChecker: async () => ({ status: 'ok', daysRemaining: 80, detail: '80 дн.' }),
  });
  assert.equal(okRes.score, 100, JSON.stringify(okRes.checks));
  assert.equal(okRes.checks.filter((c) => c.key === 'home_en').length, 1);
  assert.ok(okRes.checks.some((c) => c.key === 'home_alt_en' && c.status === 'ok'));

  const prematureHtml = ruHtml.replace('</head>', '<script src="https://www.googletagmanager.com/gtag/js?id=G-EXAMPLE999"></script></head>');
  const badRes = await collectSeoHealth(project, {
    fetchImpl: makeFetch(prematureHtml),
    tlsChecker: async () => ({ status: 'ok', daysRemaining: 80, detail: '80 дн.' }),
  });
  const analyticsChk = badRes.checks.find((c) => c.key === 'analytics_tags');
  assert.equal(analyticsChk.status, 'warn');
  assert.match(analyticsChk.detail, /ранний запуск gtag\/js/);
});

test('product collector surfaces activeProviders, midiEngine, byProvider, and sheetUnlocks; Direct surfaces MODERATION and reserved funds', async (t) => {
  const dir = temp(t);
  const dbPath = join(dir, 'product-v2.db');
  const nowSec = Math.floor(Date.now() / 1000);
  const pdb = new DatabaseSync(dbPath);
  pdb.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, access_status TEXT, created_at REAL, last_seen_at REAL);
    CREATE TABLE jobs (token TEXT PRIMARY KEY, tool_id TEXT, status TEXT, created_at REAL);
    CREATE TABLE platega_payments (id INTEGER PRIMARY KEY, user_id INTEGER, provider_mode TEXT, amount_kopeks INTEGER, status TEXT, is_paid INTEGER, paid_at REAL, created_at REAL);
    CREATE TABLE sheet_unlocks (id INTEGER PRIMARY KEY, user_id INTEGER, feature TEXT, price_kopeks INTEGER, created_at REAL);
    INSERT INTO users VALUES (1, 'approved', ${nowSec - 10}, ${nowSec - 5});
    INSERT INTO jobs VALUES ('j1', 'audio_to_sheet', 'done', ${nowSec - 10});
    INSERT INTO platega_payments VALUES
      (1, 1, 'platega', 11000, 'CONFIRMED', 1, ${nowSec - 5}, ${nowSec - 10}),
      (2, 1, 'rollypay', 2000, 'PENDING', 0, NULL, ${nowSec - 10}),
      (3, 1, 'mock', 99000, 'CONFIRMED', 1, ${nowSec - 5}, ${nowSec - 10});
    INSERT INTO sheet_unlocks VALUES (1, 1, 'pdf_unlock', 39000, ${nowSec - 5});
  `);
  pdb.close();

  const prodRes = await collectProductStats(
    { name: 'App', productApiBase: 'http://127.0.0.1:8710', productDbPath: dbPath },
    {
      fetchImpl: async () => Response.json({
        ok: true, service: 'APP', worker_alive: true, queue_paused: false,
        queued_count: 0, running_count: 0, tools_count: 44, midi_engine: 'onnx',
        payment_provider_mode: 'platega', active_providers: ['platega', 'rollypay', '2328'],
        access_control_mode: 'open',
      }),
    }
  );
  assert.equal(prodRes.midiEngine, 'onnx');
  assert.deepEqual(prodRes.activeProviders, ['platega', 'rollypay', '2328']);
  assert.equal(prodRes.db.payments.byProvider.length, 2);
  assert.equal(prodRes.db.sheetUnlocks.total, 1);
  assert.equal(prodRes.db.sheetUnlocks.revenueTotalRub, 390);

  const directRes = await collectYandexDirect(
    { yandexDirectLogin: 'acct', yandexDirectToken: 'tok', yandexDirectCampaignIds: [718048995] },
    '7d',
    {
      fetchImpl: async (url) => {
        if (url.includes('/v501/campaigns')) {
          return Response.json({
            result: {
              Campaigns: [{
                Id: 718048995, Name: 'Top-10', State: 'ON', Status: 'MODERATION',
                StatusClarification: 'Нет активных объявлений', Currency: 'RUB',
                DailyBudget: { Amount: 142857143 },
              }],
            },
          });
        }
        if (url.includes('/live/v4/json/')) {
          return Response.json({ data: { Accounts: [{ Amount: '8000', AmountAvailableForTransfer: '7700', Currency: 'RUB' }] } });
        }
        return new Response('CampaignId\tCampaignName\tImpressions\tClicks\tCtr\tAvgCpc\tCost\tConversions\n', { status: 200 });
      },
    }
  );
  assert.equal(directRes.account.availableBalance, 7700);
  assert.equal(directRes.account.reservedAmount, 300);
  assert.equal(directRes.campaigns[0].statusClarification, 'Нет активных объявлений');

  const db = new BotDatabase(':memory:');
  const cfg = loadConfig({
    OWNER_IDS: '100001',
    SITE_URL: 'https://app.example.invalid',
    YANDEX_OAUTH_TOKEN: 'tok',
  }, { loadEnvFile: false });
  const bot = new SeoBratBot({
    config: cfg,
    db,
    api: {},
    collectors: {
      collectProductStats: async () => prodRes,
      collectYandexDirect: async () => directRes,
    },
  });
  const directHtml = (await bot.buildScreen('traffic:direct:7d', 100001, {
    project: { ...cfg.projects[0], hasDirect: true, yandexDirectLogin: 'acct', yandexDirectToken: 'tok' },
  })).html;
  assert.match(directHtml, /резерв: <b>300<\/b>/);
  assert.match(directHtml, /Нет активных объявлений/);
  assert.match(directHtml, /MODERATION/);
  const studioHtml = (await bot.buildScreen('product:status', 100001, {
    project: { ...cfg.projects[0], hasProduct: true },
  })).html;
  assert.match(studioHtml, /platega, rollypay, 2328/);
  assert.match(studioHtml, /onnx/);
  assert.match(studioHtml, /Разблокировки нот/);
  db.close();
});

test('pingIndexNow loads same-origin URLs from sitemap with fallback and report truncates long lists', async () => {
  const site = 'https://app.example.invalid';
  const xml = `<urlset>
    <url><loc>${site}</loc></url>
    <url><loc>${site}/en</loc></url>
    <url><loc>https://evil.example.invalid/bad</loc></url>
  </urlset>`;
  assert.deepEqual(extractSitemapUrls(xml, site), [`${site}/`, `${site}/en`]);

  const posted = [];
  const res = await pingIndexNow(
    {
      siteUrl: site,
      indexNowKey: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
      indexNowSitemapUrl: `${site}/sitemap.xml`,
      indexNowUrls: [`${site}/fallback`],
    },
    {
      fetchImpl: async (url, opts) => {
        if (url === `${site}/sitemap.xml`) return new Response(xml, { status: 200 });
        posted.push({ url, body: JSON.parse(opts.body) });
        return new Response('', { status: 202 });
      },
    }
  );
  assert.equal(res.status, 'ok');
  assert.equal(posted.length, 2);
  assert.deepEqual(posted[0].body.urlList, [`${site}/`, `${site}/en`]);

  const manyUrls = Array.from({ length: 70 }, (_, i) => `${site}/p${i}`);
  const report = renderIndexNowReport({
    project: { name: 'App' },
    result: { status: 'ok', urls: manyUrls, results: [{ name: 'Yandex', ok: true, detail: 'HTTP 202' }] },
  });
  assert.match(report, /Отправленные URL \(70\)/);
  assert.match(report, /и ещё 50 URL/);
});

test('new-user watcher baselines silently on first run, alerts owners on new users, and batches spikes', async () => {
  const cfgPath = join(mkdtempSync(join(tmpdir(), 'seobrat-users-')), 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [{
      id: 'studio',
      name: 'Studio',
      siteUrl: 'https://app.example.invalid',
      productApiBase: 'http://127.0.0.1:8710',
      productInternalSecret: 'sec',
      notifyNewUsers: true,
    }],
  }));
  const config = loadConfig({ OWNER_IDS: '100001', PROJECTS_CONFIG_PATH: cfgPath }, { loadEnvFile: false });
  rmSync(path.dirname(cfgPath), { recursive: true, force: true });

  const usersResp = await collectProductUsers(config.projects[0], {
    fetchImpl: async (url, opts) => {
      assert.match(url, /\/api\/internal\/admin\/users\?page=0&per_page=50$/);
      assert.equal(opts.headers['X-Internal-Secret'], 'sec');
      return Response.json({
        items: [
          { id: 15, telegram_id: 90015, first_name: 'Alice', username: 'alice', access_status: 'approved', created_at: 1798650000 },
        ],
      });
    },
  });
  assert.equal(usersResp.status, 'ok');
  assert.equal(usersResp.source, 'api');
  assert.equal(usersResp.users[0].id, 15);

  const db = new BotDatabase(':memory:');
  const sent = [];
  let userList = [
    { id: 15, externalId: '90015', firstName: 'Alice', username: 'alice', accessStatus: 'approved', createdAtMs: 1798650000000 },
  ];
  const scheduler = new BotScheduler({
    config, db,
    api: { async sendMessage(chatId, text, extra) { sent.push({ chatId, text, extra }); } },
    sendDigestForChat: async () => true,
    collectors: {
      collectProductUsers: async () => ({ status: 'ok', source: 'api', users: userList }),
    },
  });

  // First run sets cursor silently
  assert.equal((await scheduler.checkNewUsers()).length, 0);
  assert.equal(sent.length, 0);
  assert.equal(db.getState('product_last_user_id:studio'), '15');

  // Single new user triggers alert
  userList = [
    ...userList,
    { id: 16, externalId: '90016', firstName: 'Bob', username: 'bob', accessStatus: 'approved', createdAtMs: 1798651000000 },
  ];
  assert.equal((await scheduler.checkNewUsers()).length, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Новый пользователь/);
  assert.match(sent[0].text, /Bob/);
  assert.match(sent[0].text, /@bob/);
  assert.equal(db.getState('product_last_user_id:studio'), '16');

  // Repeat poll sends nothing
  assert.equal((await scheduler.checkNewUsers()).length, 0);
  assert.equal(sent.length, 1);

  // Spike of 6 users sends one batch alert
  userList = Array.from({ length: 6 }, (_, i) => ({
    id: 17 + i, externalId: String(90017 + i), firstName: `U${i}`, username: '', accessStatus: 'approved', createdAtMs: 1798652000000,
  }));
  assert.equal((await scheduler.checkNewUsers()).length, 6);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /Новые пользователи \(6\)/);
  assert.equal(db.getState('product_last_user_id:studio'), '22');
  db.close();
});

test('Direct campaign control validates owner, uses one-shot nonce confirmation, preserves BiddingStrategy, and clears cache', async () => {
  const actPayloads = [];
  const resSuspend = await setDirectCampaignAction(
    { yandexDirectLogin: 'acct', yandexDirectToken: 'tok' },
    718048995,
    'suspend',
    {
      fetchImpl: async (_url, opts) => {
        actPayloads.push(JSON.parse(opts.body));
        return Response.json({ result: { SuspendResults: [{ Id: 718048995 }] } });
      },
    }
  );
  assert.equal(resSuspend.ok, true);
  assert.deepEqual(actPayloads[0], { method: 'suspend', params: { SelectionCriteria: { Ids: [718048995] } } });

  const badAction = await setDirectCampaignAction({ yandexDirectLogin: 'acct', yandexDirectToken: 'tok' }, 1, 'delete');
  assert.equal(badAction.ok, false);

  const budgetBodies = [];
  const resBudget = await updateDirectCampaignWeeklyBudget(
    { yandexDirectLogin: 'acct', yandexDirectToken: 'tok' },
    718049726,
    2500,
    {
      fetchImpl: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        budgetBodies.push(body);
        if (body.method === 'get') {
          return Response.json({
            result: {
              Campaigns: [{
                Id: 718049726,
                Type: 'UNIFIED_CAMPAIGN',
                UnifiedCampaign: {
                  BiddingStrategy: {
                    Search: { BiddingStrategyType: 'SERVING_OFF' },
                    Network: {
                      BiddingStrategyType: 'WB_MAXIMUM_CLICKS',
                      WbMaximumClicks: { WeeklySpendLimit: 1500000000, BudgetType: 'WEEKLY_BUDGET', BidCeiling: 20000000 },
                    },
                  },
                },
              }],
            },
          });
        }
        return Response.json({ result: { UpdateResults: [{ Id: 718049726 }] } });
      },
    }
  );
  assert.equal(resBudget.ok, true);
  assert.equal(budgetBodies[1].method, 'update');
  const updatedNet = budgetBodies[1].params.Campaigns[0].UnifiedCampaign.BiddingStrategy.Network.WbMaximumClicks;
  assert.equal(updatedNet.WeeklySpendLimit, 2500000000);
  assert.equal(updatedNet.BidCeiling, 20000000);
  assert.equal(updatedNet.BudgetType, 'WEEKLY_BUDGET');

  // Bot flow: owner confirmation + non-owner blocked + cache invalidated
  const cfgPath = join(mkdtempSync(join(tmpdir(), 'seobrat-dc-')), 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [{
      id: 'app',
      name: 'App',
      siteUrl: 'https://app.example.invalid',
      yandexDirectLogin: 'acct',
      yandexDirectToken: 'tok',
      yandexDirectCampaignIds: [718048995],
    }],
  }));
  const config = loadConfig({ OWNER_IDS: '100001', PROJECTS_CONFIG_PATH: cfgPath }, { loadEnvFile: false });
  rmSync(path.dirname(cfgPath), { recursive: true, force: true });

  const db = new BotDatabase(':memory:');
  db.upsertUser({ userId: 200002, role: 'approved', notified: 1 });
  db.setCache('ydirect:acct:718048995:v3:7d', { cached: true }, 600);

  const edits = [];
  const answers = [];
  const executed = [];
  const api = {
    async sendMessage(chatId, text, extra) { edits.push({ chatId, text, extra }); return { message_id: 1 }; },
    async editMessageText(chatId, msgId, text, extra) { edits.push({ chatId, msgId, text, extra }); return { message_id: msgId }; },
    async answerCallbackQuery(_id, opts) { answers.push(opts || {}); return true; },
    async sendChatAction() { return true; },
    async setMessageReaction() { return true; },
  };
  const campaignObj = {
    id: 718048995, name: 'Search Top', state: 'ON', status: 'ACCEPTED',
    statusClarification: 'Активна', strategyType: 'HIGHEST_POSITION',
    budgetPlacement: 'Search', budgetStrategyKey: 'HighestPosition',
    weeklyBudgetRub: 1000, dailyBudget: 143, bidCeilingRub: null,
    impressions: 10, clicks: 1, cost: 20, conversions: 0,
  };
  const bot = new SeoBratBot({
    config, db, api,
    collectors: {
      collectYandexDirect: async () => ({
        status: 'ok', login: 'acct', account: { available: true, balance: 8000, availableBalance: 7700, reservedAmount: 300, currency: 'RUB' },
        campaigns: [campaignObj],
      }),
      setDirectCampaignAction: async (_p, cid, act) => { executed.push([cid, act]); return { ok: true, id: cid, errors: [], warnings: [] }; },
      updateDirectCampaignWeeklyBudget: async (_p, cid, amt) => { executed.push([cid, `budget:${amt}`]); return { ok: true, id: cid, errors: [], warnings: [] }; },
    },
  });

  // Non-owner blocked
  await bot.handleUpdate({
    callback_query: { id: 'c1', from: { id: 200002 }, data: 'dm:p:718048995:s', message: { message_id: 5, chat: { id: 200002, type: 'private' } } },
  });
  assert.equal(executed.length, 0);
  assert.match(answers.at(-1).text, /только владелец/);

  // Owner requests pause -> gets confirmation nonce -> confirms -> executed once -> replay rejected
  await bot.handleUpdate({
    callback_query: { id: 'c2', from: { id: 100001 }, data: 'dm:p:718048995:s', message: { message_id: 5, chat: { id: 100001, type: 'private' } } },
  });
  assert.equal(executed.length, 0);
  const confirmCb = edits.at(-1).extra.reply_markup.inline_keyboard[0][0].callback_data;
  assert.match(confirmCb, /^dm:ok:[0-9a-f]{24}$/);
  assert.ok(Buffer.byteLength(confirmCb) <= 64);

  await bot.handleUpdate({
    callback_query: { id: 'c3', from: { id: 100001 }, data: confirmCb, message: { message_id: 5, chat: { id: 100001, type: 'private' } } },
  });
  assert.deepEqual(executed, [[718048995, 'suspend']]);
  assert.equal(db.getCache('ydirect:acct:718048995:v3:7d'), null);

  await bot.handleUpdate({
    callback_query: { id: 'c4', from: { id: 100001 }, data: confirmCb, message: { message_id: 5, chat: { id: 100001, type: 'private' } } },
  });
  assert.equal(executed.length, 1);
  assert.match(answers.at(-1).text, /устарело/);

  // TelegramApi extracts safe network causeCode without leaking secret/url
  const tg = new TelegramApi('secret-tok', {
    fetchImpl: async () => {
      const e = new TypeError('fetch failed https://api.telegram.org/botsecret-tok/getUpdates');
      e.cause = { code: 'ECONNRESET' };
      throw e;
    },
  });
  await assert.rejects(tg.getUpdates(), (err) => err.kind === 'network' && err.causeCode === 'ECONNRESET' && !err.message.includes('secret-tok'));
  db.close();
});

test('Direct moderate falls back to ads.moderate on DRAFT ads and search queries report parses & caches TSV', async () => {
  const calls = [];
  const modRes = await setDirectCampaignAction(
    { yandexDirectLogin: 'acct', yandexDirectToken: 'tok' },
    718113322,
    'moderate',
    {
      fetchImpl: async (url, opts) => {
        const body = JSON.parse(opts.body);
        calls.push({ url, method: body.method, body });
        if (url.endsWith('/ads') && body.method === 'get') {
          return Response.json({
            result: {
              Ads: [
                { Id: 101, Status: 'DRAFT', State: 'OFF' },
                { Id: 102, Status: 'DRAFT', State: 'OFF' },
                { Id: 103, Status: 'ACCEPTED', State: 'ON' },
              ],
            },
          });
        }
        if (url.endsWith('/ads') && body.method === 'moderate') {
          return Response.json({
            result: { ModerateResults: [{ Id: 101 }, { Id: 102 }] },
          });
        }
        return Response.json({ result: { ModerateResults: [{ Id: 718113322 }] } });
      },
    }
  );
  assert.equal(modRes.ok, true);
  assert.equal(modRes.moderatedAds, 2);
  assert.deepEqual(calls[1].body.params.SelectionCriteria.Ids, [101, 102]);

  const sqTsv = 'Query\tImpressions\tClicks\tCtr\tAvgCpc\tCost\tConversions\tBounceRate\n' +
    'убрать голос онлайн\t20\t3\t15.0\t20.0\t60.00\t0\t12.5\n' +
    'разделить трек на стемы\t50\t8\t16.0\t19.8\t158.40\t1\t25.0\n';
  assert.equal(parseDirectSearchQueryTsv(sqTsv).length, 2);
  const db = new BotDatabase(':memory:');
  const sq = await collectDirectSearchQueries(
    { yandexDirectLogin: 'acct', yandexDirectToken: 'tok' },
    718048995,
    '7d',
    {
      db,
      fetchImpl: async () => new Response(sqTsv, { status: 200 }),
    }
  );
  assert.equal(sq.status, 'ok');
  assert.equal(sq.queries[0].query, 'разделить трек на стемы');
  assert.equal(sq.totals.cost, 218.4);
  const sqCached = await collectDirectSearchQueries(
    { yandexDirectLogin: 'acct', yandexDirectToken: 'tok' },
    718048995,
    '7d',
    { db, fetchImpl: async () => { throw new Error('should use cache'); } }
  );
  assert.equal(sqCached.fromCache, true);
  const sqHtml = renderDirectSearchQueriesReport({ project: { name: 'App' }, campaignId: 718048995, period: '7d', data: sq });
  assert.match(sqHtml, /разделить трек на стемы/);
  assert.match(sqHtml, /158\.40 ₽/);
  db.close();
});

test('payment and sheet-unlock alerts baseline silently and alert owners; Metrika splits Ad vs Direct bounce; polling quiets transient drops', async (t) => {
  const dir = temp(t);
  const dbPath = join(dir, 'events.db');
  const pdb = new DatabaseSync(dbPath);
  pdb.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, telegram_id INTEGER, username TEXT, first_name TEXT, email TEXT);
    CREATE TABLE platega_payments (id INTEGER PRIMARY KEY, user_id INTEGER, provider_mode TEXT, amount_kopeks INTEGER, is_paid INTEGER, paid_at REAL, created_at REAL);
    CREATE TABLE sheet_unlocks (id INTEGER PRIMARY KEY, user_id INTEGER, feature TEXT, instrument TEXT, price_kopeks INTEGER, created_at REAL);
    INSERT INTO users VALUES (18, 90018, 'musician', 'Ivan', 'ivan@example.invalid');
    INSERT INTO platega_payments VALUES (7, 18, 'rollypay', 11000, 1, 1798666884, 1798666840), (8, 18, 'mock', 99000, 1, 1798666884, 1798666840);
    INSERT INTO sheet_unlocks VALUES (2, 18, 'all_inclusive', 'piano', 119000, 1798675320);
  `);
  pdb.close();

  const payRes = await collectProductPayments(
    { productApiBase: 'http://127.0.0.1:8710', productInternalSecret: 'sec', productDbPath: dbPath },
    {
      fetchImpl: async () => Response.json({
        items: [
          { id: 7, user_id: 18, provider_mode: 'rollypay', amount_kopeks: 11000, bonus_kopeks: 0, is_paid: true, user_username: 'musician', user_email: 'ivan@example.invalid', paid_at: 1798666884 },
          { id: 8, user_id: 18, provider_mode: 'mock', amount_kopeks: 99000, is_paid: true, paid_at: 1798666884 },
        ],
      }),
    }
  );
  assert.equal(payRes.payments.length, 1);
  assert.equal(payRes.payments[0].amountRub, 110);
  assert.equal(payRes.payments[0].emailMasked, 'iv***@example.invalid');

  const unlockRes = collectProductSheetUnlocks({ productDbPath: dbPath });
  assert.equal(unlockRes.unlocks.length, 1);
  assert.equal(unlockRes.unlocks[0].priceRub, 1190);

  const cfgPath = join(dir, 'projects.json');
  writeFileSync(cfgPath, JSON.stringify({
    projects: [{
      id: 'studio', name: 'Studio', siteUrl: 'https://app.example.invalid',
      productApiBase: 'http://127.0.0.1:8710', productDbPath: dbPath, notifyNewPayments: true,
    }],
  }));
  const config = loadConfig({ OWNER_IDS: '100001', PROJECTS_CONFIG_PATH: cfgPath }, { loadEnvFile: false });
  const db = new BotDatabase(':memory:');
  const sent = [];
  let pays = payRes.payments;
  let unlocks = unlockRes.unlocks;
  const scheduler = new BotScheduler({
    config, db,
    api: { async sendMessage(chatId, text) { sent.push({ chatId, text }); } },
    sendDigestForChat: async () => true,
    collectors: {
      collectProductPayments: async () => ({ status: 'ok', payments: pays }),
      collectProductSheetUnlocks: async () => ({ status: 'ok', unlocks }),
    },
  });
  assert.equal((await scheduler.checkNewUsers()).length, 0);
  assert.equal(sent.length, 0);
  pays = [...pays, { id: 9, userId: 18, username: 'musician', provider: 'platega', amountRub: 590, bonusRub: 0, paidAtMs: 1798676000000 }];
  unlocks = [...unlocks, { id: 3, userId: 18, username: 'musician', feature: 'pdf_only', instrument: 'sax', priceRub: 390, createdAtMs: 1798676100000 }];
  const sentEv = await scheduler.checkNewUsers();
  assert.equal(sentEv.length, 2);
  assert.match(sent[0].text, /\+590 ₽/);
  assert.match(sent[1].text, /pdf_only/);
  assert.match(sent[1].text, /390 ₽/);

  // Metrika source bounce rates split Ad vs Direct cleanly
  const ym = await collectYandexMetrika(
    { yandexOauthToken: 'tok', yandexMetrikaId: '115846263' },
    '7d',
    {
      fetchImpl: async (url) => {
        if (url.includes('lastsignTrafficSource')) {
          return Response.json({
            data: [
              { dimensions: [{ id: 'direct', name: 'Direct traffic' }], metrics: [166, 139, 54, 261] },
              { dimensions: [{ id: 'ad', name: 'Ad traffic' }], metrics: [26, 15, 23, 121] },
            ],
          });
        }
        if (url.includes('/goals')) return Response.json({ goals: [] });
        if (url.includes('deviceCategory')) return Response.json({ data: [] });
        return Response.json({ totals: [192, 154, 48.3, 3.7, 258] });
      },
    }
  );
  assert.equal(ym.sources[1].id, 'ad');
  assert.equal(ym.sources[1].bounceRate, 23);
  const ymHtml = renderMetrikaReport({ project: { name: 'App' }, period: '7d', metrika: ym });
  assert.match(ymHtml, /отказы <b>23%<\/b>/);

  // Polling quiets transient drops 1 & 2, logs streak=3, then logs recovery
  const warns = [];
  const logs = [];
  let n = 0;
  const stop = new AbortController();
  const botStub = { getUpdateChatId: () => null, prepareUpdate: (u) => u, handleUpdate: async () => {} };
  await pollTelegram({
    botId: 42,
    bot: botStub,
    db,
    signal: stop.signal,
    wait: async () => {},
    logger: { warn: (m) => warns.push(m), log: (m) => logs.push(m) },
    api: {
      async getUpdates() {
        n += 1;
        if (n <= 3) throw new TelegramError('network', 0, 0, 'ETIMEDOUT');
        stop.abort();
        return [];
      },
    },
  });
  assert.equal(warns.length, 1);
  assert.match(warns[0], /streak=3/);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /recovered after 3/);
  db.close();
});
