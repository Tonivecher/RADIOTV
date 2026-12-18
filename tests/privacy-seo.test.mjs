import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { renderSeoHtml } from '../server/seo.mjs';
import { syncDocumentSeoMetadata } from '../src/i18n/documentSeo.ts';
import { sliderKeyValue } from '../src/utils/controlKeys.ts';

const base = process.env.RADIOTV_TEST_URL;
const trackingHosts = /googletagmanager\.com|mc\.yandex\.ru|clarity\.ms/;
const analyticsConfig = {
  gaMeasurementId: 'G-TEST12345',
  gtmId: 'GTM-TEST123',
  yandexMetrikaId: '12345678',
  clarityId: 'abc123def4',
};

function pageSchema(html) {
  const match = html.match(/<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/s);
  assert.ok(match);
  return JSON.parse(match[1])['@graph'].find((node) => node['@type'] === 'WebPage');
}

test('SEO HTML is localized, exposes verification, keeps analytics config inert', async () => {
  const paths = ['/', '/?lang=ru'];
  for (const [i, route] of paths.entries()) {
    const response = await fetch(base + route);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-language'), i === 0 ? 'en' : 'ru');
    const html = await response.text();
    const page = pageSchema(html);
    assert.equal(page.inLanguage, i === 0 ? 'en' : 'ru');
    assert.equal(page.url, 'https://radio.tonivecher.online' + route);
    assert.match(html, /<main id="radio-startup"/);
    const nojs = html.match(/<noscript>(.*?)<\/noscript>/s)[1];
    assert.match(nojs, i === 0 ? /Enable JavaScript/ : /включите JavaScript/);
    assert.match(html, i === 0 ? /href="\/lite\.html"/ : /href="\/lite\.html\?lang=ru"/);
    assert.doesNotMatch(html, trackingHosts);
    assert.match(html, /name="radiotv-analytics" content="consent-required"/);
    assert.deepEqual(JSON.parse(html.match(/<script type="application\/json" id="radiotv-analytics-config">(.*?)<\/script>/)[1]), analyticsConfig);
  }

  const template = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const rendered = renderSeoHtml(template, {
    env: {
      RADIOTV_GOOGLE_SITE_VERIFICATION: 'test-google-token',
      RADIOTV_YANDEX_VERIFICATION: 'test-yandex-token',
      RADIOTV_BING_VERIFICATION: 'test-bing-token',
      RADIOTV_GTM_ID: 'GTM-X"><script>alert(1)</script>',
      RADIOTV_GA_MEASUREMENT_ID: 'G-X"><script>alert(1)</script>',
      RADIOTV_YANDEX_METRIKA_ID: '12345;alert(1)',
      RADIOTV_CLARITY_ID: 'abc"><script>alert(1)</script>',
    },
  });
  assert.match(rendered, /name="google-site-verification" content="test-google-token"/);
  assert.match(rendered, /name="yandex-verification" content="test-yandex-token"/);
  assert.match(rendered, /name="msvalidate.01" content="test-bing-token"/);
  assert.doesNotMatch(rendered, /radiotv-analytics-config|alert\(1\)/);
  assert.doesNotMatch(rendered, trackingHosts);
  const invalidVerification = renderSeoHtml(template, {
    env: {
      RADIOTV_GOOGLE_SITE_VERIFICATION: 'bad"google><script>',
      RADIOTV_YANDEX_VERIFICATION: 'bad yandex token',
      RADIOTV_BING_VERIFICATION: 'bad"bing><script>',
    },
  });
  assert.doesNotMatch(invalidVerification, /google-site-verification|yandex-verification|msvalidate\.01|bad"bing/);
});

test('locale validators, canonical redirects and static GET/HEAD/Range', async () => {
  const get = (route, options) => fetch(base + route, options);
  const en = await get('/');
  const etag = en.headers.get('etag');
  const bytes = (await en.arrayBuffer()).byteLength;
  assert.ok(etag);
  for (const method of ['GET', 'HEAD']) {
    const conditional = await get('/', {
      method,
      headers: { 'If-None-Match': `"old", W/${etag}`, 'Accept-Language': 'ru' },
    });
    assert.equal(conditional.status, 304);
    assert.equal(conditional.headers.get('etag'), etag);
    assert.equal(await conditional.text(), '');
  }
  const head = await get('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers.get('content-length')), bytes);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('cache-control'), 'public, no-cache');
  assert.equal(head.headers.get('vary'), null); // The query string selects the representation.
  const ru = await get('/?lang=ru', { headers: { 'If-None-Match': etag } });
  assert.equal(ru.status, 200);
  assert.notEqual(ru.headers.get('etag'), etag);
  await ru.arrayBuffer();
  const alias = await get('/%69ndex.html?lang=ru', { method: 'HEAD', redirect: 'manual' });
  assert.equal(alias.status, 301);
  assert.equal(alias.headers.get('location'), '/?lang=ru');

  const model = '/media/dubplate-deck.glb';
  const file = await get(model, { method: 'HEAD' });
  const fileTag = file.headers.get('etag');
  const size = Number(file.headers.get('content-length'));
  assert.ok(fileTag?.startsWith('W/'));
  assert.ok(size > 20);
  assert.equal(await file.text(), '');
  for (const method of ['GET', 'HEAD']) {
    const res = await get(model, { method, headers: { Range: 'bytes=0-9' } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), `bytes 0-9/${size}`);
    assert.equal((await res.arrayBuffer()).byteLength, method === 'HEAD' ? 0 : 10);
  }
  const conditional = await get(model, { headers: { 'If-None-Match': fileTag, Range: 'bytes=0-9' } });
  assert.equal(conditional.status, 304);
  const resume = await get(model, { headers: { 'If-Range': fileTag, Range: 'bytes=0-9' }, method: 'HEAD' });
  assert.equal(resume.status, 200);
  assert.equal(Number(resume.headers.get('content-length')), size);
  const invalid = await get(model, { headers: { Range: 'bytes=999999999-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), `bytes */${size}`);
  const auth = await get('/api/auth/me', { headers: { 'If-None-Match': '*' } });
  assert.equal(auth.status, 401);
  assert.equal(auth.headers.get('cache-control'), 'no-store');
});

test('published crawl files and licenses resolve without publishing unused fonts', async () => {
  const get = (route, options) => fetch(base + route, options);
  const robots = await (await get('/robots.txt')).text();
  assert.match(robots, /^Sitemap: https:\/\/radio\.tonivecher\.online\/sitemap\.xml$/m);
  assert.doesNotMatch(robots, /^Host:/m);
  const map = await (await get('/sitemap.xml')).text();
  const entries = [...map.matchAll(/<loc>https:\/\/radio\.tonivecher\.online(.*?)<\/loc>/g)];
  assert.deepEqual(entries.map(([, route]) => route), ['/', '/?lang=ru']);
  for (const [, route] of entries) {
    assert.equal((await get(route, { method: 'HEAD' })).status, 200);
  }
  for (const route of ['/lite.html', '/llms.txt', '/brand/og-cover.jpg']) {
    assert.equal((await get(route, { method: 'HEAD' })).status, 200);
  }
  const rocketbox = await (await get('/licenses/Microsoft-Rocketbox-MIT.txt')).text();
  assert.equal(rocketbox, await readFile(new URL('../src/river/cast/LICENSE.txt', import.meta.url), 'utf8'));
  const fontLicense = await (await get('/fonts/LICENSE-Cormorant-Garamond.txt')).text();
  assert.match(fontLicense, /Copyright 2015 the Cormorant Project Authors/);
  assert.match(fontLicense, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.ok(!(await readdir(new URL('../dist/fonts/', import.meta.url))).some((name) => /aeonik/i.test(name)));
  for (const route of ['/fonts/Aeonik-Regular.woff2', '/fonts/Aeonik%2DMedium.woff2']) {
    assert.equal((await get(route, { method: 'HEAD' })).status, 404);
  }
});

test('client preserves canonical route when saved UI locale differs, and synchronizes explicit route changes', () => {
  const metas = new Map();
  const structured = { textContent: JSON.stringify({
    '@graph': [{ '@type': 'WebPage', inLanguage: 'en' }],
  }) };
  const doc = {
    documentElement: {},
    querySelector(selector) {
      if (!metas.has(selector)) metas.set(selector, {});
      return metas.get(selector);
    },
    getElementById: () => structured,
  };
  syncDocumentSeoMetadata(doc, '', 'ru');
  assert.equal(doc.documentElement.lang, 'ru');
  assert.equal(doc.querySelector('link[rel="canonical"]').href, 'https://radio.tonivecher.online/');
  assert.equal(doc.querySelector('meta[property="og:locale"]').content, 'en_US');

  syncDocumentSeoMetadata(doc, '?lang=ru', 'ru');
  assert.equal(doc.querySelector('meta[property="og:url"]').content, 'https://radio.tonivecher.online/?lang=ru');
  assert.equal(doc.querySelector('meta[property="og:locale"]').content, 'ru_RU');
  assert.equal(JSON.parse(structured.textContent)['@graph'][0].inLanguage, 'ru');

  syncDocumentSeoMetadata(doc, '', 'en');
  assert.equal(doc.querySelector('link[rel="canonical"]').href, 'https://radio.tonivecher.online/');
  assert.equal(JSON.parse(structured.textContent)['@graph'][0].inLanguage, 'en');
});

test('analytics events never initialize integrations or queue data before consent', async (t) => {
  const scripts = [];
  t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected network in analytics test'); });
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  t.after(() => {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  });
  const emulateDocument = () => ({
    getElementById: () => ({ textContent: JSON.stringify(analyticsConfig) }),
    createElement: () => ({}),
    head: { appendChild: (element) => scripts.push(element.src) },
  });
  globalThis.window = {};
  globalThis.document = emulateDocument();
  const metricsOnly = await import('../src/utils/analytics.ts?metrics-only');
  metricsOnly.trackPageView({ page_path: '/' });
  metricsOnly.trackEvent('before_consent');
  metricsOnly.startAnalyticsAfterConsent({ analytics: false, sessionRecording: true });
  assert.deepEqual(scripts, []);
  assert.deepEqual(globalThis.window, {});

  metricsOnly.startAnalyticsAfterConsent({ analytics: true, sessionRecording: false });
  assert.equal(scripts.length, 2);
  assert.ok(scripts.some((src) => src.includes('/gtag/js')));
  assert.ok(scripts.every((src) => !src.includes('gtm.js') && !src.includes('clarity.ms')));
  assert.equal(globalThis.window.ym.a[0][2].webvisor, false);
  assert.ok(globalThis.window.dataLayer.every((entry) => entry[1] !== 'before_consent'));

  scripts.length = 0;
  globalThis.window = {};
  const allowRecording = await import('../src/utils/analytics.ts?with-recording');
  allowRecording.startAnalyticsAfterConsent({ analytics: true, sessionRecording: true });
  assert.equal(scripts.length, 3);
  assert.ok(scripts.some((src) => src.includes('/gtm.js')));
  assert.ok(scripts.some((src) => src.includes('clarity.ms')));
  assert.ok(scripts.every((src) => !src.includes('/gtag/js')));
  assert.equal(globalThis.window.ym.a[0][2].webvisor, true);
});

test('slider keyboard steps clamp at both ends and ignore unrelated keys', () => {
  assert.equal(sliderKeyValue('End', 5, 0, 100, 1, 10), 100);
  assert.equal(sliderKeyValue('Home', 5, -12, 12, 0.1, 1), -12);
  assert.equal(sliderKeyValue('ArrowDown', 5, 0, 100, 1, 10), 4);
  assert.equal(sliderKeyValue('ArrowRight', 5, 0, 100, 1, 10), 6);
  assert.equal(sliderKeyValue('PageUp', 95, 0, 100, 1, 10), 100);
  assert.equal(sliderKeyValue('PageDown', 5, 0, 100, 1, 10), 0);
  assert.equal(sliderKeyValue('Escape', 5, 0, 100, 1, 10), undefined);
});
