import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BotDatabase } from '../src/db.mjs';
import { SeoBratBot } from '../src/bot.mjs';
import { loadConfig } from '../src/config.mjs';
import { collectBingWebmaster } from '../src/collectors/bing.mjs';
import { collectClarity } from '../src/collectors/clarity.mjs';
import { collectGa4Realtime, collectGa4Report, collectGscReport, getGoogleAccessToken } from '../src/collectors/google.mjs';
import { pingIndexNow } from '../src/collectors/indexnow.mjs';
import { collectPageSpeed } from '../src/collectors/pagespeed.mjs';
import { collectRadioStats } from '../src/collectors/radio.mjs';
import { collectSeoHealth } from '../src/collectors/seoHealth.mjs';
import { collectYandexMetrika, collectYandexWebmaster } from '../src/collectors/yandex.mjs';
import { formatDuration, formatMskTime, renderGscReport } from '../src/reports.mjs';

globalThis.fetch = () => { throw new Error('Tests require an injected fetch'); };

const site = 'https://radio.example.invalid';
const googleTokenUrl = 'https://oauth2.googleapis.com/token';
const sentinels = 'synthetic-key /internal/synthetic-private-path';
const ok = (payload) => Response.json(payload);
const invalidJson = () => new Response('invalid-json', { status: 200 });

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'seobrat-collectors-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function account(t, broken = false) {
  const privateKey = broken ? sentinels : generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    .export({ type: 'pkcs8', format: 'pem' });
  const jsonPath = join(temp(t), 'synthetic-credentials.json');
  writeFileSync(jsonPath, JSON.stringify({
    client_email: 'synthetic@example.invalid', private_key: privateKey, token_uri: 'https://other.example.invalid/token',
  }), { mode: 0o600 });
  return { googleSaJsonPath: jsonPath, ga4PropertyId: '900001', gscSiteUrl: site + '/' };
}

test('bad Google key is isolated and healthy sections of the report still render', async (t) => {
  const credentials = account(t, true);
  const auth = await getGoogleAccessToken(credentials, { fetchImpl: () => assert.fail('invalid key reached OAuth') });
  assert.equal(auth.status, 'error');
  assert.doesNotMatch(JSON.stringify(auth), /synthetic|private-path/);
  const db = new BotDatabase();
  try {
    const config = loadConfig({ OWNER_IDS: '101', SITE_URL: site, RADIO_API_BASE: 'http://127.0.0.1:4321' }, { loadEnvFile: false });
    const bot = new SeoBratBot({ config, db, api: {}, collectors: {
      collectGa4Report: () => { throw new Error(sentinels); },
      collectGa4Realtime: async () => ({ status: 'error' }),
      collectSeoHealth: async () => ({ status: 'error' }),
      collectRadioStats: async () => ({
        status: 'ok', totalListeners: 43, channels: [], setsTotal: 7,
      }),
      collectYandexMetrika: async () => ({ status: 'error' }),
      collectGscReport: async () => ({ status: 'error' }),
      collectYandexWebmaster: async () => ({ status: 'error' }),
    } });
    const { html } = await bot.buildScreen('summary:7d', 101);
    assert.match(html, /слушателей: <b>43/);
    assert.doesNotMatch(html, /synthetic-key|synthetic-private-path/);
  } finally {
    db.close();
  }
});

test('simultaneous Google collectors share refresh on 401 and query exact date windows', async (t) => {
  const config = account(t);
  const bodies = [];
  let oauthRequests = 0;
  let mockNow = Date.now();
  t.mock.method(Date, 'now', () => mockNow);

  const fetchImpl = async (url, opts) => {
    assert.equal(opts.redirect, 'error');
    if (url === googleTokenUrl) {
      oauthRequests++;
      const assertion = new URLSearchParams(opts.body).get('assertion');
      const claims = JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url'));
      assert.equal(claims.aud, googleTokenUrl);
      return ok({ access_token: 'fake-token-' + oauthRequests, expires_in: 30 });
    }
    assert.ok(url.startsWith('https://analyticsdata.googleapis.com/') || url.startsWith('https://searchconsole.googleapis.com/'));
    if (opts.headers.Authorization === 'Bearer fake-token-1') {
      return Response.json({ error: { message: sentinels } }, { status: 401 });
    }
    if (opts.body) bodies.push(JSON.parse(opts.body));
    return url.includes('/sitemaps') ? ok({ sitemap: [] }) : ok({ rows: [] });
  };
  const reports = await Promise.all([
    collectGa4Realtime(config, { fetchImpl }),
    collectGa4Report(config, '7d', { fetchImpl }),
    collectGscReport(config, '28d', { fetchImpl }),
    collectGa4Report(config, '1d', { fetchImpl }),
    collectGa4Report(config, '30d', { fetchImpl }),
  ]);
  assert.equal(oauthRequests, 2);
  assert.ok(reports.every((report) => report.status === 'ok'));
  const [weekly, daily, monthly] = ['6daysAgo', 'yesterday', '29daysAgo'].map((start) =>
    bodies.find(({ dateRanges }) => dateRanges?.[0].startDate === start).dateRanges[0]);
  assert.deepEqual(weekly, { startDate: '6daysAgo', endDate: 'today' });
  assert.deepEqual(daily, { startDate: 'yesterday', endDate: 'yesterday' });
  assert.deepEqual(monthly, { startDate: '29daysAgo', endDate: 'today' });
  assert.equal((Date.parse(reports[2].range.endDate) - Date.parse(reports[2].range.startDate)) / 86400_000 + 1, 28);
  assert.equal((await getGoogleAccessToken(config, { fetchImpl })).token, 'fake-token-2');
  mockNow += 31_000;
  assert.equal((await getGoogleAccessToken(config, { fetchImpl })).token, 'fake-token-3');
});

test('invalid HTTP 200 analytics payloads return errors and stay out of SQLite cache', async (t) => {
  const config = {
    ...account(t), siteUrl: site, yandexOauthToken: 'yandex-test', yandexMetrikaId: '900002', bingApiKey: 'bing-test',
  };
  const db = new BotDatabase();
  try {
    const fetchImpl = async (url) => url === googleTokenUrl
      ? ok({ access_token: 'test-token', expires_in: 3600 }) : invalidJson();
    const results = await Promise.all([
      collectGa4Report(config, '7d', { db, fetchImpl }),
      collectGscReport(config, '28d', { db, fetchImpl }),
      collectYandexMetrika(config, '7d', { db, fetchImpl }),
      collectBingWebmaster(config, { db, fetchImpl }),
    ]);
    assert.ok(results.every((result) => result.status === 'error'));
    assert.equal(db.db.prepare('SELECT count(*) AS n FROM api_cache').get().n, 0);
  } finally {
    db.close();
  }
});

test('Bing and PageSpeed failures expose only safe context; PageSpeed uses a key header', async () => {
  const config = { siteUrl: site, bingApiKey: 'synthetic-key', psiApiKey: 'synthetic-key' };
  const brokenBing = await collectBingWebmaster(config, {
    fetchImpl: async (url, options) => {
      assert.equal(new URL(url).searchParams.get('apikey'), config.bingApiKey);
      assert.equal(options.redirect, 'error');
      throw new Error(url + sentinels);
    },
  });
  const brokenPsi = await collectPageSpeed(config, null, {
    fetchImpl: async (url, opts) => {
      assert.equal(new URL(url).searchParams.has('key'), false);
      assert.equal(opts.headers['X-Goog-Api-Key'], config.psiApiKey);
      return Response.json({ error: { message: sentinels } }, { status: 403 });
    },
  });
  assert.equal(brokenBing.status, 'error');
  assert.equal(brokenPsi.status, 'error');
  assert.doesNotMatch(JSON.stringify([brokenBing, brokenPsi]), /synthetic-key|synthetic-private-path/);

  const psi = await collectPageSpeed(config, null, { fetchImpl: async () => ok({
    lighthouseResult: { categories: { performance: { score: 0.875 } } },
  }) });
  assert.equal(psi.mobile.scores.performance, 88);
  assert.equal(psi.desktop.scores.performance, 88);

  const bing = await collectBingWebmaster(config, { fetchImpl: async (url) => {
    const path = new URL(url).pathname;
    if (path.endsWith('GetRankAndTrafficStats')) return ok({ d: [{ Clicks: '3', Impressions: '10' }] });
    if (path.endsWith('GetCrawlStats')) return invalidJson();
    return ok({ d: [] });
  } });
  assert.equal(bing.clicks28d, 3);
  assert.equal(bing.impressions28d, 10);
  assert.equal(bing.crawl.inIndex, null);
});

test('Yandex date windows and limited Webmaster scope use validated responses', async () => {
  const config = { siteUrl: site, yandexOauthToken: 'test-oauth', yandexMetrikaId: '7', yandexWebmasterHost: 'host-test' };
  const dates = [];
  const fetchImpl = async (value) => {
    const url = new URL(value);
    if (url.pathname === '/v4/user') return ok({ user_id: 7 });
    if (url.pathname.endsWith('/hosts')) return ok({ hosts: [{ host_id: 'host-test', verified: true }] });
    if (url.pathname.endsWith('/summary')) return Response.json({ message: sentinels }, { status: 403 });
    if (url.pathname.endsWith('/diagnostics')) return ok({});
    if (url.searchParams.has('date1')) dates.push([url.searchParams.get('date1'), url.searchParams.get('date2')]);
    return ok({ totals: [14, 11, 12.5, 1.3, 92], data: [], goals: [] });
  };
  const daily = await collectYandexMetrika(config, '1d', { fetchImpl });
  await collectYandexMetrika(config, '30d', { fetchImpl });
  assert.equal(daily.summary.bounceRate, 12.5);
  assert.deepEqual(dates.slice(0, 3), Array(3).fill(['yesterday', 'yesterday']));
  assert.deepEqual(dates.slice(3), Array(3).fill(['29daysAgo', 'today']));
  const webmaster = await collectYandexWebmaster(config, { fetchImpl });
  assert.equal(webmaster.status, 'ok');
  assert.equal(webmaster.limitedScope, true);
  assert.equal(webmaster.verified, true);
  assert.doesNotMatch(JSON.stringify(webmaster), /synthetic-key|synthetic-private-path/);
});

test('Clarity joins simultaneous queries and backs off after a quota rejection', async () => {
  const config = { clarityApiToken: 'synthetic-key', clarityProjectId: 'test-project' };
  const db = new BotDatabase();
  try {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return Response.json({}, { status: 429, headers: { 'Retry-After': '60' } });
    };
    const results = await Promise.all(Array.from({ length: 8 }, () => collectClarity(config, db, { fetchImpl })));
    assert.ok(results.every(({ status }) => status === 'error'));
    await collectClarity(config, db, { fetchImpl, force: true });
    assert.equal(calls, 1);
  } finally {
    db.close();
  }
});

test('IndexNow rejects missing keys and sends only the configured site URLs without following redirects', async () => {
  let calls = 0;
  const fetchImpl = async (_, options) => {
    calls++;
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.deepEqual(body.urlList, [site + '/', site + '/?lang=ru']);
    assert.equal(body.keyLocation, site + '/synthetic-key.txt');
    return new Response(sentinels, { status: calls === 1 ? 202 : 403 });
  };
  for (const bad of [{ siteUrl: site }, { siteUrl: site + '/unexpected', indexNowKey: 'synthetic-key' }]) {
    assert.equal((await pingIndexNow(bad, { fetchImpl })).status, 'not_configured');
  }
  assert.equal(calls, 0);
  const result = await pingIndexNow({
    siteUrl: site,
    indexNowKey: 'synthetic-key',
    indexNowUrls: [site + '/', site + '/?lang=ru'],
  }, { fetchImpl });
  assert.equal(calls, 2);
  assert.equal(result.status, 'partial');
  assert.doesNotMatch(JSON.stringify(result), /synthetic-key|synthetic-private-path/);
});

test('SEO checks attribute order, rejects null JSON-LD and does not follow redirects or oversized responses', async () => {
  const config = loadConfig({ OWNER_IDS: '101', SITE_URL: site }, { loadEnvFile: false });
  const html = '<link href="' + site + '/" rel="canonical">'
    + '<link href="' + site + '/" hreflang="en" rel="alternate">'
    + '<link hreflang="ru" href="' + site + '/?lang=ru" rel="alternate">'
    + '<link hreflang="x-default" rel="alternate" href="' + site + '/">'
    + '<script type="application/ld+json">null</script>';
  const fetchImpl = async (url, options) => {
    assert.equal(options.redirect, 'manual');
    if (url === site + '/') return new Response(html);
    if (url.endsWith('robots.txt')) return new Response(null, {
      status: 302, headers: { Location: 'https://redirect.example.invalid/' },
    });
    if (url.endsWith('sitemap.xml')) return new Response('x'.repeat(1048577));
    return new Response('', { status: 404 });
  };
  const seo = await collectSeoHealth(config, {
    fetchImpl,
    tlsChecker: async () => ({ status: 'fail', detail: 'Сертификат не прошёл проверку (CERT_HAS_EXPIRED)' }),
  });
  const check = (key) => seo.checks.find((row) => row.key === key);
  assert.equal(check('canonical_hreflang').status, 'ok');
  assert.equal(check('json_ld').status, 'fail');
  assert.equal(check('analytics_tags').status, 'fail');
  assert.match(check('robots_txt').detail, /302/);
  assert.equal(check('sitemap_xml').status, 'fail');
  assert.match(check('tls_cert').detail, /CERT_HAS_EXPIRED/);
});

test('radio collector reads temporary SQLite and distinguishes unavailable channels from zero listeners', async (t) => {
  const dbPath = join(temp(t), 'radio.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE users (id TEXT, is_guest INTEGER, last_seen_at INTEGER); INSERT INTO users VALUES ('listener-test', 0, 0), ('u-seed-excluded', 1, 0);");
  db.exec('CREATE TABLE chat_messages (id INTEGER, user_id TEXT, channel_id TEXT, callsign TEXT, text TEXT, set_code TEXT, set_timestamp_sec INTEGER, created_at INTEGER);');
  db.exec('CREATE TABLE waveform_moments (id INTEGER, user_id TEXT, set_id TEXT, callsign TEXT, timestamp_sec INTEGER, reaction_type TEXT, comment TEXT, likes_count INTEGER, created_at INTEGER);');
  db.exec('CREATE TABLE sets (id TEXT, short_code TEXT);');
  db.close();
  let channelsAvailable = false;
  const fetchImpl = async (url) => {
    if (url.endsWith('/api/radio/channels')) {
      if (!channelsAvailable) throw new Error(sentinels);
      return ok({ ok: true, channels: [], totalListenersCount: 0 });
    }
    return ok({ ok: true, setsCount: 5 });
  };
  const config = { radioApiBase: 'http://local.example.invalid', radioDbPath: dbPath };
  const degraded = await collectRadioStats(config, { fetchImpl });
  assert.equal(degraded.status, 'ok');
  assert.equal(degraded.channelsAvailable, false);
  assert.equal(degraded.totalListeners, null);
  assert.equal(degraded.db.users.total, 1);
  assert.doesNotMatch(JSON.stringify(degraded), /synthetic-key|synthetic-private-path/);
  channelsAvailable = true;
  const empty = await collectRadioStats(config, { fetchImpl });
  assert.equal(empty.channelsAvailable, true);
  assert.equal(empty.totalListeners, 0);
});

test('report formatting accepts invalid dates and missing decimals', () => {
  assert.equal(formatMskTime(NaN), '—');
  assert.equal(formatMskTime(null), '—');
  assert.equal(formatDuration(Infinity), '0 сек');
  const report = renderGscReport({
    gsc: { status: 'ok', totals: { clicks: 4, impressions: 9, ctr: 0.5 }, topQueries: [{ query: 'example', position: 'invalid' }] },
  });
  assert.match(report, /Средняя позиция: <b>—<\/b>/);
  assert.doesNotMatch(report, /NaN|Infinity|undefined/);
});

test('SEO accepts deferred analytics in both locales, but flags leaks and partial rollout', async () => {
  const config = loadConfig({
    OWNER_IDS: '101', SITE_URL: site, SEO_RU_PATH: '/?lang=ru', SEO_CONSENT_META_NAME: 'site-analytics',
    GTM_ID: 'GTM-TEST123', YANDEX_METRIKA_ID: '12345678', CLARITY_PROJECT_ID: 'abc123def4',
  }, { loadEnvFile: false });
  const marker = '<meta name="site-analytics" content="consent-required">';
  const leak = '<noscript><img src="https://mc.yandex.ru/watch/12345678"></noscript>';
  for (const [en, ru, status] of [
    [marker, marker, 'ok'],
    [marker, '', 'fail'],
    [marker, marker + leak, 'fail'],
  ]) {
    const requested = [];
    const result = await collectSeoHealth(config, {
      fetchImpl: async (url) => {
        requested.push(url);
        return new Response(url === site + '/' ? en : url === site + '/?lang=ru' ? ru : '');
      },
      tlsChecker: async () => ({ status: 'ok' }),
    });
    assert.ok(requested.every((url) => url.startsWith(site + '/')));
    assert.equal(result.checks.find((row) => row.key === 'analytics_tags').status, status);
    assert.equal(result.checks.find((row) => row.key === 'json_ld').status, 'fail');
  }
});
