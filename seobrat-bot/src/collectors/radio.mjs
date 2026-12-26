import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { finiteNumber } from '../reliability.mjs';

async function fetchJsonWithTimeout(fetchImpl, url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const ttfbMs = Date.now() - started;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok && json !== null, status: res.status, ttfbMs, data: json };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ttfbMs: Date.now() - started,
      error: err.name === 'AbortError' ? 'Таймаут API радио' : 'Ошибка запроса API радио',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function readRadioDbStats(dbPath, nowMs = Date.now()) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return {
      status: 'not_configured',
      reason: 'База радио не настроена или недоступна',
    };
  }

  let radioDb;
  try {
    radioDb = new DatabaseSync(dbPath, { readOnly: true });
    radioDb.exec('PRAGMA busy_timeout = 1500');
    const since24h = nowMs - 24 * 60 * 60 * 1000;
    const since7d = nowMs - 7 * 24 * 60 * 60 * 1000;

    const usersRow = radioDb
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN is_guest = 0 THEN 1 ELSE 0 END) AS callsigns,
          SUM(CASE WHEN is_guest = 1 THEN 1 ELSE 0 END) AS guests,
          SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS active24h,
          SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS active7d
         FROM users
         WHERE id NOT GLOB 'u-seed-*'`
      )
      .get(since24h, since7d);

    const chatCounts = radioDb
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last24h,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last7d
         FROM chat_messages
         WHERE user_id NOT GLOB 'u-seed-*'`
      )
      .get(since24h, since7d);

    const latestChat = radioDb
      .prepare(
        `SELECT id, channel_id, callsign, text, set_code, set_timestamp_sec, created_at
         FROM chat_messages
         WHERE user_id NOT GLOB 'u-seed-*'
         ORDER BY created_at DESC
         LIMIT 5`
      )
      .all();

    const momentCounts = radioDb
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last24h,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last7d
         FROM waveform_moments
         WHERE user_id NOT GLOB 'u-seed-*'`
      )
      .get(since24h, since7d);

    const reactionsBreakdown = radioDb
      .prepare(
        `SELECT reaction_type, COUNT(*) AS count
         FROM waveform_moments
         WHERE user_id NOT GLOB 'u-seed-*'
         GROUP BY reaction_type
         ORDER BY count DESC`
      )
      .all();

    const topLikedMoments = radioDb
      .prepare(
        `SELECT m.id, m.set_id, COALESCE(s.short_code, m.set_id) AS set_code,
                m.callsign, m.timestamp_sec, m.reaction_type, m.comment,
                m.likes_count, m.created_at
         FROM waveform_moments m
         LEFT JOIN sets s ON s.id = m.set_id
         WHERE m.user_id NOT GLOB 'u-seed-*'
         ORDER BY m.likes_count DESC, m.created_at DESC
         LIMIT 5`
      )
      .all();

    const setsRow = radioDb.prepare('SELECT COUNT(*) AS count FROM sets').get();

    return {
      status: 'ok',
      setsCount: Number(setsRow?.count || 0),
      users: {
        total: Number(usersRow?.total || 0),
        callsigns: Number(usersRow?.callsigns || 0),
        guests: Number(usersRow?.guests || 0),
        active24h: Number(usersRow?.active24h || 0),
        active7d: Number(usersRow?.active7d || 0),
      },
      chat: {
        total: Number(chatCounts?.total || 0),
        last24h: Number(chatCounts?.last24h || 0),
        last7d: Number(chatCounts?.last7d || 0),
        latest: latestChat,
      },
      moments: {
        total: Number(momentCounts?.total || 0),
        last24h: Number(momentCounts?.last24h || 0),
        last7d: Number(momentCounts?.last7d || 0),
        reactionsBreakdown: reactionsBreakdown.map((r) => ({
          type: r.reaction_type,
          count: Number(r.count || 0),
        })),
        topLiked: topLikedMoments,
      },
    };
  } catch {
    return {
      status: 'error',
      reason: 'Ошибка чтения SQLite радио',
    };
  } finally {
    try {
      radioDb?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function collectRadioStats(config, { fetchImpl = globalThis.fetch } = {}) {
  const base = config.radioApiBase;
  if (!base) {
    return { status: 'not_configured', reason: 'Радио-API не подключён для этого проекта' };
  }
  const [healthRes, channelsRes, archiveRes] = await Promise.all([
    fetchJsonWithTimeout(fetchImpl, `${base}/api/health`),
    fetchJsonWithTimeout(fetchImpl, `${base}/api/radio/channels`),
    fetchJsonWithTimeout(fetchImpl, `${base}/api/radio/archive`),
  ]);

  const dbStats = readRadioDbStats(config.radioDbPath);

  const apiOk = healthRes.ok && Boolean(healthRes.data?.ok);
  const totalListeners = channelsRes.ok && channelsRes.data?.ok !== false ? finiteNumber(channelsRes.data?.totalListenersCount, null) : null;
  const channelsAvailable = totalListeners !== null && Array.isArray(channelsRes.data?.channels);
  const channels = channelsAvailable ? channelsRes.data.channels : [];
  const setsTotal =
    Number(archiveRes.data?.total ?? healthRes.data?.setsCount ?? dbStats.setsCount ?? 0);

  return {
    status: apiOk ? 'ok' : 'error',
    fetchedAt: Date.now(),
    api: {
      ok: apiOk,
      status: healthRes.status,
      ttfbMs: healthRes.ttfbMs,
      error: healthRes.error || (!apiOk ? `HTTP ${healthRes.status}` : null),
      service: healthRes.data?.service || config.name || 'Radio',
      mediaEdges: healthRes.data?.mediaEdges || null,
    },
    channels,
    channelsAvailable,
    totalListeners: channelsAvailable ? totalListeners : null,
    setsTotal,
    db: dbStats,
  };
}
