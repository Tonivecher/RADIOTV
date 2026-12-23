import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { FFPROBE_BIN } from '../server/media.mjs';
import {
  getEvidenceFilePath,
  interactiveCabinSelector,
  loadPlaywright,
  writeEvidenceJson,
} from './helpers.mjs';

const { chromium } = await loadPlaywright();
const origin = process.env.RADIOTV_PUBLIC_URL || 'https://radio.tonivecher.online';
const checks = [];

const health = await (await fetch(`${origin}/api/health`)).json();
assert.equal(health.ok, true);
assert(Number.isInteger(health.setsCount) && health.setsCount > 0);
checks.push('public-health');

const blockedPaths = [
  '/src/App.tsx',
  '/package.json',
  '/server/radiotv.sqlite',
  '/server/.secret',
  '/.env',
];
for (const file of blockedPaths) {
  const response = await fetch(`${origin}${file}`, { method: 'HEAD' });
  assert.equal(response.status, 404, file);
}
checks.push('private-static-paths-blocked');

for (const path of ['/api/cabins/promos', '/api/cabins/stats', '/go/tonivpn?cabin=1']) {
  const response = await fetch(origin + path, { redirect: 'manual' });
  assert.equal(response.status, 404, path);
  assert.equal(response.headers.get('location'), null, path);
}
checks.push('interactive-cabin-routes-unavailable');

const state = await (await fetch(`${origin}/api/radio/state`)).json();
assert.equal(state.demoMode, false);
assert.equal(state.audienceMetric, 'connections');
assert(state.channels.every((channel) => Boolean(channel.setId)));

const archive = await (await fetch(`${origin}/api/radio/archive`)).json();
assert.equal(archive.total, health.setsCount);
checks.push('all-sets-available');

const allowedTags = new Set([
  'major_brand',
  'minor_version',
  'compatible_brands',
  'encoder',
  'language',
  'handler_name',
  'vendor_id',
]);

for (const channel of state.channels) {
  const url = `${origin}/api/radio/stream-set/${channel.setId}`;
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert(head.headers.get('etag'));
  assert(head.headers.get('content-disposition')?.includes('radiotv-live'));

  const range = await fetch(url, { headers: { Range: 'bytes=0-1023' } });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 1024);

  const probe = JSON.parse(
    execFileSync(
      FFPROBE_BIN,
      ['-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', url],
      { encoding: 'utf8', timeout: 60000 }
    )
  );
  assert.equal(probe.streams.length, 1);
  assert.equal(probe.streams[0].codec_type, 'audio');
  assert.equal(probe.chapters?.length || 0, 0);

  for (const tags of [probe.format?.tags, ...probe.streams.map((stream) => stream.tags)]) {
    for (const key of Object.keys(tags || {})) {
      assert(allowedTags.has(key.toLowerCase()), key);
    }
  }
}
checks.push('three-public-streams-range-and-metadata');

async function openStudio(page) {
  const stage = page.locator('.drift-stage');
  await page.locator('.player-views button[data-view="studio"]').click();
  await stage.waitFor({ state: 'hidden' });
  await page.locator('.player-views button[data-view="studio"][aria-pressed="true"]').waitFor();
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--no-sandbox'],
});
const errors = [];

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: 'block',
  });
  const scriptStatuses = new Map();
  page.on('response', (response) => {
    let request = response.request();
    if (request.resourceType() !== 'script' || request.frame() !== page.mainFrame()) return;
    for (let previous = request.redirectedFrom(); previous; previous = request.redirectedFrom()) {
      request = previous;
    }
    scriptStatuses.set(request.url(), response.status());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const method = route.request().method();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return route.continue();
    errors.push(`Public smoke blocked an unexpected ${method} request`);
    return route.abort('blockedbyclient');
  });

  const documentResponse = await page.goto(`${origin}/`);
  assert(documentResponse?.ok(), 'The tested page must return a successful HTTP response');
  const entryScript = page.locator('head > script[type="module"][src], body > script[type="module"][src]');
  assert.equal(await entryScript.count(), 1, 'Expected one external entry module on the tested page');
  const entryUrl = await entryScript.evaluate((script) => script.src);
  const entryStatus = scriptStatuses.get(entryUrl);
  assert(entryStatus >= 200 && entryStatus < 300, `Entry module HTTP status: ${entryStatus ?? 'no response'}`);
  checks.push('public-entry-module-loaded');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  await page.locator('.lang-switcher--preloader [data-lang="en"][aria-pressed="true"]').waitFor();
  const enterQuietBtn = page.locator('.moscow-intro__secondary');
  await enterQuietBtn.waitFor({ state: 'visible', timeout: 30000 });
  await enterQuietBtn.click();
  await page.locator('.moscow-intro').waitFor({ state: 'detached', timeout: 15000 });
  await page.locator('.drift-stage .drift-play').waitFor();
  const stage = page.locator('.drift-stage[data-render="ready"]');
  await stage.locator('canvas.drift-world').waitFor();
  const train = stage.locator('.drift-train');
  for (const pressed of ['true', 'false']) {
    await train.click();
    assert.equal(await train.getAttribute('aria-pressed'), pressed);
  }
  assert.equal(await page.locator(interactiveCabinSelector).count(), 0);
  checks.push('panorama-train-pause-and-resume');
  await openStudio(page);
  await page.locator('.player-views button[data-view="panorama"]').click();
  await page.locator('.drift-stage .drift-play').waitFor();
  await openStudio(page);
  assert(await page.evaluate(() => [...document.querySelectorAll('audio')].every((el) => el.paused)));
  checks.push('public-muted-drift-studio-round-trip');

  await page.locator('.chat-online-pill').waitFor();
  const label = await page.locator('.chat-online-pill').innerText();
  assert(label.includes('Connections:'), `Unexpected audience label: ${label}`);

  await page.locator('.lang-switcher--header [data-lang="ru"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'ru');
  assert((await page.locator('.chat-online-pill').innerText()).includes('Подключения:'));
  await page.locator('.lang-switcher--header [data-lang="en"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert((await page.locator('.chat-online-pill').innerText()).includes('Connections:'));

  await page.locator('.magnetic-cta--hero').focus();
  await page.locator('.magnetic-cta--hero').click();
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return Boolean(audio && !audio.paused && audio.currentTime > 0 && !audio.error);
  });

  const previousPath = await page.evaluate(() => new URL(document.querySelector('audio').currentSrc).pathname);
  const deep = page.locator('.channel-lens-row').nth(1);
  await deep.focus();
  const [response] = await Promise.all([
    page.waitForResponse((res) => {
      const url = new URL(res.url());
      return res.ok() && url.pathname === '/api/radio/state' && url.searchParams.get('channel') === 'ch-deep';
    }),
    deep.click(),
  ]);
  const next = await response.json();
  assert.equal(next.channelId, 'ch-deep');
  // Match the selected broadcast across media mirrors without retaining signed query strings.
  const sources = next.broadcast.streamUrls.map(({ url }) => {
    const source = new URL(url, origin);
    return source.origin + source.pathname;
  });
  const sample = await page.waitForFunction(({ previousPath, sources }) => {
    const audio = document.querySelector('audio');
    if (!audio?.currentSrc || audio.paused || audio.error || audio.seeking || audio.readyState < 2) return false;
    const url = new URL(audio.currentSrc);
    const source = url.origin + url.pathname;
    if (url.pathname === previousPath || !sources.includes(source)) return false;
    return { source, time: audio.currentTime };
  }, { previousPath, sources });
  await page.waitForFunction(({ source, time }) => {
    const audio = document.querySelector('audio');
    if (!audio?.currentSrc || audio.paused || audio.error || audio.seeking || audio.readyState < 2) return false;
    const url = new URL(audio.currentSrc);
    return url.origin + url.pathname === source && audio.currentTime > time + 0.15;
  }, sample);
  await sample.dispose();

  const portal = page.locator('.channel-transition-portal');
  if (await portal.isVisible()) {
    await portal.waitFor({ state: 'hidden', timeout: 5000 });
  }
  assert.equal(await page.evaluate(() => document.body.style.position), '');
  assert.equal(
    await page.evaluate(() => document.documentElement.getAttribute('data-theme')),
    'deep'
  );

  const desktopShot = getEvidenceFilePath('production-desktop.png');
  if (desktopShot) {
    await page.screenshot({ path: desktopShot, fullPage: true });
  }
  const mobileShot = getEvidenceFilePath('production-mobile.png');
  if (mobileShot) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: mobileShot, fullPage: true });
  }

  assert.deepEqual(errors, []);
  checks.push('public-browser-playback-channel-switch-and-new-bundle');
} finally {
  await browser.close();
}

const summary = {
  ok: true,
  checks,
  errors,
  completedAt: new Date().toISOString(),
};
writeEvidenceJson('public-smoke.json', summary);
console.log(JSON.stringify({ ok: true, checks, errors }));
