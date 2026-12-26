import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from '../src/config.mjs';
import { BotDatabase } from '../src/db.mjs';
import { SeoBratBot } from '../src/bot.mjs';
import { BotScheduler } from '../src/scheduler.mjs';
import { pollTelegram } from '../src/polling.mjs';
import { TelegramApi, TelegramError, splitTelegramHtml, truncateHtmlSafe } from '../src/telegram.mjs';

globalThis.fetch = () => { throw new Error('Tests require an injected fetch'); };

const owner = 100001;
const approved = 100002;
const logger = { warn() {}, error() {} };
const config = loadConfig({
  OWNER_IDS: String(owner), TELEGRAM_BOT_TOKEN: 'synthetic-token',
  SITE_URL: 'https://radio.example.invalid', INDEXNOW_KEY: 'synthetic-key',
}, { loadEnvFile: false });
const day = '2026-12-21';
const monday = Date.parse(day + 'T09:34:00+03:00');

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'seobrat-runtime-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function callback(id, data, chat = { id, type: 'private' }) {
  return { callback_query: { id: 'synthetic-callback', from: { id }, message: { message_id: 1, chat }, data } };
}

function message(id, text, chat = { id, type: 'private' }) {
  return { message: { from: { id }, message_id: 1, chat, text } };
}

function mocks() {
  const calls = [];
  const api = Object.fromEntries([
    'sendMessage', 'editMessageText', 'answerCallbackQuery', 'sendChatAction', 'setMessageReaction',
  ].map((method) => [method, async (...args) => { calls.push({ method, args }); return true; }]));
  return { api, calls };
}

test('invalid owners fail closed before startup changes or network calls', (t) => {
  for (const ownerIds of [undefined, '', 'abc', '10x', '10,@name', '10,', '0', '-1', '1e3', '9007199254740992']) {
    assert.throws(() => loadConfig({ OWNER_IDS: ownerIds }, { loadEnvFile: false }), /OWNER_IDS/);
  }
  assert.deepEqual(loadConfig({ OWNER_IDS: ' 18, 19,18 ' }, { loadEnvFile: false }).ownerIds, [18, 19]);
  const dir = temp(t);
  cpSync(fileURLToPath(new URL('../src', import.meta.url)), join(dir, 'src'), { recursive: true });
  const result = spawnSync(process.execPath, ['src/index.mjs'], {
    cwd: dir,
    env: { OWNER_IDS: '88888817,bad', TELEGRAM_BOT_TOKEN: 'synthetic-token' },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid or missing OWNER_IDS/);
  assert.doesNotMatch(result.stderr, /88888817|synthetic-token/);
});

test('private chat gates run before access checks and owner actions validate inputs', async () => {
  const db = new BotDatabase();
  try {
    const { api, calls } = mocks();
    const bot = new SeoBratBot({ config, db, api, logger, username: 'testbot' });
    for (const type of ['group', 'supergroup', 'channel']) {
      const group = { id: -1, type };
      await bot.handleUpdate(message(owner, '/settings', group));
      await bot.handleUpdate(callback(owner, 'settings:toggle_digest', group));
    }
    await bot.handleUpdate({ callback_query: { id: 'inline', from: { id: owner }, data: 'settings:toggle_digest' } });
    await bot.handleUpdate(message(owner, '/settings', { id: approved, type: 'private' }));
    await bot.handleUpdate(message(owner, '/settings@otherbot'));
    assert.equal(calls.length, 0);
    assert.deepEqual(db.listUsers(), []);
    assert.deepEqual(db.listAllSettings(), []);
    await bot.handleUpdate(callback(owner, 'approve:abc'));
    await bot.handleUpdate(callback(owner, 'approve:9007199254740999'));
    await bot.handleUpdate(callback(owner, 'approve:1'));
    assert.equal(db.getUser(1), null);
    db.upsertUser({ userId: approved, role: 'approved' });
    await bot.handleUpdate(callback(approved, 'settings:toggle_alerts'));
    assert.equal(db.getSettings(approved).alerts_enabled, 1);
    assert.match(calls.at(-1).args[1].text, /владелец/);
    await bot.handleUpdate(message(owner, '/settings@testbot'));
    assert.ok(calls.some(({ method }) => method === 'sendMessage'));
    assert.equal(bot.prepareUpdate({ update_id: 1, ...message(owner, 'synthetic-secret') }).message.text, '?');
  } finally {
    db.close();
  }
});

test('indexing requires an owner confirmation and the cooldown survives a fresh bot instance', async () => {
  const db = new BotDatabase();
  try {
    const { api, calls } = mocks();
    let submissions = 0;
    const collectors = {
      pingIndexNow: async () => { submissions++; return { status: 'ok', urls: [] }; },
      collectSeoHealth: async () => ({ status: 'error' }),
      collectGscReport: async () => ({ status: 'error' }),
      collectYandexWebmaster: async () => ({ status: 'error' }),
      collectBingWebmaster: async () => ({ status: 'error' }),
    };
    let bot = new SeoBratBot({ config, db, api, collectors, logger });
    db.upsertUser({ userId: approved, role: 'approved' });
    await bot.handleUpdate(callback(approved, 'seo:indexnow'));
    assert.equal(submissions, 0);
    await bot.handleUpdate(callback(owner, 'seo:indexnow'));
    const confirm = calls.at(-1).args[2].reply_markup.inline_keyboard[0][0].callback_data;
    await bot.handleUpdate(callback(approved, confirm));
    assert.equal(submissions, 0);
    await Promise.all([bot.handleUpdate(callback(owner, confirm)), bot.handleUpdate(callback(owner, confirm))]);
    assert.equal(submissions, 1);
    db.resetNav(owner, 'seo:indexnow');
    await bot.handleUpdate(callback(owner, 'nav:back'));
    await bot.buildScreen('seo:indexnow', owner);
    assert.equal(submissions, 1);
    bot = new SeoBratBot({ config, db, api, collectors, logger });
    await bot.handleUpdate(callback(owner, 'seo:indexnow'));
    const next = calls.at(-1).args[2].reply_markup.inline_keyboard[0][0].callback_data;
    await bot.handleUpdate(callback(owner, next));
    assert.equal(submissions, 1);
  } finally {
    db.close();
  }
});

test('PageSpeed remeasures explicitly and Clarity repeat clicks respect its cache', async () => {
  const db = new BotDatabase();
  try {
    const { api } = mocks();
    const requested = [];
    const capture = (name) => async (_config, _db, { force }) => {
      requested.push([name, force]);
      return { status: 'error' };
    };
    const bot = new SeoBratBot({
      config, db, api, logger, collectors: {
        collectPageSpeed: capture('speed'), collectClarity: capture('clarity'),
      },
    });
    for (const data of ['ux:speed', 'ux:speed:refresh', 'ux:clarity', 'ux:clarity']) {
      await bot.handleUpdate(callback(owner, data));
    }
    assert.deepEqual(requested, [['speed', false], ['speed', true], ['clarity', false], ['clarity', false]]);
  } finally {
    db.close();
  }
});

test('Telegram retries only bounded and safe cases, honours 429 and conceals errors', async () => {
  const token = 'secret-token';
  const markup = { inline_keyboard: [[{ text: 'button', callback_data: 'test', style: 'danger' }]] };
  const makeError = (code, description, parameters) =>
    Response.json({ ok: false, error_code: code, description, parameters }, { status: code });
  const payloads = [];
  const brokenKeyboard = new TelegramApi(token, {
    fetchImpl: async (_, { body }) => {
      payloads.push(JSON.parse(body));
      return makeError(400, "can't parse reply keyboard: " + token);
    },
  });
  await assert.rejects(brokenKeyboard.sendMessage(owner, 'Test', { reply_markup: markup }), (error) =>
    error instanceof TelegramError && error.code === 400 && !error.message.includes(token) && error.description === undefined);
  assert.equal(payloads.length, 2);
  assert.equal(payloads[1].reply_markup.inline_keyboard[0][0].style, undefined);
  payloads.length = 0;
  await assert.rejects(brokenKeyboard.sendMessage(owner, 'Test', { reply_markup: { inline_keyboard: [[{ text: '' }]] } }));
  assert.equal(payloads.length, 1);

  let attempts = 0;
  const waitTimes = [];
  const network = new TelegramApi(token, {
    wait: async (ms) => { waitTimes.push(ms); },
    fetchImpl: async (url) => { attempts++; throw new Error(url + '/internal/path'); },
  });
  await assert.rejects(network.sendMessage(owner, 'Test'), (error) =>
    error.kind === 'network' && !JSON.stringify(error).includes(token) && !error.message.includes('/internal/path'));
  assert.equal(attempts, 1);
  await assert.rejects(network.getMe());
  assert.deepEqual(waitTimes, [500, 1000]);
  assert.equal(attempts, 4);

  attempts = 0;
  const rateLimited = new TelegramApi(token, {
    wait: async (ms) => { waitTimes.push(ms); },
    fetchImpl: async () => {
      attempts++;
      return makeError(429, token, { retry_after: 180 });
    },
  });
  await assert.rejects(rateLimited.getUpdates(), { code: 429, retryAfterMs: 180_000 });
  await assert.rejects(rateLimited.sendMessage(owner, 'Test'), { code: 429 });
  assert.equal(attempts, 1);

  const shortWaits = [];
  const repeated = new TelegramApi(token, {
    wait: async (ms) => { shortWaits.push(ms); },
    fetchImpl: async () => makeError(429, token, { retry_after: 1 }),
  });
  await assert.rejects(repeated.sendMessage(owner, 'Test'), { code: 429 });
  assert.equal(shortWaits.length, 2);
  assert.ok(shortWaits.every((ms) => ms > 0 && ms <= 1000));
});

test('long HTML splits without dropping text, entities or emoji sequences', async () => {
  const family = '👩‍👩‍👧‍👦';
  const body = ('Ж &amp; ' + family + ' 🧑🏽 ').repeat(300);
  const html = '<blockquote><b><code>' + body + '</code></b></blockquote>';
  const strip = (part) => part.replace(/<\/?(?:blockquote|b|code)>/g, '');
  for (const limit of [100, 103, 105, 119, 145]) {
    const parts = splitTelegramHtml(html, limit);
    assert.equal(parts.map(strip).join(''), body);
    for (const part of parts) {
      assert.ok(part.length <= limit);
      assert.ok(part.isWellFormed());
      assert.ok(part.endsWith('</code></b></blockquote>'));
      assert.ok(!strip(part).replaceAll(family, '').includes('\u200d'));
    }
    const truncated = truncateHtmlSafe(html, limit);
    assert.ok(truncated.length <= limit && truncated.isWellFormed());
    assert.match(truncated, /…<\/code><\/b><\/blockquote>$/);
  }
  const sent = [];
  const api = new TelegramApi('test-token', { fetchImpl: async (_, options) => {
    sent.push(JSON.parse(options.body));
    return Response.json({ ok: true, result: { message_id: sent.length } });
  } });
  await api.sendMessage(owner, html, { reply_markup: { inline_keyboard: [] } });
  assert.ok(sent.length > 1);
  assert.equal(sent.map(({ text }) => strip(text)).join(''), body);
  assert.equal(sent[0].reply_markup, undefined);
  assert.ok(sent.at(-1).reply_markup);
});

test('polling persists unprocessed work, keeps chat order, and aborts the next poll on shutdown', { timeout: 5000 }, async (t) => {
  const dbFile = join(temp(t), 'bot.sqlite');
  let db = new BotDatabase(dbFile);
  const stop = new AbortController();
  const slow = Promise.withResolvers();
  const fast = Promise.withResolvers();
  const polling = Promise.withResolvers();
  const handled = [];
  const chatId = (update) => update.chat;
  let call = 0;
  const api = {
    async getUpdates({ offset, signal }) {
      if (++call === 1) {
        assert.equal(offset, 0);
        return [{ update_id: 10, chat: owner }, { update_id: 11, chat: owner }];
      }
      if (call === 2) {
        assert.equal(offset, 12);
        return [{ update_id: 12, chat: approved }, { update_id: 13, chat: null }];
      }
      assert.equal(offset, 14);
      polling.resolve();
      await sleep(60_000, undefined, { signal });
    },
  };
  const bot = {
    prepareUpdate: (update) => update,
    getUpdateChatId: chatId,
    async handleUpdate(update) {
      handled.push(update.update_id);
      if (update.update_id === 10) await slow.promise;
      if (update.update_id === 12) fast.resolve();
    },
  };
  const running = pollTelegram({ api, botId: 1, bot, db, signal: stop.signal, logger });
  await Promise.all([fast.promise, polling.promise]);
  assert.deepEqual(handled, [10, 12]);
  stop.abort();
  slow.resolve();
  await running;
  db.close();
  db = new BotDatabase(dbFile);
  try {
    assert.equal(db.getPollOffset(1), 14);
    db.acceptUpdates(1, [{ update_id: 12, chat: approved }], chatId, (update) => update);
    assert.deepEqual(db.pendingUpdates(1, 200).map(({ update_id }) => update_id), [11]);
    assert.equal(db.getPollOffset(1, Date.now() + 6 * 86400_000), 0);
    assert.throws(() => db.acceptUpdates(1, [{ update_id: 14, chat: owner }, {}], chatId, (update) => update));
    assert.equal(db.getPollOffset(1), 14);
    assert.equal(db.pendingUpdates(1, 200).length, 1);
  } finally {
    db.close();
  }
});

test('polling honours retry_after and exits on a Telegram conflict', async () => {
  const db = new BotDatabase();
  let requests = 0;
  const waits = [];
  try {
    await assert.rejects(pollTelegram({
      bot: {}, botId: 1, db, logger,
      wait: async (ms) => { waits.push(ms); },
      api: { async getUpdates() {
        if (++requests === 1) throw new TelegramError('rate_limit', 429, 60_000);
        throw new TelegramError('conflict', 409);
      } },
    }), { code: 409 });
    assert.equal(requests, 2);
    assert.deepEqual(waits, [60_000]);
  } finally {
    db.close();
  }
});

test('legacy settings and alerts do not re-send on restart; approved users keep their digests', async (t) => {
  const dbFile = join(temp(t), 'legacy.sqlite');
  const old = new DatabaseSync(dbFile);
  old.exec("CREATE TABLE chat_settings (chat_id INTEGER PRIMARY KEY, tone TEXT DEFAULT 'live', digest_enabled INTEGER DEFAULT 1, digest_hour_msk INTEGER DEFAULT 9, digest_minute_msk INTEGER DEFAULT 30, weekly_enabled INTEGER DEFAULT 1, alerts_enabled INTEGER DEFAULT 1, last_digest_date TEXT DEFAULT '', last_weekly_key TEXT DEFAULT '');");
  old.exec("CREATE TABLE watchdog_state (check_key TEXT PRIMARY KEY, status TEXT NOT NULL, detail TEXT DEFAULT '', last_alert_at INTEGER DEFAULT 0, updated_at INTEGER NOT NULL);");
  old.prepare('INSERT INTO chat_settings (chat_id, last_digest_date, last_weekly_key) VALUES (?, ?, ?)').run(owner, day, '2026-W52');
  old.prepare('INSERT INTO watchdog_state VALUES (?, ?, ?, ?, ?)').run('site_home', 'fail', '', monday - 60000, monday - 60000);
  old.close();
  let db = new BotDatabase(dbFile);
  const digest = [];
  const alerts = [];
  let failing = true;
  let failOwnerDelivery = true;
  const scheduler = () => new BotScheduler({
    config, db, logger,
    api: { async sendMessage(id) {
      alerts.push(id);
      if (failOwnerDelivery) throw new Error('synthetic send failure');
    } },
    sendDigestForChat: async (id, period) => { digest.push([id, period]); },
    collectors: {
      collectSeoHealth: async () => ({ checks: [{ key: 'home_en', status: failing ? 'fail' : 'ok' }] }),
      collectRadioStats: async () => ({ status: 'ok', api: { ttfbMs: 12 } }),
    },
  });
  try {
    db.upsertUser({ userId: approved, role: 'approved' });
    db.updateSettings(approved, { weekly_enabled: 0 });
    let botScheduler = scheduler();
    await botScheduler.tickDigest(monday);
    await botScheduler.runWatchdog(monday);
    assert.deepEqual(digest, [[approved, '1d']]);
    assert.deepEqual(alerts, []);
    db.close();

    db = new BotDatabase(dbFile);
    botScheduler = scheduler();
    await botScheduler.tickDigest(monday + 60000);
    await botScheduler.runWatchdog(monday + 60000);
    assert.deepEqual(digest, [[approved, '1d']]);
    assert.deepEqual(alerts, []);

    const cooldownElapsed = monday + 6 * 3600_000;
    await botScheduler.runWatchdog(cooldownElapsed);
    assert.equal(db.getWatchdogState(owner + ':site_home').last_alert_at, monday - 60000);
    failOwnerDelivery = false;
    await botScheduler.runWatchdog(cooldownElapsed + 60_000);
    assert.equal(db.getWatchdogState(owner + ':site_home').last_alert_at, cooldownElapsed + 60_000);
    failing = false;
    await botScheduler.runWatchdog(cooldownElapsed + 120_000);
    assert.deepEqual(alerts, [owner, owner, owner]);
    assert.equal(db.getWatchdogState(owner + ':site_home').status, 'ok');
  } finally {
    db.close();
  }
});

test('digest resumes from the first undelivered part and marks the date after delivery', async (t) => {
  const dbFile = join(temp(t), 'digest.sqlite');
  let db = new BotDatabase(dbFile);
  const sent = [];
  let fail = true;
  const makeScheduler = () => {
    const api = {
      async sendChatAction() {},
      async sendMessagePart(_id, text) {
        if (sent.length === 1 && fail) throw new Error('synthetic failure');
        sent.push(text);
      },
    };
    const bot = new SeoBratBot({ config, db, api, logger });
    bot.buildScreen = async () => ({ html: '<b>' + 'X'.repeat(8100) + '</b>' });
    return new BotScheduler({ config, db, api, logger, sendDigestForChat: (...args) => bot.sendDigestForChat(...args) });
  };
  try {
    db.updateSettings(owner, { weekly_enabled: 0 });
    const first = makeScheduler();
    await Promise.all([first.tickDigest(monday), first.tickDigest(monday)]);
    assert.equal(sent.length, 1);
    assert.equal(db.getSettings(owner).last_digest_date, '');
    assert.equal(db.getDigestDelivery(owner, day).nextPart, 1);
    db.close();
    db = new BotDatabase(dbFile);
    fail = false;
    const next = makeScheduler();
    await next.tickDigest(monday + 60_000);
    await next.tickDigest(monday + 120_000);
    assert.equal(sent.length, 3);
    assert.equal(sent.join('').match(/X/g).length, 8100);
    assert.equal(db.getSettings(owner).last_digest_date, day);
  } finally {
    db.close();
  }
});

test('entrypoint handles SIGTERM, restarts at the stored offset and never sends group reports', { timeout: 8000 }, async (t) => {
  const dir = temp(t);
  cpSync(fileURLToPath(new URL('../src', import.meta.url)), join(dir, 'src'), { recursive: true });
  const dbPath = join(dir, 'runtime.sqlite');
  const db = new BotDatabase(dbPath);
  db.updateSettings(owner, { digest_enabled: 0, weekly_enabled: 0, alerts_enabled: 0 });
  db.close();

  const updates = [
    { update_id: 100, ...message(owner, '/settings', { id: -9, type: 'supergroup' }) },
    { update_id: 101, ...message(owner, '/settings') },
  ];
  writeFileSync(join(dir, 'telegram-stub.mjs'), [
    "import { setTimeout as sleep } from 'node:timers/promises';",
    'let sent = 0;',
    'const restart = process.env.TEST_RESTART === "yes";',
    'globalThis.fetch = async (value, { body, signal }) => {',
    '  const url = new URL(value);',
    '  if (url.hostname !== "api.telegram.org") throw new Error("Unstubbed request");',
    '  const method = url.pathname.split("/").at(-1);',
    '  const args = JSON.parse(body);',
    '  let result = true;',
    '  if (method === "getMe") result = { id: 17, username: "test_bot" };',
    '  else if (method === "sendMessage") {',
    '    console.log("send " + args.chat_id);',
    '    sent++;',
    '    result = { message_id: sent };',
    '  } else if (method === "getUpdates") {',
    '    if (!restart && args.offset === 0) result = ' + JSON.stringify(updates) + ';',
    '    else {',
    '      console.log("offset " + args.offset);',
    '      await sleep(60000, undefined, { signal });',
    '    }',
    '  } else if (!["sendChatAction", "setMessageReaction"].includes(method)) {',
    '    console.log("Unexpected Telegram method");',
    '  }',
    '  return Response.json({ ok: true, result });',
    '};',
  ].join('\n'));

  const launch = async (restart) => {
    const child = spawn(process.execPath, ['--import', './telegram-stub.mjs', 'src/index.mjs'], {
      cwd: dir,
      env: {
        OWNER_IDS: String(owner), TELEGRAM_BOT_TOKEN: 'synthetic-token',
        SITE_URL: 'https://site.example.invalid',
        BOT_DB_PATH: dbPath, TEST_RESTART: restart ? 'yes' : 'no',
      },
    });
    t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); });
    let stdout = '';
    let stderr = '';
    let stopped = false;
    child.stderr.on('data', (data) => { stderr += data; });
    child.stdout.on('data', (data) => {
      stdout += data;
      if (!stopped && stdout.includes('offset 102') && (restart || stdout.includes('send ' + owner))) {
        stopped = true;
        child.kill('SIGTERM');
      }
    });
    assert.deepEqual(await once(child, 'close'), [0, null], stderr);
    assert.ok(stopped);
    assert.doesNotMatch(stdout, /Unexpected Telegram method|send -9/);
    assert.doesNotMatch(stderr, /synthetic-token|database is not open/);
    return stdout;
  };
  assert.match(await launch(false), /send 100001/);
  assert.doesNotMatch(await launch(true), /send /);
});

test('weekly digest catches up after Monday and retries only a failed recipient', async () => {
  const db = new BotDatabase();
  try {
    db.upsertUser({ userId: approved, role: 'approved' });
    for (const id of [owner, approved]) db.updateSettings(id, { digest_enabled: 0 });
    const attempts = [];
    let fail = true;
    const scheduler = new BotScheduler({
      config, db, api: {}, logger,
      sendDigestForChat: async (id, period, _heading, { summaryCache }) => {
        attempts.push({ id, period, summaryCache });
        if (id === owner && fail) throw new Error('test delivery failure');
      },
    });
    await scheduler.tickDigest(monday);
    assert.deepEqual(attempts, []);
    const tuesday = monday + 86400_000;
    await scheduler.tickDigest(tuesday);
    assert.deepEqual(attempts.map(({ id, period }) => [id, period]), [[owner, '7d'], [approved, '7d']]);
    assert.equal(attempts[0].summaryCache, attempts[1].summaryCache);
    assert.equal(db.getSettings(approved).last_weekly_key, '2026-W52');
    assert.equal(db.getSettings(owner).last_weekly_key, '');
    fail = false;
    await scheduler.tickDigest(tuesday + 60_000);
    assert.deepEqual(attempts.map(({ id }) => id), [owner, approved, owner]);
    assert.equal(db.getSettings(owner).last_weekly_key, '2026-W52');
  } finally {
    db.close();
  }
});

test('replaying an interrupted settings callback after restart does not toggle the value twice', async (t) => {
  const dbPath = join(temp(t), 'bot.sqlite');
  const update = { update_id: 35, ...callback(owner, 'settings:toggle_digest') };
  const makeBot = (db) => new SeoBratBot({ config, db, api: mocks().api, logger });
  let db = new BotDatabase(dbPath);
  try {
    let bot = makeBot(db);
    db.acceptUpdates(10, [update], (input) => bot.getUpdateChatId(input), (input) => bot.prepareUpdate(input));
    await bot.handleUpdate(update, { botId: 10, updateId: 35 });
    assert.equal(db.getSettings(owner).digest_enabled, 0);
    db.close();

    db = new BotDatabase(dbPath);
    bot = makeBot(db);
    const [queued] = db.pendingUpdates(10, 1);
    await bot.handleUpdate(JSON.parse(queued.payload), { botId: 10, updateId: queued.update_id });
    assert.equal(db.getSettings(owner).digest_enabled, 0);
    db.finishUpdate(10, 35);
    assert.equal(db.db.prepare('SELECT count(*) AS n FROM telegram_mutations').get().n, 0);
  } finally {
    db.close();
  }
});
