import { finiteNumber } from '../reliability.mjs';

async function yandexFetch(fetchImpl, url, token, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: {
        Authorization: `OAuth ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}`, data: null };
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, status: res.status, error: 'Некорректный ответ Яндекс API', data: null };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err.name === 'AbortError' ? 'Таймаут Яндекс API' : 'Ошибка запроса Яндекс API',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function periodToYandexDate1(period) {
  if (period === '1d') return 'yesterday';
  if (period === '30d') return '29daysAgo';
  return '6daysAgo';
}

export async function collectYandexMetrika(
  config,
  period = '7d',
  { db = null, fetchImpl = globalThis.fetch, force = false } = {}
) {
  if (!config.yandexOauthToken) {
    return { status: 'not_configured', reason: 'Не задан YANDEX_OAUTH_TOKEN' };
  }
  if (!config.yandexMetrikaId) {
    return { status: 'not_configured', reason: 'Не задан YANDEX_METRIKA_ID' };
  }

  const cacheKey = `ym:${config.yandexMetrikaId}:v3:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const date1 = periodToYandexDate1(period);
  const date2 = period === '1d' ? 'yesterday' : 'today';
  const id = encodeURIComponent(config.yandexMetrikaId);

  const summaryUrl =
    `https://api-metrika.yandex.net/stat/v1/data?ids=${id}` +
    `&metrics=ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:pageDepth,ym:s:avgVisitDurationSeconds` +
    `&date1=${date1}&date2=${date2}`;

  const sourcesUrl =
    `https://api-metrika.yandex.net/stat/v1/data?ids=${id}` +
    `&metrics=ym:s:visits,ym:s:users,ym:s:bounceRate,ym:s:avgVisitDurationSeconds&dimensions=ym:s:lastsignTrafficSource` +
    `&date1=${date1}&date2=${date2}&limit=8`;

  const devicesUrl =
    `https://api-metrika.yandex.net/stat/v1/data?ids=${id}` +
    `&metrics=ym:s:visits&dimensions=ym:s:deviceCategory` +
    `&date1=${date1}&date2=${date2}&limit=5`;

  const goalsListUrl = `https://api-metrika.yandex.net/management/v1/counter/${id}/goals`;

  const [summaryRes, sourcesRes, devicesRes, goalsListRes] = await Promise.all([
    yandexFetch(fetchImpl, summaryUrl, config.yandexOauthToken),
    yandexFetch(fetchImpl, sourcesUrl, config.yandexOauthToken),
    yandexFetch(fetchImpl, devicesUrl, config.yandexOauthToken),
    yandexFetch(fetchImpl, goalsListUrl, config.yandexOauthToken),
  ]);

  if (!summaryRes.ok) {
    return { status: 'error', reason: summaryRes.error };
  }

  const totals = summaryRes.data?.totals;
  if (!Array.isArray(totals) || totals.length < 5) {
    return { status: 'error', reason: 'В ответе Метрики нет итогов' };
  }

  // Fetch reaches for up to 20 configured counter goals (Metrika API metric cap per request)
  let goals = [];
  const rawGoals = Array.isArray(goalsListRes.data?.goals) ? goalsListRes.data.goals.slice(0, 20) : [];
  if (rawGoals.length > 0) {
    const goalMetrics = rawGoals.map((g) => `ym:s:goal${g.id}reaches`).join(',');
    const goalsStatUrl =
      `https://api-metrika.yandex.net/stat/v1/data?ids=${id}` +
      `&metrics=${encodeURIComponent(goalMetrics)}&date1=${date1}&date2=${date2}`;
    const goalsStatRes = await yandexFetch(fetchImpl, goalsStatUrl, config.yandexOauthToken);
    const goalTotals = goalsStatRes.ok && Array.isArray(goalsStatRes.data?.totals)
      ? goalsStatRes.data.totals
      : [];
    goals = rawGoals.map((g, idx) => ({
      id: g.id,
      name: g.name,
      reaches: goalsStatRes.ok ? finiteNumber(goalTotals[idx], null) : null,
    }));
  }

  const result = {
    status: 'ok',
    period,
    fetchedAt: Date.now(),
    summary: {
      visits: finiteNumber(totals[0]),
      users: finiteNumber(totals[1]),
      bounceRate: finiteNumber(totals[2]),
      pageDepth: finiteNumber(totals[3]),
      avgDurationSec: finiteNumber(totals[4]),
    },
    sources: (Array.isArray(sourcesRes.data?.data) ? sourcesRes.data.data : []).map((row) => ({
      id: String(row.dimensions?.[0]?.id || '').toLowerCase(),
      name: row.dimensions?.[0]?.name || 'Другое',
      visits: finiteNumber(row.metrics?.[0]),
      users: finiteNumber(row.metrics?.[1]),
      bounceRate: finiteNumber(row.metrics?.[2], null),
      avgDurationSec: finiteNumber(row.metrics?.[3], null),
    })),
    devices: (Array.isArray(devicesRes.data?.data) ? devicesRes.data.data : []).map((row) => ({
      name: row.dimensions?.[0]?.name || 'Другое',
      visits: finiteNumber(row.metrics?.[0]),
    })),
    goals,
    fromCache: false,
  };

  if (db) {
    db.setCache(cacheKey, result, 300);
  }
  return result;
}

export async function collectYandexWebmaster(
  config,
  { db = null, fetchImpl = globalThis.fetch, force = false } = {}
) {
  if (!config.yandexOauthToken) {
    return { status: 'not_configured', reason: 'Не задан YANDEX_OAUTH_TOKEN' };
  }

  if (!config.yandexWebmasterHost) return { status: 'not_configured', reason: 'Не задан YANDEX_WEBMASTER_HOST' };
  const cacheKey = `yw:v2:${config.yandexWebmasterHost}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const userRes = await yandexFetch(
    fetchImpl,
    'https://api.webmaster.yandex.net/v4/user',
    config.yandexOauthToken
  );
  if (!userRes.ok || !userRes.data?.user_id) {
    return { status: 'error', reason: userRes.error || 'Не получен user_id Вебмастера' };
  }

  const userId = encodeURIComponent(String(userRes.data.user_id));
  const hostId = encodeURIComponent(config.yandexWebmasterHost);
  const hostBase = `https://api.webmaster.yandex.net/v4/user/${userId}/hosts/${hostId}`;

  const [summaryRes, diagRes] = await Promise.all([
    yandexFetch(fetchImpl, `${hostBase}/summary`, config.yandexOauthToken),
    yandexFetch(fetchImpl, `${hostBase}/diagnostics`, config.yandexOauthToken),
  ]);

  if (!summaryRes.ok) {
    if (summaryRes.status === 403 || summaryRes.status === 404) {
      const hostsRes = await yandexFetch(
        fetchImpl,
        `https://api.webmaster.yandex.net/v4/user/${userId}/hosts`,
        config.yandexOauthToken
      );
      if (hostsRes.ok && Array.isArray(hostsRes.data?.hosts)) {
        const host = hostsRes.data.hosts.find(
          (item) => item.host_id === config.yandexWebmasterHost
        );
        if (host) {
          const fallback = {
            status: 'ok',
            fetchedAt: Date.now(),
            verified: Boolean(host.verified),
            hostUrl: host.unicode_host_url || host.ascii_host_url || config.siteUrl,
            limitedScope: summaryRes.status === 403,
            notLoadedYet: summaryRes.status === 404,
            sqi: null,
            searchablePages: null,
            excludedPages: null,
            siteProblems: {},
            activeProblems: [],
            fromCache: false,
          };
          if (db) db.setCache(cacheKey, fallback, 600);
          return fallback;
        }
      }
    }
    return { status: 'error', reason: summaryRes.error };
  }

  const s = summaryRes.data;
  if (!['sqi', 'searchable_pages_count', 'excluded_pages_count'].some((key) => key in s)) {
    return { status: 'error', reason: 'В ответе Вебмастера нет итогов' };
  }
  const rawProblems = diagRes.ok && diagRes.data?.problems ? diagRes.data.problems : {};
  const activeProblems = Object.entries(rawProblems)
    .filter(([, v]) => v && v.state === 'PRESENT')
    .map(([code, v]) => ({
      code,
      severity: v.severity || 'POSSIBLE_PROBLEM',
      lastStateUpdate: v.last_state_update || null,
    }));

  const result = {
    status: 'ok',
    fetchedAt: Date.now(),
    sqi: finiteNumber(s.sqi),
    searchablePages: finiteNumber(s.searchable_pages_count),
    excludedPages: finiteNumber(s.excluded_pages_count),
    siteProblems: s.site_problems || {},
    activeProblems,
    diagnosticsAvailable: diagRes.ok,
    fromCache: false,
  };

  if (db) {
    db.setCache(cacheKey, result, 600);
  }
  return result;
}
