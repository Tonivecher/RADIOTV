import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { build } from 'esbuild';
import { publishEdgeSync, withSyncLock } from '../server/sync-edge.mjs';
import { buildStreamUrlsForSet, runEdgeHealthChecks } from '../server/mediaEdge.mjs';
import { getCachedAudioInfo } from '../server/media.mjs';

const freshName = 'a'.repeat(64) + '.m4a';
const staleName = 'b'.repeat(64) + '.m4a';
const foreignName = 'abc.m4a';
const execFileAsync = promisify(execFile);

test('edge inventory verifies before publication and never prunes after upload or verification failure', async () => {
  for (const failure of ['upload', 'inventory', 'verify', 'publish', 'space', 'empty']) {
    const calls = [];
    let inventoryCount = 0;
    const run = publishEdgeSync(failure === 'empty' ? [] : [{ filename: freshName, size: 20 }], {
      minFreeBytes: 10,
      inventory: async () => {
        calls.push('inventory');
        if (++inventoryCount === 2 && failure === 'inventory') throw Error('inventory failed');
        const remoteFiles = new Map([[staleName, 20]]);
        if (inventoryCount === 2 && failure !== 'verify') remoteFiles.set(freshName, 20);
        return { availBytes: failure === 'space' ? 20 : 100, remoteFiles };
      },
      upload: async () => {
        calls.push('upload');
        if (failure === 'upload') throw Error('upload failed');
      },
      publish: async () => {
        calls.push('publish');
        if (failure === 'publish') throw Error('publish failed');
      },
      remove: async () => calls.push('remove'),
    });
    if (failure === 'empty') {
      assert.equal(await run, false);
      assert.deepEqual(calls, []);
    } else {
      await assert.rejects(run);
      assert(!calls.includes('remove'), failure);
      if (failure !== 'publish') assert(!calls.includes('publish'), failure);
    }
  }
});

test('retirement starts after successful upload and only cleans cache-owned names past TTL', async () => {
  const calls = [];
  let now = 100;
  const remoteFiles = new Map([[staleName, 20], [foreignName, 10]]);
  let manifest;
  const run = () => publishEdgeSync([{ filename: freshName, size: 20 }], {
    minFreeBytes: 10, clock: () => now, retireAfterMs: 200, previous: manifest,
    inventory: async () => ({ availBytes: 100, remoteFiles: new Map(remoteFiles) }),
    upload: async (names) => {
      assert.deepEqual(names, [freshName]);
      remoteFiles.set(freshName, 20);
      now = 1000;
    },
    publish: async (data) => {
      calls.push('publish');
      manifest = data;
      assert.deepEqual(data.files, [freshName]);
    },
    remove: async (names) => {
      calls.push('remove');
      assert.deepEqual(names, [staleName]);
      for (const name of names) remoteFiles.delete(name);
    },
  });
  assert(await run());
  assert.equal(manifest.retiredAt[staleName], 1000);
  now = 1199;
  assert(await run());
  assert(remoteFiles.has(staleName));
  now = 1200;
  assert(await run());
  assert(!remoteFiles.has(staleName));
  assert(remoteFiles.has(foreignName));
  assert.deepEqual(calls, ['publish', 'publish', 'publish', 'remove']);
});

test('sync lock prevents overlap and the OS releases it when the owner dies', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'radiotv-lock-test-'));
  const lockPath = path.join(directory, 'sync-lock.sqlite');
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { withSyncLock } from ${JSON.stringify(new URL('../server/sync-edge.mjs', import.meta.url).href)};
    await withSyncLock(process.argv[1], async () => {
      process.stdout.write('locked');
      setInterval(() => {}, 1000);
      await new Promise(() => {});
    });
  `, lockPath], { stdio: ['ignore', 'pipe', 'ignore'] });
  const exited = once(child, 'exit');
  try {
    const acquired = await Promise.race([
      once(child.stdout, 'data').then(([value]) => value.toString()),
      exited.then(() => 'closed'),
    ]);
    assert.equal(acquired, 'locked');
    assert.equal(await withSyncLock(lockPath, () => assert.fail('Overlapping worker ran')), false);
    child.kill('SIGKILL');
    await exited;
    assert.equal(await withSyncLock(lockPath, () => {}), true);
  } finally {
    child.kill('SIGKILL');
    await exited;
    await rm(directory, { recursive: true, force: true });
  }
});

test('stopping a running pre-bake kills its subprocess and removes the partial output', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'radiotv-ffmpeg-test-'));
  try {
    await writeFile(path.join(directory, 'ffmpeg'), `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(process.argv.at(-1), 'partial');
fs.writeFileSync(process.env.TEST_PID_FILE, String(process.pid));
setTimeout(() => process.exit(2), 4500);
`, { mode: 0o700 });
    const input = path.join(directory, 'audio.wav');
    await writeFile(input, 'synthetic input');
    const script = `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import { readdir, readFile } from 'node:fs/promises';
      import { setTimeout as sleep } from 'node:timers/promises';
      const exists = fs.existsSync;
      fs.existsSync = (name) => String(name).endsWith('/ffmpeg') ? false : exists(name);
      const { startBackgroundPrebake, stopMediaWorkers } = await import(${JSON.stringify(new URL('../server/media.mjs', import.meta.url).href)});
      fs.existsSync = exists;
      startBackgroundPrebake(() => [{ id: 'synthetic', filepath: process.argv[1] }]);
      let pid;
      for (let i = 0; i < 80 && !pid; i++) {
        try { pid = Number(await readFile(process.env.TEST_PID_FILE, 'utf8')); } catch { await sleep(20); }
      }
      assert(pid, 'the fake ffmpeg must actually start');
      assert((await readdir(process.env.RADIOTV_AUDIO_CACHE)).some(name => name.startsWith('.tmp-')));
      await stopMediaWorkers();
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.deepEqual(await readdir(process.env.RADIOTV_AUDIO_CACHE), []);
    `;
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script, input], {
      env: {
        ...process.env,
        PATH: directory + path.delimiter + process.env.PATH,
        RADIOTV_AUDIO_CACHE: path.join(directory, 'cache'),
        RADIOTV_DISABLE_PREBAKE: '0',
        TEST_PID_FILE: path.join(directory, 'ffmpeg.pid'),
      },
      timeout: 6000, killSignal: 'SIGKILL',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('unhealthy and malformed edges leave an origin, and a recovered edge is advertised again', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'radiotv-edges-test-'));
  const server = createServer((req, res) => {
    res.writeHead(req.url === '/redirect' ? 302 : healthy ? 200 : 503, { Location: '/health' });
    res.end('local fixture');
  });
  let healthy = false;
  const keys = ['RADIOTV_AUDIO_CACHE', 'RADIOTV_MEDIA_SIGN_SECRET', 'RADIOTV_MEDIA_EDGES'];
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const filepath = path.join(directory, 'audio.wav');
    await writeFile(filepath, 'synthetic input');
    const cache = path.join(directory, 'cache');
    await mkdir(cache);
    process.env.RADIOTV_AUDIO_CACHE = cache;
    await writeFile(getCachedAudioInfo(filepath).targetPath, 'synthetic bake');
    process.env.RADIOTV_MEDIA_SIGN_SECRET = 'synthetic-edge-test';
    process.env.RADIOTV_MEDIA_EDGES = JSON.stringify([
      { id: 'bad', baseUrl: 'invalid' },
      { id: 'redirect', baseUrl: base, healthUrl: base + '/redirect', local: true },
      { id: 'test-edge', baseUrl: base, healthUrl: base + '/health', local: true },
    ]);
    const origin = '/api/radio/stream/ch-main?set=s-1';
    await runEdgeHealthChecks();
    await runEdgeHealthChecks();
    assert.deepEqual(buildStreamUrlsForSet({ filepath }, origin).map(({ id, url }) => [id, url]), [['origin', origin]]);
    healthy = true;
    await runEdgeHealthChecks();
    assert.deepEqual(buildStreamUrlsForSet({ filepath }, origin).map(({ id }) => id), ['test-edge']);
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test('unpinned streams are revalidated and a pinned origin always serves its selected set', async () => {
  const base = process.env.RADIOTV_TEST_URL;
  assert(base, 'Run with node tests/run.mjs --server-only');
  const state = await (await fetch(base + '/api/radio/state')).json();
  const live = await fetch(base + '/api/radio/stream/ch-main', { method: 'HEAD' });
  assert.equal(live.status, 200);
  assert.match(live.headers.get('cache-control'), /no-cache/);
  const pinned = '/api/radio/stream/ch-main?set=' + encodeURIComponent(state.broadcast.setId) + '&origin=1';
  const exact = await fetch(base + '/api/radio/stream-set/' + state.broadcast.setId, { method: 'HEAD' });
  const result = await fetch(base + pinned, { method: 'HEAD', redirect: 'manual' });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('etag'), exact.headers.get('etag'));
  assert.equal((await fetch(base + '/api/radio/stream/ch-main?set=missing', { method: 'HEAD' })).status, 404);
});

const root = new URL('../', import.meta.url);
const bundle = await build({
  absWorkingDir: root.pathname,
  stdin: { contents: `
    export * from './src/audio/mediaOperations';
    export * from './src/audio/liveSync';
    export * from './src/hooks/useAudioTransport';
    export * from './src/hooks/useRadioSession';
    export * from './src/hooks/useLiveRadioState';
    export * from './src/utils/pow';
    export * from './src/utils/sha256';
    export * from './src/utils/authRequest';
  `, resolveDir: root.pathname },
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'local-audio-mocks',
    setup(builder) {
      builder.onResolve({ filter: /^(react|.*\/dspEngine)$/ }, ({ path: specifier }) => ({
        path: specifier, namespace: 'test-mocks',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'test-mocks' }, ({ path: specifier }) => ({
        contents: specifier === 'react'
          ? 'export const {useRef, useEffect, useMemo, useCallback, useState} = globalThis.radioReactTest'
          : 'export const radioDsp = globalThis.radioDspTest',
      }));
    },
  }],
});
let activeRender;
const compare = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
globalThis.radioReactTest = {
  useState(initial) {
    const runtime = activeRender;
    const i = runtime.index++;
    if (!(i in runtime.slots)) runtime.slots[i] = typeof initial === 'function' ? initial() : initial;
    return [runtime.slots[i], (next) => {
      runtime.slots[i] = typeof next === 'function' ? next(runtime.slots[i]) : next;
    }];
  },
  useRef(current) {
    const i = activeRender.index++;
    return activeRender.slots[i] ??= { current };
  },
  useMemo(factory, deps) {
    const i = activeRender.index++;
    let last = activeRender.slots[i];
    if (!compare(deps, last?.deps)) last = activeRender.slots[i] = { deps, value: factory() };
    return last.value;
  },
  useCallback(factory, deps) {
    return globalThis.radioReactTest.useMemo(() => factory, deps);
  },
  useEffect(effect, deps) {
    const runtime = activeRender;
    const i = runtime.index++;
    const last = runtime.slots[i];
    if (!compare(deps, last?.deps)) runtime.effects.push(() => {
      last?.cleanup?.();
      runtime.slots[i] = { deps, cleanup: effect() };
    });
  },
};
const dspIntents = [];
globalThis.radioDspTest = {
  isRunning: () => true, isAttachedTo: () => true, dispose() {}, fadeOut() {},
  requestPlaybackAudioSession() {}, setBands() {}, setMacros() {}, setBypass() {},
  initAndAttach: () => true,
  resume: async () => true,
  setPlaybackIntent: (intent) => dspIntents.push(intent),
  subscribe: () => () => {},
};

const {
  authRequest, isMediaStalled, LiveClock, playMedia, sha256, solvePowChallenge, useAudioTransport, useLiveRadioState, useRadioSession, waitForMediaReady,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

class AudioDouble extends EventTarget {
  paused = true;
  ended = false;
  seeking = false;
  readyState = 4;
  duration = 180;
  currentTime = 42;
  playbackRate = 1;
  muted = false;
  playCount = 0;
  loadCount = 0;
  error = null;
  src = '';
  play = () => {
    this.paused = false;
    this.playCount++;
    return this.pendingPlay || Promise.resolve();
  };
  pause() { this.paused = true; }
  removeAttribute() { this.src = ''; }
  load() { this.loadCount++; }
}

function browserGlobals() {
  const previous = { window: globalThis.window, document: globalThis.document, HTMLMediaElement: globalThis.HTMLMediaElement };
  const doc = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' });
  globalThis.document = doc;
  globalThis.HTMLMediaElement = { HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2, HAVE_FUTURE_DATA: 3 };
  globalThis.window = Object.assign(new EventTarget(), {
    location: new URL('http://127.0.0.1/'), setTimeout, clearTimeout, setInterval, clearInterval,
  });
  return () => Object.assign(globalThis, previous);
}

test('media waits abort immediately and a timed-out play pauses the native element', async () => {
  const restore = browserGlobals();
  try {
    const audio = new AudioDouble();
    const operation = new AbortController();
    const waiting = waitForMediaReady(audio, () => false, operation.signal, 10_000);
    operation.abort();
    assert.equal(await waiting, false);
    audio.pendingPlay = new Promise(() => {});
    await assert.rejects(playMedia(audio, new AbortController().signal, 5), /timed out/);
    assert(audio.paused);
    audio.seeking = true;
    assert(isMediaStalled(audio, audio.currentTime));
    audio.seeking = false;
    assert(!isMediaStalled(audio, audio.currentTime));
  } finally {
    restore();
  }
});

function hookFixture() {
  const restore = browserGlobals();
  const direct = new AudioDouble();
  const dsp = new AudioDouble();
  const clock = new LiveClock();
  clock.observe('ch-main:s-1', 42, Date.now());
  const ref = (current) => ({ current });
  const params = {
    channelId: 'ch-main', channelIdRef: ref('ch-main'), anchorChannelRef: ref('ch-main'),
    currentSetIdRef: ref('s-1'), durationRef: ref(180), liveClock: clock, fetchInFlightRef: ref(false),
    isStateLoaded: true, stateChannelId: 'ch-main', broadcastSetId: 's-1',
    isDspBypassed: true, enteredRef: ref(true), bootVisibleRef: ref(false), bands: [], macros: { masterGain: 85 },
  };
  const runtime = { slots: [], index: 0, effects: [] };
  let transport;
  const render = () => {
    activeRender = runtime;
    runtime.index = 0;
    runtime.effects = [];
    transport = useAudioTransport(params);
    transport.audioRef.current = direct;
    transport.dspAudioRef.current = dsp;
    if (transport.audioSource) direct.src = new URL(transport.audioSource, window.location.href).href;
    if (transport.dspAudioSource) dsp.src = new URL(transport.dspAudioSource, window.location.href).href;
    for (const effect of runtime.effects) effect();
    return transport;
  };
  const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
  return {
    render, flush, params, direct, dsp, close() {
      for (const slot of runtime.slots) slot?.cleanup?.();
      restore();
    },
  };
}

test('rapid DSP re-enable cancels manual handoff and ignores late direct play resolution', async () => {
  const f = hookFixture();
  try {
    assert(await f.render().startPlayback());
    f.params.isDspBypassed = false;
    f.render();
    await f.flush();
    assert(f.direct.paused && !f.dsp.paused);
    let resolvePlay;
    f.direct.pendingPlay = new Promise((resolve) => { resolvePlay = resolve; });
    f.params.isDspBypassed = true;
    f.render();
    assert(!f.direct.paused);
    f.params.isDspBypassed = false;
    f.render();
    assert(f.direct.paused && !f.dsp.paused);
    resolvePlay();
    await f.flush();
    assert(f.direct.paused && !f.dsp.paused);
  } finally {
    f.close();
  }
});

test('cold direct handoff remains muted and resumes at the DSP position', async () => {
  const f = hookFixture();
  try {
    assert(await f.render().startPlayback());
    f.params.isDspBypassed = false;
    f.render();
    await f.flush();
    f.dsp.currentTime = 66;
    f.direct.currentTime = 0;
    f.direct.readyState = 0;
    f.params.isDspBypassed = true;
    f.render();
    assert(f.direct.muted && !f.dsp.paused);
    f.direct.readyState = 1;
    f.direct.dispatchEvent(new Event('loadedmetadata'));
    await f.flush();
    assert.equal(f.direct.currentTime, 66);
    assert(f.direct.muted && !f.dsp.paused);
    f.direct.readyState = 3;
    f.direct.dispatchEvent(new Event('canplay'));
    await f.flush();
    assert(!f.direct.paused && !f.direct.muted && f.dsp.paused);
  } finally {
    f.close();
  }
});

test('a permanently seeking primary is replaced and resumes at the same timestamp', async () => {
  const f = hookFixture();
  try {
    f.params.broadcastStreamUrls = [
      { id: 'primary', url: 'http://127.0.0.1/primary.m4a' },
      { id: 'origin', url: '/api/radio/stream/ch-main?origin=1' },
    ];
    assert(await f.render().startPlayback());
    f.direct.currentTime = 67;
    f.direct.seeking = true;
    const setTimeoutOriginal = window.setTimeout;
    const clearTimeoutOriginal = window.clearTimeout;
    let watchdog;
    window.setTimeout = (fn, delay) => {
      if (delay === 15000) {
        watchdog = fn;
        return -1;
      }
      return setTimeoutOriginal(fn, delay);
    };
    window.clearTimeout = (timer) => { if (timer !== -1) clearTimeoutOriginal(timer); };
    f.direct.dispatchEvent(new Event('seeking'));
    assert.equal(typeof watchdog, 'function');
    watchdog();
    f.direct.seeking = false;
    f.direct.currentTime = 0;
    const backup = f.render();
    assert.equal(backup.activeEdge.id, 'origin');
    backup.handleAudioLoadedMetadata();
    await f.flush();
    assert.equal(f.direct.currentTime, 67);
    assert(!f.direct.paused);
  } finally {
    f.close();
  }
});

test('signed URL refresh waits for the replacement source and resumes exactly once', async () => {
  const f = hookFixture();
  try {
    f.params.broadcastStreamUrl = 'http://127.0.0.1/old-signed.m4a';
    f.params.broadcastStreamUrls = [{ id: 'edge-test', url: f.params.broadcastStreamUrl }];
    let finish;
    f.params.fetchRadioState = () => new Promise((resolve) => { finish = resolve; });
    assert(await f.render().startPlayback());
    f.direct.error = new Error('expired');
    f.render().handleAudioError();
    const during = f.render();
    f.params.broadcastStreamUrls = [{ id: 'edge-test', url: 'http://127.0.0.1/fresh-signed.m4a' }];
    during.onBroadcastSynced('s-1');
    assert.equal(f.direct.playCount, 1);
    finish();
    await f.flush();
    f.direct.error = null;
    const loaded = f.render();
    assert.match(loaded.audioSource, /fresh-signed/);
    loaded.handleAudioLoadedMetadata();
    loaded.handleAudioLoadedMetadata();
    await f.flush();
    assert.equal(f.direct.playCount, 2);
    assert(!f.direct.paused);
  } finally {
    f.close();
  }
});

test('a refresh returning the same signed URL explicitly reloads the audio element', async () => {
  const f = hookFixture();
  try {
    const url = 'http://127.0.0.1/same-signed.m4a';
    f.params.broadcastStreamUrls = [{ id: 'edge-test', url }];
    f.params.fetchRadioState = async () => {};
    assert(await f.render().startPlayback());
    f.direct.error = new Error('temporary error');
    f.render().handleAudioError();
    await f.flush();
    const refreshed = f.render();
    assert.equal(refreshed.audioSource, url);
    assert.equal(f.direct.loadCount, 1);
    f.direct.error = null;
    refreshed.handleAudioLoadedMetadata();
    await f.flush();
    assert.equal(f.direct.playCount, 2);
  } finally {
    f.close();
  }
});

test('state from a failed edge cannot restart audio after a switch or explicit pause', async () => {
  const f = hookFixture();
  try {
    let finish;
    f.params.fetchRadioState = () => new Promise((resolve) => { finish = resolve; });
    assert(await f.render().startPlayback());
    f.direct.error = new Error('expired');
    f.render().handleAudioError();
    f.render().pausePlayback();
    f.render().prepareForChannelSwitch();
    f.params.channelId = f.params.stateChannelId = f.params.channelIdRef.current = 'ch-deep';
    f.params.broadcastSetId = f.params.currentSetIdRef.current = 's-2';
    finish();
    await f.flush();
    f.direct.error = null;
    f.render().handleAudioLoadedMetadata();
    assert(f.direct.paused);
    assert.equal(f.direct.playCount, 1);
  } finally {
    f.close();
  }
});

test('HTTP PoW matches Node SHA-256 and yields to cancellation', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  try {
    for (const sample of ['', 'abc', 'ночной эфир', 'a'.repeat(56), 'b'.repeat(1000)]) {
      assert.equal(sha256(new TextEncoder().encode(sample)), createHash('sha256').update(sample).digest('hex'));
    }
    const prefix = 'synthetic:';
    const result = await solvePowChallenge(prefix, 2);
    assert.match(result.hash, /^00/);
    assert.equal(result.hash, createHash('sha256').update(prefix + result.nonce).digest('hex'));
    const controller = new AbortController();
    const waiting = solvePowChallenge('cancel-sample:', 4, controller.signal);
    controller.abort();
    await assert.rejects(waiting, /abort/i);
  } finally {
    Object.defineProperty(globalThis, 'crypto', descriptor);
  }
});

test('auth deadline also aborts a stuck response body', async () => {
  const restore = browserGlobals();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, { signal }) => ({
      ok: true, json: () => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
    });
    await assert.rejects(authRequest('/api/auth/me', {}, 10), { name: 'TimeoutError' });
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test('restored auth is checked once, timeout unlocks retry, and POST 401 clears the live session', async () => {
  const restore = browserGlobals();
  const saved = { id: 'guest-test', callsign: 'fixture', token: 'test-token', avatarColor: '#112233', powVerified: true };
  const storage = new Map([['radiotv_session', JSON.stringify(saved)]]);
  const originalFetch = globalThis.fetch;
  const calls = [];
  const runtime = { slots: [], index: 0, effects: [] };
  window.localStorage = {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  window.setTimeout = (callback, ms) => setTimeout(callback, Math.min(ms, 20));
  const respond = (status) => new Response(JSON.stringify({ ok: status === 200 }), { status });
  const render = () => {
    activeRender = runtime;
    runtime.index = 0;
    runtime.effects = [];
    const result = useRadioSession();
    for (const effect of runtime.effects) effect();
    return result;
  };
  try {
    let chatCount = 0;
    globalThis.fetch = async (url, { signal }) => {
      calls.push(url);
      if (url === '/api/auth/me') return respond(200);
      if (++chatCount === 1) return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return respond(chatCount === 2 ? 200 : 401);
    };
    const first = render();
    await assert.rejects(first.postAction('chat', '/api/radio/chat', { text: 'fixture' }));
    await first.postAction('chat', '/api/radio/chat', { text: 'fixture' });
    await assert.rejects(first.postAction('chat', '/api/radio/chat', { text: 'fixture' }));
    assert.deepEqual(calls, ['/api/auth/me', '/api/radio/chat', '/api/radio/chat', '/api/radio/chat']);
    assert(!storage.has('radiotv_session'));
    assert(render().authModalOpen);

    storage.set('radiotv_session', JSON.stringify(saved));
    const restoredRuntime = { slots: [], index: 0, effects: [] };
    activeRender = restoredRuntime;
    const restored = useRadioSession();
    restoredRuntime.effects.forEach((effect) => effect());
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/auth/me');
      return respond(401);
    };
    await assert.rejects(restored.postAction('chat', '/api/radio/chat', { text: 'fixture' }));
    assert(!storage.has('radiotv_session'));
    assert.equal(restored.sessionRef.current, null);
    restoredRuntime.slots.forEach((slot) => slot?.cleanup?.());
  } finally {
    runtime.slots.forEach((slot) => slot?.cleanup?.());
    globalThis.fetch = originalFetch;
    restore();
  }
});

test('SSE first connected coalesces with initial state; repeat refreshes and channel switch invalidates old clock', async () => {
  const restore = browserGlobals();
  const originalFetch = globalThis.fetch;
  const originalEventSource = globalThis.EventSource;
  const sources = [];
  const calls = [];
  class Source extends EventTarget {
    constructor(url) {
      super();
      this.url = url;
      sources.push(this);
    }
    close() { this.closed = true; }
  }
  globalThis.EventSource = Source;
  globalThis.fetch = async (url) => {
    calls.push(url);
    const channel = new URL(url, window.location.href).searchParams.get('channel');
    return Response.json({
      ok: true, serverTime: Date.now(), channels: [{ id: channel }],
      broadcast: { setId: channel === 'ch-main' ? 's-1' : 's-2', durationSec: 180, positionSec: 42,
        streamUrl: '/api/radio/stream/' + channel },
    });
  };
  const runtime = { slots: [], index: 0, effects: [] };
  const synced = [];
  const reportSynced = (set) => synced.push(set);
  const render = () => {
    activeRender = runtime;
    runtime.index = 0;
    runtime.effects = [];
    const radio = useLiveRadioState({ onBroadcastSynced: reportSynced });
    runtime.effects.forEach((effect) => effect());
    return radio;
  };
  try {
    let radio = render();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(synced, ['s-1']);
    const original = sources[0];
    original.dispatchEvent(new Event('connected'));
    assert.equal(calls.length, 1);
    original.dispatchEvent(new Event('connected'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.length, 2);
    assert.deepEqual(synced, ['s-1', 's-1']);
    radio.switchChannelState('ch-deep');
    assert.equal(radio.liveClock.hasEstimate(), false);
    assert.equal(radio.currentSetIdRef.current, '');
    original.dispatchEvent(new Event('connected'));
    assert.equal(calls.length, 2);
    radio = render();
    assert(original.closed);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(radio.currentSetIdRef.current, 's-2');
  } finally {
    runtime.slots.forEach((slot) => slot?.cleanup?.());
    globalThis.fetch = originalFetch;
    globalThis.EventSource = originalEventSource;
    restore();
  }
});

test('Lite tolerates blocked history and Safari-like metadata, pins the set, and tries the next edge', async () => {
  const script = await readFile(new URL('../public/lite.js', import.meta.url), 'utf8');
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, { style: {}, dataset: {}, setAttribute() {}, toggleAttribute() {} });
    return elements.get(id);
  };
  const audio = new AudioDouble();
  elements.set('audio', audio);
  const buttons = ['ch-main', 'ch-deep', 'ch-afterglow'].map((channel) => ({
    ...get(channel), dataset: { channel },
  }));
  const storage = new Map();
  const context = {
    document: {
      getElementById: get, querySelectorAll: () => buttons,
      documentElement: {}, body: { dataset: {} },
    },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    navigator: {},
    URLSearchParams, URL, location: new URL('http://127.0.0.1/lite.html'),
    history: { replaceState() { throw new Error('sandbox'); } },
    fetch: async () => ({ ok: true, json: async () => ({ broadcast: {
      setId: 's-7', positionSec: 42, durationSec: 180,
      streamUrls: [{ id: 'edge', url: 'https://edge.invalid/set.m4a' }],
    } }) }),
    setInterval() {}, setTimeout() { return 1; }, clearTimeout() {}, AbortController,
  };
  vm.runInNewContext(script, context);
  for (let i = 0; i < 12; i++) await Promise.resolve();
  audio.duration = NaN;
  audio.currentTime = 0;
  get('play').onclick();
  await Promise.resolve();
  assert.equal(audio.src, 'https://edge.invalid/set.m4a');
  assert(audio.currentTime >= 42);
  audio.error = new Error('edge failed');
  audio.dispatchEvent(new Event('error'));
  assert.match(audio.src, /ch-main\?set=s-7&origin=1$/);
  get('language').onclick();
  assert.equal(storage.get('radiotv_lang'), 'ru');
});
