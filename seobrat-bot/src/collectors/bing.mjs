import { finiteNumber } from '../reliability.mjs';

async function bingCall(fetchImpl, method, siteUrl, apiKey) {
  const params = new URLSearchParams({
    siteUrl,
    apikey: apiKey,
  });
  const url = `https://ssl.bing.com/webmaster/api.svc/json/${method}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}`, data: null };
    const rows = data?.d ?? data;
    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object')) {
      return { ok: false, error: 'Некорректный ответ Bing API', data: null };
    }
    return { ok: true, data: rows };
  } catch (err) {
    return {
      ok: false,
      error: err.name === 'AbortError' ? 'Таймаут Bing API' : 'Ошибка запроса Bing API',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function collectBingWebmaster(
  config,
  { db = null, fetchImpl = globalThis.fetch, force = false } = {}
) {
  if (!config.bingApiKey) {
    return { status: 'not_configured', reason: 'Не задан BING_API_KEY' };
  }

  const siteUrl = `${config.siteUrl}/`;
  const cacheKey = `bing:v2:${siteUrl}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const [trafficRes, queriesRes, crawlRes, feedsRes] = await Promise.all([
    bingCall(fetchImpl, 'GetRankAndTrafficStats', siteUrl, config.bingApiKey),
    bingCall(fetchImpl, 'GetQueryStats', siteUrl, config.bingApiKey),
    bingCall(fetchImpl, 'GetCrawlStats', siteUrl, config.bingApiKey),
    bingCall(fetchImpl, 'GetFeeds', siteUrl, config.bingApiKey),
  ]);

  if (!trafficRes.ok && !crawlRes.ok && !queriesRes.ok) {
    return {
      status: 'error',
      reason: trafficRes.error || crawlRes.error || queriesRes.error || 'Bing API error',
    };
  }

  const trafficRows = Array.isArray(trafficRes.data) ? trafficRes.data.slice(-28) : [];
  const clicks = trafficRows.reduce((sum, r) => sum + finiteNumber(r.Clicks), 0);
  const impressions = trafficRows.reduce((sum, r) => sum + finiteNumber(r.Impressions), 0);

  const topQueries = (Array.isArray(queriesRes.data) ? queriesRes.data : [])
    .slice()
    .sort((a, b) => finiteNumber(b.Impressions) - finiteNumber(a.Impressions))
    .slice(0, 6)
    .map((q) => ({
      query: q.Query || '',
      clicks: finiteNumber(q.Clicks),
      impressions: finiteNumber(q.Impressions),
      position: finiteNumber(q.AvgImpressionPosition),
    }));

  const crawlRows = Array.isArray(crawlRes.data) ? crawlRes.data : [];
  const latestCrawl = crawlRows[crawlRows.length - 1] || {};
  const feeds = (Array.isArray(feedsRes.data) ? feedsRes.data : []).map((f) => ({
    url: f.Url || '',
    status: f.Status || '',
    urlCount: finiteNumber(f.UrlCount),
  }));

  const result = {
    status: 'ok',
    fetchedAt: Date.now(),
    clicks28d: trafficRes.ok ? clicks : null,
    impressions28d: trafficRes.ok ? impressions : null,
    topQueries,
    crawl: {
      inIndex: crawlRes.ok ? finiteNumber(latestCrawl.InIndex) : null,
      crawledPages: crawlRes.ok ? finiteNumber(latestCrawl.CrawledPages) : null,
      crawlErrors: crawlRes.ok ? finiteNumber(latestCrawl.CrawlErrors) : null,
    },
    feeds,
    fromCache: false,
  };

  if (db && [trafficRes, queriesRes, crawlRes, feedsRes].every((response) => response.ok)) {
    db.setCache(cacheKey, result, 600);
  }
  return result;
}
