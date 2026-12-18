import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { solvePow } from './helpers.mjs';

const base = process.env.RADIOTV_TEST_URL;
const dataDir = process.env.RADIOTV_TEST_DATA_DIR;
if (!base || new URL(base).hostname !== '127.0.0.1' || !dataDir ||
    path.basename(dataDir) !== 'shared-proxy-data' || process.env.RADIOTV_DATA_DIR !== dataDir) {
  throw new Error('Shared proxy checks require the isolated loopback test server');
}

function forwarded(label, verified = false) {
  const address = `198.51.100.${label}`;
  return { 'X-Forwarded-For': verified ? address : `${address}, 127.0.0.1` };
}

async function login(label, input, verified = false) {
  const headers = forwarded(label, verified);
  const response = await fetch(`${base}/api/auth/challenge`, { headers });
  assert.equal(response.status, 200);
  const challenge = await response.json();
  return fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...input,
      challengeId: challenge.challengeId,
      nonce: solvePow(challenge.prefix, challenge.difficulty),
    }),
  });
}

test('shared proxy admits simultaneous listeners beyond the normal per-IP cap', async () => {
  const controller = new AbortController();
  const shared = [];
  const verified = [];
  try {
    for (let i = 1; i <= 18; i++) {
      const response = await fetch(`${base}/api/radio/events`, {
        headers: forwarded(i), signal: controller.signal,
      });
      assert.equal(response.status, 200);
      shared.push(response);
    }
    for (let i = 1; i <= 17; i++) {
      const response = await fetch(`${base}/api/radio/events`, {
        headers: forwarded(99, true), signal: controller.signal,
      });
      assert.equal(response.status, i === 17 ? 429 : 200);
      if (response.ok) verified.push(response);
      else await response.json();
    }
    const state = await (await fetch(`${base}/api/radio/channels`)).json();
    assert.equal(state.totalListenersCount, 34);
  } finally {
    controller.abort();
    await Promise.allSettled([...shared, ...verified].map((res) => res.body.cancel()));
  }
});

test('the verified IP quota is enforced while multiple independent shared-proxy listeners can enter', async () => {
  for (let i = 1; i <= 6; i++) {
    const response = await login(i, { guest: true });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.isGuest, true);
  }
  for (let i = 1; i <= 6; i++) {
    const response = await login(50, { guest: true }, true);
    assert.equal(response.status, i === 6 ? 429 : 200);
    await response.json();
  }
});

test('wrong PINs from changing claimed and verified IPs consume the same account budget', async () => {
  const registered = await login(1, { callsign: 'Proxy_test', pin: '372918' });
  assert.equal(registered.status, 200);
  await registered.json();
  for (let i = 1; i <= 5; i++) {
    const denied = await login(i, { callsign: 'proxy_TEST', pin: '918273' }, i % 2 === 0);
    assert.equal(denied.status, 401);
    await denied.json();
  }
  const throttled = await login(11, { callsign: 'Proxy_test', pin: '918273' }, true);
  assert.equal(throttled.status, 429);
  assert(Number(throttled.headers.get('retry-after')) > 0);
  await throttled.json();
  const independent = await login(12, { callsign: 'Other_proxy_test', pin: '372918' });
  assert.equal(independent.status, 200);
  await independent.json();
});

test('guest creation recovers when all short callsigns are already reserved', async () => {
  const database = new DatabaseSync(path.join(dataDir, 'radiotv.sqlite'));
  const insert = database.prepare(`
    INSERT INTO users (id, callsign, pin_hash, pin_salt, avatar_color, is_guest, created_at, last_seen_at)
    VALUES (?, ?, '', '', '#123456', 1, 0, 0) ON CONFLICT(callsign) DO NOTHING
  `);
  database.exec('BEGIN');
  try {
    for (const prefix of ['SELECTOR', 'ETHER', 'SUB', 'VINYL', 'DUB']) {
      for (let suffix = 100; suffix <= 999; suffix++) {
        const name = `${prefix}-${suffix}`;
        insert.run(`fixture-${name}`, name);
      }
    }
    database.exec('COMMIT');
  } finally {
    database.close();
  }
  const guest = await login(61, { guest: true }, true);
  assert.equal(guest.status, 200);
  const { user, token } = await guest.json();
  assert.match(user.callsign, /-[0-9a-f]{10}$/);
  assert.equal(user.isGuest, true);
  const me = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.id, user.id);
});
