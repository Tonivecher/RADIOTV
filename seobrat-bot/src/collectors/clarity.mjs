// Strict 4-hour cache respects Microsoft Clarity's 10 req/day quota.
const CLARITY_CACHE_TTL_SEC = 4 * 3600;
const inFlight = new WeakMap();

function quotaResult(db, cacheKey) {
  const stale = db?.getStaleCache(cacheKey);
  return stale ? {
    ...stale.data, fromCache: true, stale: true,
    notice: 'Достигнут дневной лимит Clarity (10 запросов/сутки), показан последний кэш.',
  } : { status: 'error', reason: 'Лимит Clarity API (10 запросов/сутки) исчерпан' };
}

function extractMetricEntries(rawList, metricNames) {
  if (!Array.isArray(rawList)) return [];
  const lowerSet = new Set(metricNames.map((n) => n.toLowerCase()));
  const found = rawList.find((item) => lowerSet.has(String(item?.metricName || '').toLowerCase()));
  return Array.isArray(found?.information) ? found.information : [];
}

function sumField(entries, keys) {
  let sum = 0;
  for (const row of entries) {
    for (const k of keys) {
      if (row && row[k] !== undefined && row[k] !== null && row[k] !== '') {
        const num = Number(row[k]);
        if (Number.isFinite(num)) {
          sum += num;
          break;
        }
      }
    }
  }
  return sum;
}

function parseClarityPayload(raw) {
  const list = Array.isArray(raw) ? raw : [];

  const trafficInfo = extractMetricEntries(list, ['Traffic']);
  const scrollInfo = extractMetricEntries(list, ['ScrollDepth']);
  const rageInfo = extractMetricEntries(list, ['RageClickCount']);
  const deadInfo = extractMetricEntries(list, ['DeadClickCount']);
  const quickbackInfo = extractMetricEntries(list, ['QuickbackClick']);
  const excessiveScrollInfo = extractMetricEntries(list, ['ExcessiveScroll']);
  const deviceInfo = extractMetricEntries(list, ['Device']);
  const countryInfo = extractMetricEntries(list, ['Country']);

  const totalSessions = sumField(trafficInfo, ['totalSessionCount', 'sessionsCount']);
  const distinctUsers = sumField(trafficInfo, ['distantUserCount', 'distinctUserCount', 'usersCount']);
  const pagesPerSession =
    trafficInfo.length > 0
      ? Number(trafficInfo[0]?.pagesPerSessionPercentage ?? trafficInfo[0]?.pagesPerSession ?? 0)
      : 0;

  const avgScrollDepth =
    scrollInfo.length > 0
      ? Number(scrollInfo[0]?.averageScrollDepth ?? scrollInfo[0]?.scrollDepth ?? 0)
      : 0;

  const rageClicks = sumField(rageInfo, ['subTotal', 'sessionsCount', 'count']);
  const deadClicks = sumField(deadInfo, ['subTotal', 'sessionsCount', 'count']);
  const quickbacks = sumField(quickbackInfo, ['subTotal', 'sessionsCount', 'count']);
  const excessiveScroll = sumField(excessiveScrollInfo, ['subTotal', 'sessionsCount', 'count']);

  const devices = deviceInfo
    .map((d) => ({
      name: d.name || d.device || 'Other',
      sessions: Number(d.sessionsCount ?? d.subTotal ?? 0),
    }))
    .filter((d) => d.sessions > 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 5);

  const countries = countryInfo
    .map((c) => ({
      name: c.name || c.country || 'Other',
      sessions: Number(c.sessionsCount ?? c.subTotal ?? 0),
    }))
    .filter((c) => c.sessions > 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 5);

  return {
    days: 3,
    totalSessions,
    distinctUsers,
    pagesPerSession,
    avgScrollDepth,
    frustration: {
      rageClicks,
      deadClicks,
      quickbacks,
      excessiveScroll,
    },
    devices,
    countries,
  };
}

export async function collectClarity(
  config,
  db,
  { fetchImpl = globalThis.fetch, force = false } = {}
) {
  if (!config.clarityApiToken) {
    return { status: 'not_configured', reason: 'Не задан CLARITY_API_TOKEN' };
  }

  const cacheKey = `clarity:${config.clarityProjectId}:3d`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) {
      return { ...cached.data, fromCache: true, cacheAgeSec: cached.ageSec };
    }
  }

  const quotaKey = cacheKey + ':quota';
  if (db?.getCache(quotaKey)) return quotaResult(db, cacheKey);
  if (!inFlight.has(config)) {
    inFlight.set(config, requestClarity(config, db, cacheKey, quotaKey, fetchImpl)
      .finally(() => inFlight.delete(config)));
  }
  return inFlight.get(config);
}

async function requestClarity(config, db, cacheKey, quotaKey, fetchImpl) {
  const url = 'https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=3';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.clarityApiToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (res.status === 429) {
      const seconds = Number(res.headers?.get?.('retry-after'));
      db?.setCache(quotaKey, true, seconds > 0 && Number.isFinite(seconds) ? Math.min(seconds, 86400) : 3600);
      return quotaResult(db, cacheKey);
    }

    const json = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(json)) {
      return { status: 'error', reason: `Clarity HTTP ${res.status}` };
    }

    const parsed = parseClarityPayload(json);
    const result = {
      status: 'ok',
      fetchedAt: Date.now(),
      ...parsed,
      fromCache: false,
    };

    if (db) {
      db.setCache(cacheKey, result, CLARITY_CACHE_TTL_SEC);
    }
    return result;
  } catch (err) {
    if (db) {
      const stale = db.getStaleCache(cacheKey);
      if (stale) {
        return { ...stale.data, fromCache: true, stale: true };
      }
    }
    return {
      status: 'error',
      reason: err.name === 'AbortError' ? 'Таймаут Clarity API' : 'Ошибка запроса Clarity API',
    };
  } finally {
    clearTimeout(timer);
  }
}
