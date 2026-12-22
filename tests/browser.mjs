import assert from 'node:assert/strict';
import {
  getEvidenceFilePath,
  interactiveCabinSelector,
  loadPlaywright,
  solvePow,
  writeEvidenceJson,
} from './helpers.mjs';

const { chromium } = await loadPlaywright();
const base = process.env.RADIOTV_TEST_URL || 'http://127.0.0.1:44321';

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--no-sandbox'],
});

const results = [];
const errors = [];

async function check(name, fn) {
  await fn();
  results.push(name);
  console.log('PASS', name);
}

// FloatPanel pauses continuous CSS drift when focus enters the panel.
async function stableClick(locator) {
  await locator.focus();
  await locator.click();
}

async function assertThemeVisualTokens(page, expectedTheme) {
  const report = await page.evaluate((theme) => {
    const actualTheme = document.documentElement.getAttribute('data-theme');
    const textPrimaryRaw = getComputedStyle(document.documentElement)
      .getPropertyValue('--text-primary')
      .trim();

    const probe = document.createElement('span');
    probe.style.color = textPrimaryRaw;
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const textPrimaryRgb = textPrimaryRaw ? getComputedStyle(probe).color : '';
    probe.remove();

    const isPureWhite = (value) => {
      const norm = String(value || '')
        .toLowerCase()
        .replace(/\s+/g, '');
      return (
        norm === '#fff' ||
        norm === '#ffffff' ||
        norm === 'white' ||
        norm === 'rgb(255,255,255)' ||
        norm === 'rgba(255,255,255,1)'
      );
    };

    const parseAlpha = (bg) => {
      const value = String(bg || '').trim().toLowerCase();
      if (!value || value === 'transparent') return 0;
      const commaMatch = value.match(
        /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+)\s*)?\)$/
      );
      if (commaMatch) {
        return commaMatch[1] === undefined ? 1 : Number(commaMatch[1]);
      }
      const spaceMatch = value.match(
        /^rgba?\(\s*[\d.]+\s+[\d.]+\s+[\d.]+\s*(?:\/\s*([\d.]+%?)\s*)?\)$/
      );
      if (spaceMatch) {
        if (spaceMatch[1] === undefined) return 1;
        return spaceMatch[1].endsWith('%')
          ? parseFloat(spaceMatch[1]) / 100
          : Number(spaceMatch[1]);
      }
      return 1;
    };

    const textSelectors = [
      'h1',
      'h2',
      'h3',
      '.hero-display-title',
      '.magnetic-cta--hero',
      '.island-channel-btn',
      '.glass-pill-btn',
      '.island-link',
      '.lang-switcher__btn',
      '.channel-lens-row__name',
    ];
    const whiteElements = [];
    for (const el of document.querySelectorAll(textSelectors.join(', '))) {
      const style = getComputedStyle(el);
      if (el.getClientRects().length === 0 || style.visibility === 'hidden') continue;
      if (isPureWhite(style.color)) {
        whiteElements.push({
          tag: el.tagName.toLowerCase(),
          className: el.className,
          color: style.color,
        });
      }
    }

    const panelCounts = {
      waveformShell: document.querySelectorAll('.waveform-shell').length,
      glassDoubleShell: document.querySelectorAll('.glass-double-shell').length,
      loungeTelemetryCol: document.querySelectorAll('.lounge-telemetry-col').length,
    };

    const opaquePanels = [];
    for (const el of document.querySelectorAll(
      '.waveform-shell, .glass-double-shell, .lounge-telemetry-col'
    )) {
      const bg = getComputedStyle(el).backgroundColor;
      const alpha = parseAlpha(bg);
      if (!Number.isFinite(alpha) || alpha > 0.06) {
        opaquePanels.push({
          className: el.className,
          backgroundColor: bg,
          alpha,
        });
      }
    }

    return {
      actualTheme,
      expectedTheme: theme,
      textPrimaryRaw,
      textPrimaryRgb,
      textPrimaryPureWhite: isPureWhite(textPrimaryRaw) || isPureWhite(textPrimaryRgb),
      whiteElements,
      panelCounts,
      opaquePanels,
    };
  }, expectedTheme);

  assert.equal(report.actualTheme, expectedTheme);
  assert(report.textPrimaryRaw.length > 0, `Missing --text-primary in theme ${expectedTheme}`);
  assert.equal(
    report.textPrimaryPureWhite,
    false,
    `--text-primary must not be pure white in theme ${expectedTheme}: ${report.textPrimaryRaw} (${report.textPrimaryRgb})`
  );
  assert.deepEqual(
    report.whiteElements,
    [],
    `Found pure white text on headings/buttons in theme ${expectedTheme}: ${JSON.stringify(report.whiteElements)}`
  );
  assert(
    report.panelCounts.waveformShell > 0 &&
      report.panelCounts.glassDoubleShell > 0 &&
      report.panelCounts.loungeTelemetryCol > 0,
    `Expected panel shells to exist in theme ${expectedTheme}: ${JSON.stringify(report.panelCounts)}`
  );
  assert.deepEqual(
    report.opaquePanels,
    [],
    `Panels exceed alpha <= 0.06 in theme ${expectedTheme}: ${JSON.stringify(report.opaquePanels)}`
  );
}

async function enterEther(page) {
  await page.goto(base + '/');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  await page.locator('.lang-switcher--preloader [data-lang="en"][aria-pressed="true"]').waitFor();
  const enterQuietBtn = page.locator('.moscow-intro__secondary');
  await enterQuietBtn.waitFor({ state: 'visible', timeout: 30000 });
  assert((await enterQuietBtn.innerText()).includes('Enter muted'));
  assert(await page.locator('.moscow-intro__scroll-pill--interactive')
    .evaluate((node) => !node.closest('[inert]')), 'The main door control must unlock without a scroll');
  await enterQuietBtn.click();
  await page.locator('.moscow-intro').waitFor({ state: 'detached', timeout: 15000 });
  await page.locator('.drift-stage .drift-play').waitFor();
  assert(await page.evaluate(() => {
    const audio = [...document.querySelectorAll('audio')];
    return audio.length === 2 && audio.every((el) => el.paused);
  }), 'Muted entry must preserve both idle audio elements');
}

async function openStudio(page) {
  const stage = page.locator('.drift-stage');
  await page.locator('.player-views button[data-view="studio"]').click();
  await stage.waitFor({ state: 'hidden' });
  await page.locator('.player-views button[data-view="studio"][aria-pressed="true"]').waitFor();
  await page.locator('.chat-composer__input').waitFor();
}

const contextA = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const contextB = await browser.newContext({ viewport: { width: 1440, height: 1100 } });

for (const context of [contextA, contextB]) {
  await context.addInitScript(() => {
    const NativeEventSource = window.EventSource;
    window.EventSource = class extends NativeEventSource {
      constructor(...args) {
        super(...args);
        window.__radioEvents = this;
      }
    };
  });
}

const pageA = await contextA.newPage();
const pageB = await contextB.newPage();

for (const page of [pageA, pageB]) {
  page.on('pageerror', (error) => errors.push(error.message));
}

try {
  await check('muted entry opens Drift with a rendered scene or its fallback', async () => {
    await Promise.all([enterEther(pageA), enterEther(pageB)]);
    const stage = pageA.locator('.drift-stage');
    await pageA.locator('.drift-stage[data-render="fallback"], .drift-stage canvas.drift-world')
      .first().waitFor();
    await stage.locator('.drift-train').waitFor();
    assert.equal(await pageA.locator(interactiveCabinSelector).count(), 0);
    await stage.locator('.drift-form-toggle').waitFor();
    await stage.locator('.drift-menu-toggle').click();
    const sky = stage.locator('.drift-sky');
    await sky.waitFor();
    if (await sky.isEnabled()) {
      const rate = stage.locator('.drift-pace button[aria-pressed="true"]');
      assert.equal(await rate.innerText(), '2');
      await stage.locator('.drift-pace button').first().click();
      assert.equal(await rate.innerText(), '1');
      await sky.click();
      assert.equal(await stage.locator('.drift-pace').count(), 0);
      await sky.click();
      assert.equal(await rate.innerText(), '1');
      assert.equal(await pageA.evaluate(() => localStorage.getItem('radiotv_drift_skyMinutes')), '1');
    }
    assert.equal(await stage.locator('.drift-channel').count(), 3);
    assert.equal(await stage.locator('.drift-channel[aria-pressed="true"]').count(), 1);
    await stage.locator('.drift-menu-toggle').click();
    await stage.locator('.drift-clean').click();
    await pageA.locator('.player-views').waitFor({ state: 'hidden' });
    await stage.locator('.drift-reveal').click();
    await stage.locator('.drift-play').waitFor();
  });

  await check('manual shots, dancer controls and automatic playback share one panorama', async () => {
    const stage = pageA.locator('.drift-stage');
    const camera = stage.locator('.drift-camera-toggle');
    assert.equal(await stage.getAttribute('data-camera'), 'auto');
    if (await stage.getAttribute('data-render') === 'fallback') {
      assert(await camera.isDisabled());
      return;
    }
    const canvas = await stage.locator('.drift-world').elementHandle();
    await camera.click();
    const choices = stage.locator('#drift-cameras button');
    const modes = ['auto', 'face', 'hands', 'floor', 'deck', 'roof', 'ship', 'train'];
    assert.equal(await choices.count(), modes.length);
    await pageA.keyboard.press('Escape');
    assert(await camera.evaluate(el => document.activeElement === el));
    for (const [index, mode] of modes.entries()) {
      await camera.click();
      await choices.nth(index).click();
      assert.equal(await stage.getAttribute('data-camera'), mode);
      assert.equal(await camera.getAttribute('aria-expanded'), 'false');
      const cuts = stage.locator('.drift-camera-cuts button');
      if (mode === 'deck' || mode === 'roof') {
        assert.equal(await cuts.count(), 2);
        await cuts.last().click();
        await pageA.keyboard.press('ArrowLeft');
        assert.equal(await stage.getAttribute('data-camera'), mode);
      } else assert.equal(await cuts.count(), 0);
    }
    await stage.locator('.drift-camera-auto').click();
    assert.equal(await stage.getAttribute('data-camera'), 'auto');
    for (const mode of [...modes.slice(1), 'auto']) {
      await pageA.keyboard.press(String(modes.indexOf(mode)));
      await pageA.locator(`.drift-stage[data-camera="${mode}"]`).waitFor();
    }
    assert(await canvas.evaluate(el => el.isConnected));
    assert(await pageA.evaluate(() => [...document.querySelectorAll('audio')].every(a => a.paused)));
  });

  await check('view controls are independent of tuning and Waves can open in silence', async () => {
    const nav = pageA.locator('.player-views');
    const active = nav.locator('button[aria-pressed="true"]');
    assert.deepEqual(await nav.locator('nav button').allTextContents(), ['Panorama', 'Studio', 'Waves']);
    assert.equal(await active.getAttribute('data-view'), 'panorama');
    await nav.locator('[data-view="waves"]').click();
    await pageA.locator('.wave-field, .player-views[data-view="panorama"] .player-view-notice').first().waitFor();
    if (await pageA.locator('.wave-field').count()) {
      assert.equal(await active.getAttribute('data-view'), 'waves');
      assert.equal(await pageA.locator('.wave-auto').getAttribute('aria-pressed'), 'false');
      const station = pageA.locator('.wave-channel select');
      await station.selectOption('ch-deep');
      await pageA.waitForFunction(() => document.querySelector('audio').currentSrc.includes('ch-deep'));
      await station.selectOption('ch-main');
      await pageA.waitForFunction(() => document.querySelector('audio').currentSrc.includes('ch-main'));
      assert.equal(await active.getAttribute('data-view'), 'waves');
      await pageA.locator('.wave-field').focus();
      assert(await pageA.evaluate(() => [...document.querySelectorAll('audio')].every(a => a.paused)));
      await pageA.keyboard.press('Escape');
    } else {
      assert.equal(await pageA.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))), false);
      await nav.locator('.player-view-notice button').click();
    }
    await pageA.locator('.drift-stage').waitFor();
    assert.equal(await active.getAttribute('data-view'), 'panorama');
    assert.equal(await pageA.locator('.drift-channel[aria-pressed="true"]').innerText(), 'Terrace');
    assert(await pageA.evaluate(() => [...document.querySelectorAll('audio')].every(a => a.paused)));
  });

  await check('changing reduced motion keeps the current view and explains unavailable waves', async () => {
    await pageA.emulateMedia({ reducedMotion: 'reduce' });
    await pageA.locator('.drift-stage[data-still]').waitFor();
    await pageA.locator('.player-views button[data-view="waves"]').click();
    assert.match(await pageA.locator('.player-view-notice').innerText(), /motion/);
    assert.equal(await pageA.locator('.player-views').getAttribute('data-view'), 'panorama');
    await pageA.keyboard.press('Escape');
    await pageA.emulateMedia({ reducedMotion: 'no-preference' });
    await pageA.locator('.drift-stage:not([data-still])').waitFor();
  });

  await check('Drift and studio share the same playing audio and return controls', async () => {
    await pageA.locator('.drift-play').click();
    const direct = await pageA.locator('audio').first().elementHandle();
    const playing = (el) => el.isConnected && !el.paused && !el.error && el.readyState >= 2;
    await pageA.waitForFunction(playing, direct);
    for (const [index, id] of [[1, 'ch-deep'], [2, 'ch-afterglow'], [0, 'ch-main']]) {
      const stop = pageA.locator('.drift-channel').nth(index);
      await stop.click();
      await pageA.waitForFunction(({ audio, id }) =>
        audio.currentSrc.includes(id) && !audio.paused && audio.readyState >= 2 && !audio.error,
        { audio: direct, id });
      assert.equal(await stop.getAttribute('aria-pressed'), 'true');
      await pageA.waitForFunction(index => {
        const marker = document.querySelector('.drift-marker').getBoundingClientRect();
        const point = document.querySelectorAll('.drift-channel i')[index].getBoundingClientRect();
        return Math.abs(marker.left - point.left - point.width / 2) < 1;
      }, index);
    }
    await Promise.all([openStudio(pageA), openStudio(pageB)]);
    assert(await direct.evaluate(playing), 'Opening the studio interrupted playback');
    await pageA.locator('.player-views button[data-view="panorama"]').click();
    await pageA.locator('.drift-stage .drift-play').waitFor();
    assert(await direct.evaluate(playing), 'Returning to Drift interrupted playback');
    await pageA.locator('.drift-play').click();
    await pageA.waitForFunction(() => [...document.querySelectorAll('audio')].every((el) => el.paused));
    await direct.dispose();
    await openStudio(pageA);
  });

  await check('car can be revisited, decluttered, rewound, cancelled or skipped without starting audio', async () => {
    const intro = pageA.locator('.moscow-intro');
    await stableClick(pageA.locator('.island-links button'));
    await intro.locator('.moscow-intro__secondary').waitFor();
    await intro.locator('.moscow-intro__scroll-pill--interactive').click();
    await pageA.locator('.moscow-intro--riding').waitFor({ timeout: 5000 });
    await pageA.keyboard.press('Escape');
    await intro.locator('.metro-reset').waitFor({ state: 'detached' });
    await intro.locator('.metro-eye').click();
    assert.equal(await intro.getAttribute('data-clean'), 'true');
    assert(await intro.locator('.metro-overlay').evaluate((node) => node.inert));
    await pageA.keyboard.press('Escape');
    assert.equal(await intro.getAttribute('data-clean'), null);
    await intro.locator('.metro-motion').click();
    assert.equal(await intro.getAttribute('data-still'), 'true');
    await intro.locator('.metro-motion').click();
    await pageA.keyboard.press('ArrowDown');
    await intro.locator('.metro-reset').click();
    await intro.locator('.metro-reset').waitFor({ state: 'detached' });
    await intro.locator('.moscow-intro__primary').click();
    await pageA.locator('.moscow-intro--riding').waitFor({ timeout: 5000 });
    await intro.locator('.metro-audio').click();
    await intro.locator('.metro-audio[aria-label="Listen live"]').waitFor({ timeout: 2000 });
    await pageA.keyboard.press('Escape');
    await intro.locator('.metro-reset').waitFor({ state: 'detached' });
    await pageA.waitForFunction(() => [...document.querySelectorAll('audio')].every((el) => el.paused));
    await intro.locator('.metro-skip').click();
    await intro.waitFor({ state: 'detached' });
    await pageA.locator('.drift-stage').waitFor({ state: 'hidden' });
    await pageA.locator('.player-views button[data-view="studio"][aria-pressed="true"]').waitFor();
    assert.equal(await pageA.locator('.radio-content').getAttribute('inert'), null);
  });

  const chatInput = pageA.locator('.chat-composer__input');
  const sendButton = pageA.locator('.chat-composer button[type=submit]');
  const messageText = `Browser message ${Date.now()}`;

  await check('new guest + chat reaches both browsers once with database ID', async () => {
    await chatInput.fill(messageText);
    await sendButton.click();
    await pageA.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.chat-entry__body')].some(
          (node) => node.textContent === target
        ),
      messageText
    );
    await pageB.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.chat-entry__body')].some(
          (node) => node.textContent === target
        ),
      messageText
    );
    assert.equal(
      await pageA.locator('.chat-entry__body').filter({ hasText: messageText }).count(),
      1
    );
    assert.equal(await chatInput.inputValue(), '');
  });

  await check('reaction toggles in both browser sessions', async () => {
    const entry = pageA.locator('.chat-entry').filter({ hasText: messageText });
    await stableClick(entry.locator('.chat-react-trigger'));
    await stableClick(entry.locator('.chat-react-popover__item').first());

    await pageB
      .locator('.chat-entry')
      .filter({ hasText: messageText })
      .locator('.chat-react-chip')
      .waitFor();
    assert.equal(await entry.locator('.chat-react-chip').innerText(), '1');

    await stableClick(entry.locator('.chat-react-chip'));
    await pageB.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.chat-entry')]
          .find((node) => node.textContent?.includes(target))
          ?.querySelectorAll('.chat-react-chip').length === 0,
      messageText
    );
  });

  await check('POST 429 preserves draft and adds no phantom message', async () => {
    await pageA.route('**/api/radio/chat', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: 'Тест: лимит запросов' }),
      })
    );
    await chatInput.fill('draft-429');
    await sendButton.click();
    await pageA.getByRole('alert').filter({ hasText: 'Тест: лимит' }).waitFor();
    assert.equal(await chatInput.inputValue(), 'draft-429');
    assert.equal(
      await pageB.locator('.chat-entry__body').filter({ hasText: 'draft-429' }).count(),
      0
    );
    await pageA.unroute('**/api/radio/chat');
  });

  await check('POST 500 preserves draft and no success UI', async () => {
    await pageA.route('**/api/radio/chat', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"ok":false,"error":"Тест: сервер недоступен"}',
      })
    );
    await chatInput.fill('draft-500');
    await sendButton.click();
    await pageA.getByRole('alert').filter({ hasText: 'Тест: сервер' }).waitFor();
    assert.equal(await chatInput.inputValue(), 'draft-500');
    await pageA.unroute('**/api/radio/chat');
  });

  await check('network failure preserves draft', async () => {
    await pageA.route('**/api/radio/chat', (route) => route.abort('failed'));
    await chatInput.fill('draft-offline');
    await sendButton.click();
    await pageA.getByRole('alert').filter({ hasText: 'Connection lost' }).waitFor();
    assert.equal(await chatInput.inputValue(), 'draft-offline');
    await pageA.unroute('**/api/radio/chat');
  });

  await check('moment 500 preserves comment and does not animate success', async () => {
    await pageA.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await pageA.route('**/api/radio/moments', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"ok":false,"error":"Тест: отметка не сохранена"}',
      })
    );
    const input = pageA.locator('.waveform-stamp-form__input');
    await input.fill('moment-draft');
    await pageA.locator('.waveform-stamp-form button').click();
    await pageA.getByRole('alert').filter({ hasText: 'отметка не сохранена' }).waitFor();
    assert.equal(await input.inputValue(), 'moment-draft');
    await pageA.unroute('**/api/radio/moments');
  });

  await check('moment success gets stable ID and updates the second client', async () => {
    await pageA.locator('.waveform-stamp-form__input').fill('Browser marker');
    await pageA.locator('.waveform-stamp-form button').click();
    await pageA.waitForFunction(() => {
      const input = document.querySelector('.waveform-stamp-form__input');
      return input instanceof HTMLInputElement && input.value === '';
    });

    const state = await (await fetch(`${base}/api/radio/state`)).json();
    assert(state.moments.some((m) => m.comment === 'Browser marker' && m.id < 1e10));
    await pageB.locator('.waveform-stem-btn[title*="Browser marker"]').waitFor();
  });

  await check('401 on restored GET session or validated POST clears session and preserves draft', async () => {
    const saved = await pageA.evaluate(() => localStorage.getItem('radiotv_session'));
    assert(saved);
    const expired = (route) => route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"ok":false,"error":"Сессия истекла"}',
    });
    const restoreContext = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    try {
      await restoreContext.addInitScript((session) => {
        if (window.location.protocol.startsWith('http')) {
          localStorage.setItem('radiotv_session', session);
        }
      }, saved);
      const restored = await restoreContext.newPage();
      await restored.route('**/api/auth/me', expired);
      await enterEther(restored);
      await openStudio(restored);
      const draft = restored.locator('.chat-composer__input');
      await draft.fill('draft-restored-expired');
      await restored.locator('.chat-composer button[type=submit]').click();
      await restored.getByRole('dialog').waitFor();
      assert.equal(await draft.inputValue(), 'draft-restored-expired');
      assert.equal(await restored.evaluate(() => localStorage.getItem('radiotv_session')), null);
    } finally {
      await restoreContext.close();
    }

    await pageA.route('**/api/radio/chat', expired);
    try {
      await chatInput.fill('draft-expired');
      await sendButton.click();
      await pageA.getByRole('dialog').waitFor();
      assert.equal(await chatInput.inputValue(), 'draft-expired');
      assert.equal(await pageA.evaluate(() => localStorage.getItem('radiotv_session')), null);
    } finally {
      await pageA.unroute('**/api/radio/chat', expired);
    }
    await stableClick(pageA.locator('.auth-modal__close'));
  });

  await check('the test server rejects the default PIN', async () => {
    const challenge = await (await fetch(base + '/api/auth/challenge')).json();
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callsign: 'smoke_no_create',
        pin: '0000',
        challengeId: challenge.challengeId,
        nonce: solvePow(challenge.prefix, challenge.difficulty),
      }),
    });
    assert.equal(response.status, 400);
    assert((await response.json()).error.includes('PIN'));
  });

  await check('named account requires PIN; quick login creates a separate guest', async () => {
    await stableClick(pageA.locator('.chat-header__right .glass-pill-btn'));
    const pin = pageA.locator('input[type=password]');
    assert.equal(await pin.getAttribute('required'), '');
    assert.equal(await pin.getAttribute('minlength'), '6');

    await stableClick(pageA.locator('.auth-guest-btn'));
    await pageA.getByRole('dialog').waitFor({ state: 'hidden' });
    const session = JSON.parse(
      await pageA.evaluate(() => localStorage.getItem('radiotv_session'))
    );
    assert(session.token);
    assert(!session.callsign.startsWith('selector_'));
  });

  await check('SSE reconnect refreshes messages missed while offline', async () => {
    await contextB.setOffline(true);
    const reconnectText = `Reconnect ${messageText}`;
    await chatInput.fill(reconnectText);
    await sendButton.click();
    await pageA.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.chat-entry__body')].some(
          (node) => node.textContent === target
        ),
      reconnectText
    );
    await contextB.setOffline(false);
    await pageB.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.chat-entry__body')].some(
          (node) => node.textContent === target
        ),
      reconnectText,
      { timeout: 20000 }
    );
  });

  await check('delayed reconnect snapshot cannot erase a newer SSE message', async () => {
    let held;
    let release;
    const captured = new Promise((resolve) => {
      held = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });

    await pageB.route('**/api/radio/state?*', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      held();
      await gate;
      await route.fulfill({ status: 200, contentType: 'application/json', body });
    });

    await pageB.evaluate(() =>
      window.__radioEvents.dispatchEvent(new MessageEvent('connected', { data: '{}' }))
    );
    await Promise.race([
      captured,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Snapshot not requested')), 15000)
      ),
    ]);

    // Use the active session in pageA after clearing the 1.5s per-user chat interval
    const lateText = `Late snapshot ${Date.now()}`;
    await new Promise((resolve) => setTimeout(resolve, 1600));
    await chatInput.fill(lateText);
    await sendButton.click();
    await pageB.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.chat-entry__body')].some(
          (node) => node.textContent === target
        ),
      lateText
    );

    const marker = `Snapshot marker ${Date.now()}`;
    const token = JSON.parse(
      await pageA.evaluate(() => localStorage.getItem('radiotv_session'))
    ).token;
    const live = await (await fetch(`${base}/api/radio/state`)).json();
    const posted = await fetch(`${base}/api/radio/moments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        setId: live.setId,
        timestampSec: 20,
        reactionType: 'fire',
        comment: marker,
      }),
    });
    assert.equal(posted.status, 201);
    const postedData = await posted.json();

    await pageB.locator('.waveform-stem-btn').filter({ has: pageB.locator('span') }).first().waitFor();
    await pageB.waitForFunction(
      (target) =>
        [...document.querySelectorAll('.waveform-stem-btn')].some((node) =>
          node.getAttribute('title')?.includes(target)
        ),
      marker
    );

    const renderedHeatmap = () =>
      pageB.evaluate(() => {
        const node = document.querySelector('.waveform-stems-layer');
        const key = Object.keys(node).find((k) => k.startsWith('__reactFiber$'));
        let activeFiber = node[key];
        let rootFiber = activeFiber;
        while (rootFiber?.return) {
          rootFiber = rootFiber.return;
        }
        if (
          rootFiber?.stateNode?.current &&
          rootFiber.stateNode.current !== rootFiber &&
          activeFiber?.alternate
        ) {
          activeFiber = activeFiber.alternate;
        }
        for (let fiber = activeFiber; fiber; fiber = fiber.return) {
          const props = fiber.memoizedProps;
          if (Array.isArray(props?.heatmap) && Array.isArray(props?.moments)) {
            return props.heatmap;
          }
        }
        throw new Error('Rendered waveform props not found');
      });

    assert.deepEqual(await renderedHeatmap(), postedData.heatmap);
    release();
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.deepEqual(await renderedHeatmap(), postedData.heatmap);
    assert.equal(
      await pageB.locator('.chat-entry__body').filter({ hasText: lateText }).count(),
      1
    );
    await pageB.unroute('**/api/radio/state?*');
  });

  await check('audio plays, genre transition never locks body, and all 3 themes meet visual token rules', async () => {
    await stableClick(pageA.locator('.magnetic-cta--hero'));
    await pageA.waitForFunction(() => {
      const audio = document.querySelector('audio');
      return Boolean(audio && !audio.paused && audio.currentTime > 0 && !audio.error);
    });

    await assertThemeVisualTokens(pageA, 'dusk');

    const rows = pageA.locator('.channel-lens-row');
    assert((await rows.count()) >= 3, 'Expected at least 3 channel rows');

    // Main -> Deep (genre transition, no scroll lock, auto-completes without user input)
    await stableClick(rows.nth(1));
    assert.equal(
      await pageA.evaluate(() => document.body.style.position),
      ''
    );
    assert.equal(await pageA.locator('text=SCROLL').count(), 0);
    await pageA.locator('.channel-transition-portal').waitFor({ state: 'hidden', timeout: 4000 });
    await pageA.waitForFunction(() => {
      const audio = document.querySelector('audio');
      return Boolean(
        audio &&
          audio.currentSrc.includes('ch-deep') &&
          audio.readyState >= 2 &&
          !audio.error
      );
    });
    assert.equal(
      await pageA.evaluate(() => document.body.style.position),
      ''
    );
    await assertThemeVisualTokens(pageA, 'deep');

    // Deep -> DeepTech
    await stableClick(rows.nth(2));
    assert.equal(
      await pageA.evaluate(() => document.body.style.position),
      ''
    );
    await pageA.locator('.channel-transition-portal').waitFor({ state: 'hidden', timeout: 4000 });
    await pageA.waitForFunction(() => {
      const audio = document.querySelector('audio');
      return Boolean(
        audio &&
          audio.currentSrc.includes('ch-afterglow') &&
          audio.readyState >= 2 &&
          !audio.error
      );
    });
    assert.equal(
      await pageA.evaluate(() => document.body.style.position),
      ''
    );
    await assertThemeVisualTokens(pageA, 'afterglow');

    // DeepTech -> Main
    await stableClick(rows.nth(0));
    assert.equal(
      await pageA.evaluate(() => document.body.style.position),
      ''
    );
    await pageA.locator('.channel-transition-portal').waitFor({ state: 'hidden', timeout: 4000 });
    assert.equal(
      await pageA.evaluate(() => document.body.style.position),
      ''
    );
    await assertThemeVisualTokens(pageA, 'dusk');
  });

  await check('floating island header is detached, leaves clear sky band across breakpoints, and collapses on mobile scroll', async () => {
    for (const [w, h, minGap, maxGap] of [
      [1440, 960, 40, 110],
      [1100, 900, 28, 110],
      [760, 900, 24, 100],
      [390, 844, 24, 100],
    ]) {
      await pageA.setViewportSize({ width: w, height: h });
      await pageA.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      await pageA.waitForTimeout(120);
      const geom = await pageA.evaluate(() => {
        const header = document.querySelector('.island-header-shell');
        const wrap = document.querySelector('.island-header-wrap');
        const eyebrow = document.querySelector('.hero-eyebrow-line');
        const hRect = header?.getBoundingClientRect();
        const wRect = wrap?.getBoundingClientRect();
        const eRect = eyebrow?.getBoundingClientRect();
        return {
          wrapTop: wRect?.top ?? 0,
          headerBottom: hRect?.bottom ?? 0,
          eyebrowTop: eRect?.top ?? 0,
        };
      });
      assert(
        geom.wrapTop >= 10,
        `Expected .island-header-wrap top >= 10 at ${w}px, got ${geom.wrapTop}`
      );
      const skyGap = geom.eyebrowTop - geom.headerBottom;
      assert(
        skyGap >= minGap && skyGap <= maxGap,
        `Expected header-to-hero sky gap in [${minGap}px, ${maxGap}px] at ${w}px, got ${skyGap}px`
      );
    }

    await pageA.waitForFunction(
      () =>
        !document
          .querySelector('.island-header-wrap')
          ?.hasAttribute('data-collapsed')
    );

    await pageA.evaluate(() => window.scrollTo({ top: 320, behavior: 'instant' }));
    await pageA.waitForFunction(
      () =>
        document
          .querySelector('.island-header-wrap')
          ?.getAttribute('data-collapsed') === 'true',
      undefined,
      { timeout: 5000 }
    );

    await pageA.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await pageA.waitForFunction(
      () =>
        !document
          .querySelector('.island-header-wrap')
          ?.hasAttribute('data-collapsed'),
      undefined,
      { timeout: 5000 }
    );
    await pageA.setViewportSize({ width: 1440, height: 1100 });
  });

  await check('audience label describes connections; no fabricated base count', async () => {
    const label = await pageA.locator('.chat-online-pill').innerText();
    assert(label.includes('Connections:'), `Unexpected audience label: ${label}`);
    const state = await (await fetch(`${base}/api/radio/state`)).json();
    assert.equal(state.totalListenersCount, 2);
  });

  await check('English is default boot language and EN/RU switcher toggles UI copy live', async () => {
    assert.equal(await pageA.evaluate(() => document.documentElement.lang), 'en');
    assert((await pageA.locator('.hero-lead-copy').innerText()).includes('Three channels'));

    await stableClick(pageA.locator('.lang-switcher--header [data-lang="ru"]'));
    await pageA.waitForFunction(() => document.documentElement.lang === 'ru');
    assert.equal(await pageA.evaluate(() => localStorage.getItem('radiotv_lang')), 'ru');
    assert((await pageA.locator('.chat-online-pill').innerText()).includes('Подключения:'));
    assert((await pageA.locator('.hero-lead-copy').innerText()).includes('Три канала'));

    await stableClick(pageA.locator('.lang-switcher--header [data-lang="en"]'));
    await pageA.waitForFunction(() => document.documentElement.lang === 'en');
    assert.equal(await pageA.evaluate(() => localStorage.getItem('radiotv_lang')), 'en');
    assert((await pageA.locator('.chat-online-pill').innerText()).includes('Connections:'));
    assert((await pageA.locator('.hero-lead-copy').innerText()).includes('Three channels'));
  });

  await check('the vinyl view returns to the player with the same volume and uninterrupted playback', async () => {
    const view = pageA.locator('.record-view');
    await stableClick(pageA.locator('.record-expand'));
    await view.waitFor();
    assert(await view.evaluate(el => el.matches(':modal')));
    const gain = pageA.locator('.glass-volume-ribbon');
    const before = Number(await gain.getAttribute('aria-valuenow'));
    const volume = view.locator('input[type="range"]');
    await volume.focus();
    await pageA.keyboard.press(before ? 'ArrowLeft' : 'ArrowRight');
    assert.equal(Number(await gain.getAttribute('aria-valuenow')), before ? before - 1 : 1);
    await pageA.keyboard.press(before ? 'ArrowRight' : 'ArrowLeft');
    await pageA.keyboard.press('Escape');
    await view.waitFor({ state: 'detached' });
    assert.equal(Number(await gain.getAttribute('aria-valuenow')), before);
    assert(await pageA.evaluate(() => [...document.querySelectorAll('audio')].some(el => !el.paused)));
  });

  await check('radio sections fold independently without losing drafts or changing the audio', async () => {
    const mark = pageA.locator('.waveform-stamp-form__input');
    const chat = pageA.locator('.chat-composer__input');
    await mark.fill('pending marker');
    await chat.fill('pending chat');
    const keys = ['intro', 'marks', 'timeline', 'profiles', 'bands', 'spectrum', 'effects', 'sound', 'channels', 'note', 'chat'];
    for (const expanded of [false, true]) {
      for (const key of expanded ? [...keys].reverse() : keys) {
        const button = pageA.locator(`[data-fold="${key}"]`);
        await button.focus();
        await button.press('Enter');
        assert.equal(await button.getAttribute('aria-expanded'), String(expanded));
        const panel = pageA.locator(`[data-fold-body="${key}"]`);
        assert.equal(await panel.getAttribute('id'), await button.getAttribute('aria-controls'));
        assert.equal(await panel.isVisible(), expanded, key);
      }
    }
    assert.equal(await mark.inputValue(), 'pending marker');
    assert.equal(await chat.inputValue(), 'pending chat');
    await mark.fill('');
    await chat.fill('');
    assert(await pageA.evaluate(() => [...document.querySelectorAll('audio')].some(el => !el.paused)));
    await pageA.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
  });

  await check('idle waves accept drags and zoom until Escape, without interrupting playback', async () => {
    await pageA.mouse.move(72, 145);
    const stage = pageA.locator('.spatial-root');
    const content = pageA.locator('.radio-content');
    const webgl = await pageA.locator('canvas.webgl3d').evaluate((canvas) => Boolean(canvas.getContext('webgl2')));
    if (!webgl) {
      assert.equal(await stage.getAttribute('data-screensaver'), null);
      return;
    }
    await pageA.locator('.player-views button[data-view="waves"]').click();
    await pageA.locator('.wave-auto[aria-pressed="false"]').click();
    await pageA.locator('.player-views button[data-view="studio"]').click();
    await pageA.locator('.wave-room').waitFor({ state: 'detached' });
    await pageA.locator('[data-screensaver="true"]').waitFor({ timeout: 17000 });
    if (webgl) {
      await pageA.locator('[data-vinyl="true"] .radio-content[inert]').waitFor({ timeout: 3000 });
      await pageA.waitForFunction(() => Number(getComputedStyle(document.querySelector('.vinyl-caption')).opacity) > 0.6);
    } else {
      assert.equal(await stage.getAttribute('data-vinyl'), null);
    }
    const playing = () => pageA.evaluate(() => Array.from(document.querySelectorAll('audio'))
      .some((audio) => !audio.paused && audio.readyState >= 2 && !audio.error));
    assert(await playing());
    if (webgl) {
      const field = pageA.locator('.wave-field');
      await field.waitFor();
      const scroll = await pageA.evaluate(() => window.scrollY);
      await pageA.mouse.move(515, 570);
      await pageA.mouse.down();
      await pageA.mouse.move(860, 670, { steps: 12 });
      await pageA.mouse.up();
      await pageA.mouse.wheel(0, -180);
      await pageA.keyboard.press('Space');
      assert.equal(await stage.getAttribute('data-vinyl'), 'true');
      assert.equal(await pageA.evaluate(() => window.scrollY), scroll);
      assert(await playing());
      await pageA.keyboard.press('Escape');
    } else {
      await pageA.mouse.move(130, 195);
    }
    await pageA.locator('[data-screensaver], [data-vinyl]').waitFor({ state: 'detached', timeout: 2000 });
    assert.equal(await content.getAttribute('inert'), null);
    assert(await playing());
  });

  await check('wave button opens the scene immediately and the player button closes it', async () => {
    const entry = pageA.locator('.wave-entry');
    if (!await entry.count()) {
      assert.equal(await pageA.locator('canvas.webgl3d').evaluate((c) => Boolean(c.getContext('webgl2'))), false);
      return;
    }
    await entry.click();
    await pageA.locator('.wave-room').waitFor({ timeout: 2000 });
    const automatic = pageA.locator('.wave-auto');
    assert.equal(await automatic.getAttribute('aria-pressed'), 'true');
    await automatic.click();
    assert.equal(await automatic.getAttribute('aria-pressed'), 'false');
    assert.equal(await pageA.evaluate(() => localStorage.getItem('radiotv_auto_waves')), 'off');
    await pageA.locator('.wave-back').click();
    await pageA.locator('.wave-room').waitFor({ state: 'detached', timeout: 2000 });
    assert.equal(await pageA.locator('.radio-content').getAttribute('inert'), null);
  });

  await check('a delayed carriage frame keeps startup below 100% until it decodes', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
    page.on('pageerror', (error) => errors.push(error.message));
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    try {
      await page.route('**/media/metro-frames/desktop/f023.webp', async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(base + '/?lang=ru', { waitUntil: 'domcontentloaded' });
      await page.locator('.metro-load-line').filter({ hasText: '63 / 64' }).waitFor();
      const meter = page.locator('.moscow-intro [role=progressbar]');
      assert(Number(await meter.getAttribute('aria-valuenow')) < 100);
      assert((await page.locator('.metro-wait').innerText()).includes('Первый запуск'));
      assert.equal(await page.locator('.moscow-intro__primary').count(), 0);
      assert.match(await page.locator('.metro-lite').getAttribute('href'), /^\/lite\.html\?lang=ru/);
      release();
      await page.locator('.moscow-intro__primary').waitFor();
      if ((await page.locator('.drift-stage').getAttribute('data-render')) === 'ready') {
        await page.locator('.moscow-intro [role=progressbar][aria-valuenow="100"]').waitFor();
      } else {
        assert(Number(await meter.getAttribute('aria-valuenow')) < 100);
      }
    } finally {
      release();
      await page.close();
    }
  });

  await check('Studio loads after entry and Panorama stays usable while its chunk is delayed', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    page.on('pageerror', (error) => errors.push(error.message));
    const studioChunk = /\/assets\/StudioLayer-[^/]+\.js$/;
    const requested = [];
    page.on('request', (request) => requested.push(new URL(request.url()).pathname));
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    try {
      await page.route(studioChunk, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(base + '/?lang=en', { waitUntil: 'domcontentloaded' });
      await page.locator('.moscow-intro__secondary').waitFor();
      assert(!requested.some((path) => studioChunk.test(path) || /\/assets\/atoll-motion-/.test(path)));

      const prefetch = page.waitForRequest(studioChunk);
      await page.locator('.moscow-intro__secondary').click();
      await prefetch;
      const panorama = page.locator('.player-views button[data-view="panorama"]');
      const studio = page.locator('.player-views button[data-view="studio"]');
      const audio = await page.locator('.spatial-root > audio').first().elementHandle();
      await studio.click();
      assert.equal(await panorama.getAttribute('aria-pressed'), 'true');
      await page.locator('.drift-stage .drift-play').waitFor();

      release();
      await page.locator('.studio-layer:not([hidden]) .chat-composer__input').waitFor();
      assert.equal(await studio.getAttribute('aria-pressed'), 'true');
      assert(await audio.evaluate((node) => node === document.querySelector('.spatial-root > audio')));
      await panorama.click();
      await studio.click();
      await page.locator('.studio-layer:not([hidden]) .chat-composer__input').waitFor();
      assert.equal(requested.filter((path) => studioChunk.test(path)).length, 1);
    } finally {
      release();
      await page.close();
    }
  });

  await check('lite player switches all three streams without downloading the 3D app', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const requested = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (req) => requested.push(new URL(req.url()).pathname));
    try {
      await page.goto(base + '/lite.html?lang=ru');
      await page.locator('#code:not(:empty)').waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
      assert.equal(await page.locator('#full').getAttribute('href'), '/?lang=ru');
      assert.equal(await page.locator('#brand').getAttribute('href'), '/?lang=ru');
      assert(!requested.some((path) => path.startsWith('/api/radio/stream/')));
      await page.locator('#play').click();
      for (const id of ['ch-main', 'ch-deep', 'ch-afterglow']) {
        await page.locator('button[data-channel="' + id + '"]').click();
        await page.waitForFunction((channel) => {
          const audio = document.querySelector('audio');
          if (!audio.currentSrc) return false;
          const source = new URL(audio.currentSrc);
          return source.pathname.endsWith('/stream/' + channel) && source.searchParams.has('set') &&
            audio.readyState >= 3 && !audio.paused && !audio.muted && !audio.seeking;
        }, id);
        const first = await page.locator('audio').evaluate((audio) => audio.currentTime);
        await page.waitForFunction((t) => document.querySelector('audio').currentTime > t + 0.2, first);
      }
      await page.locator('#play').click();
      assert(await page.locator('audio').evaluate((audio) => audio.paused));
      await page.locator('#language').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      assert.equal(await page.locator('#full').getAttribute('href'), '/');
      assert.equal(await page.locator('#brand').getAttribute('href'), '/');
      assert.equal(await page.evaluate(() => localStorage.getItem('radiotv_lang')), 'en');
      assert.deepEqual(requested.filter((path) => /^\/(media|assets|fonts)\//.test(path)), []);
    } finally {
      await page.close();
    }
  });

  const desktopShot = getEvidenceFilePath('browser-desktop.png');
  if (desktopShot) {
    await pageA.screenshot({ path: desktopShot, fullPage: true });
  }
  const mobileShot = getEvidenceFilePath('browser-mobile.png');
  if (mobileShot) {
    await pageA.setViewportSize({ width: 390, height: 844 });
    await pageA.screenshot({ path: mobileShot, fullPage: true });
  }

  assert.deepEqual(errors, []);
  console.log('BROWSER_CHECKS', results.length, 'UNHANDLED_ERRORS', errors.length);
  writeEvidenceJson('browser-results.json', {
    checks: results,
    errors,
  });
} finally {
  await browser.close();
}
