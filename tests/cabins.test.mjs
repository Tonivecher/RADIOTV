import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CABINS_CONFIG, HUB_SERVICES, SERVICES_CATALOG } from '../src/constants/cabins.ts';

const links = JSON.parse(readFileSync(new URL('../server/affiliate-links.json', import.meta.url), 'utf8'));
const base = process.env.RADIOTV_TEST_URL;
const preview = !!process.env.RADIOTV_PREVIEW_API;
const get = path => fetch(base + path, { redirect: 'manual' });

test('six bilingual guides, one hub and the server use the same services', () => {
  assert.deepEqual(CABINS_CONFIG.map(c => c.steps.length), [4, 4, 3, 4, 3, 4, 0]);
  const usage = new Map();
  for (const [i, cabin] of CABINS_CONFIG.entries()) {
    assert.equal(cabin.number, '0' + (i + 1));
    for (const step of cabin.steps) {
      assert(step.services.length);
      for (const locale of ['ru', 'en']) assert(step.title[locale] && step.body[locale]);
      for (const slug of step.services) {
        assert(Object.hasOwn(SERVICES_CATALOG, slug));
        assert(Object.hasOwn(links, slug));
        assert.equal(new URL(links[slug].url).protocol, 'https:');
        if (!usage.has(slug)) usage.set(slug, new Set());
        usage.get(slug).add(i + 1);
      }
    }
  }
  assert.equal(usage.size, 14);
  assert.deepEqual([...usage.keys()].sort(), Object.keys(links).sort());
  assert.deepEqual([...usage.keys()].sort(), Object.keys(SERVICES_CATALOG).sort());
  assert.deepEqual(CABINS_CONFIG[6].services, HUB_SERVICES);
  assert.deepEqual(HUB_SERVICES.map(s => s.slug).sort(), [...usage.keys()].sort());
  for (const s of HUB_SERVICES) {
    assert.deepEqual(s.usedInCabins, [...usage.get(s.slug)]);
    assert.equal(s, SERVICES_CATALOG[s.slug]);
  }
});

test('allowlisted redirect records only validated, anonymous attribution', { skip: !base }, async () => {
  const db = new DatabaseSync(join(process.env.RADIOTV_TEST_DATA_DIR, 'radiotv.sqlite'), { readOnly: true });
  try {
    assert.deepEqual(db.prepare('PRAGMA table_info(cabin_clicks)').all().map(row => row.name),
      ['id', 'slug', 'cabin', 'step', 'locale', 'created_at']);
    const clicks = () => db.prepare('SELECT * FROM cabin_clicks ORDER BY id').all();
    const before = clicks().length;
    for (const path of ['unknown', 'constructor', '__proto__', 'https://example.org/', 'https%3A%2F%2Fexample.org', 'tonivpn/extra']) {
      const response = await get('/go/' + path);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get('location'), null);
    }
    for (const query of ['cabin=8', 'cabin=1.5', 'cabin=1&cabin=2', 'step=1', 'cabin=7&step=1',
      'cabin=3&step=4', 'cabin=1&step=nope', 'cabin=0', 'locale=x']) {
      assert.equal((await get('/go/tonivpn?' + query)).status, 400, query);
    }
    assert.equal(clicks().length, before);
    assert.equal((await get('/server/affiliate-links.json')).status, 404);
    for (const query of ['cabin=1&step=1', 'cabin=7&locale=ru&url=https://example.org/', 'cabin=1&step=1&locale=en']) {
      const response = await get('/go/tonivpn?' + query);
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('location'), new URL(links.tonivpn.url).href);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    const rows = clicks().slice(before);
    const stats = await (await get('/api/cabins/stats')).json();
    if (preview) {
      assert.equal(rows.length, 0);
      assert.deepEqual(stats.clicks, []);
      return;
    }
    assert.deepEqual(rows.map(r => [r.slug, r.cabin, r.step, r.locale]), [
      ['tonivpn', 1, '1', null], ['tonivpn', 7, null, 'ru'], ['tonivpn', 1, '1', 'en'],
    ]);
    assert(rows.every(row => row.created_at > 0));
    assert.deepEqual(stats.clicks, [
      { cabin: 1, slug: 'tonivpn', clicks: 2 },
      { cabin: 7, slug: 'tonivpn', clicks: 1 },
    ]);
  } finally {
    db.close();
  }
});

test('local config reloads without leaking its notes or redirect targets', { skip: !base || preview }, async () => {
  const file = join(process.env.RADIOTV_TEST_DATA_DIR, 'affiliate-links.json');
  assert.equal(process.env.RADIOTV_AFFILIATE_LINKS, file);
  const updated = {
    ...links,
    suno: { url: 'https://suno.com/?ref=local-test', promoCode: 'LOCAL-ONLY', note: 'private' },
    invalid: { url: 'javascript:void(0)' },
  };
  writeFileSync(file, JSON.stringify(updated));
  const result = await get('/go/suno?cabin=2&step=2');
  assert.equal(result.status, 302);
  assert.equal(result.headers.get('location'), updated.suno.url);
  assert.equal((await get('/go/invalid')).status, 404);
  const promos = await (await get('/api/cabins/promos')).json();
  assert.equal(promos.suno, 'LOCAL-ONLY');
  assert(Object.values(promos).every(p => typeof p === 'string'));
  writeFileSync(file, JSON.stringify(links));
  assert.equal((await get('/go/suno')).headers.get('location'), new URL(links.suno.url).href);
});
