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
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.Message || `HTTP ${res.status}`;
      return { ok: false, error: msg, data: null };
    }
    return { ok: true, data: data?.d ?? data };
  } catch (err) {
    return {
      ok: false,
      error: err.name === 'AbortError' ? 'Таймаут Bing API' : err.message,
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
  const cacheKey = `bing:${siteUrl}`;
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
  const clicks = trafficRows.reduce((sum, r) => sum + Number(r.Clicks || 0), 0);
  const impressions = trafficRows.reduce((sum, r) => sum + Number(r.Impressions || 0), 0);

  const topQueries = (Array.isArray(queriesRes.data) ? queriesRes.data : [])
    .slice()
    .sort((a, b) => Number(b.Impressions || 0) - Number(a.Impressions || 0))
    .slice(0, 6)
    .map((q) => ({
      query: q.Query || '',
      clicks: Number(q.Clicks || 0),
      impressions: Number(q.Impressions || 0),
      position: Number(q.AvgImpressionPosition || 0),
    }));

  const crawlRows = Array.isArray(crawlRes.data) ? crawlRes.data : [];
  const latestCrawl = crawlRows[crawlRows.length - 1] || {};
  const feeds = (Array.isArray(feedsRes.data) ? feedsRes.data : []).map((f) => ({
    url: f.Url || '',
    status: f.Status || '',
    urlCount: Number(f.UrlCount || 0),
  }));

  const result = {
    status: 'ok',
    fetchedAt: Date.now(),
    clicks28d: clicks,
    impressions28d: impressions,
    topQueries,
    crawl: {
      inIndex: Number(latestCrawl.InIndex || 0),
      crawledPages: Number(latestCrawl.CrawledPages || 0),
      crawlErrors: Number(latestCrawl.CrawlErrors || 0),
    },
    feeds,
    fromCache: false,
  };

  if (db) {
    db.setCache(cacheKey, result, 600);
  }
  return result;
}
