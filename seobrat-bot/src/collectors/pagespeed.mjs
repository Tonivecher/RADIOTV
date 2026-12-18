const PSI_CACHE_TTL_SEC = 3600;

function extractStrategyResult(json) {
  const lighthouse = json?.lighthouseResult;
  if (!lighthouse) return null;

  const categories = lighthouse.categories || {};
  const audits = lighthouse.audits || {};

  const scoreOf = (key) => {
    const raw = categories[key]?.score;
    return typeof raw === 'number' ? Math.round(raw * 100) : null;
  };

  const vitals = {
    lcp: audits['largest-contentful-paint']?.displayValue || null,
    cls: audits['cumulative-layout-shift']?.displayValue || null,
    fcp: audits['first-contentful-paint']?.displayValue || null,
    tbt: audits['total-blocking-time']?.displayValue || null,
    ttfb: audits['server-response-time']?.displayValue || null,
  };

  const opportunities = Object.values(audits)
    .filter((a) => {
      if (!a || typeof a.score !== 'number' || a.score >= 0.9) return false;
      const savingsMs = Number(a.details?.overallSavingsMs || 0);
      const savingsBytes = Number(a.details?.overallSavingsBytes || 0);
      return a.details?.type === 'opportunity' || savingsMs >= 100 || savingsBytes >= 50_000;
    })
    .sort((a, b) => {
      const aMs = Number(a.details?.overallSavingsMs || 0);
      const bMs = Number(b.details?.overallSavingsMs || 0);
      if (bMs !== aMs) return bMs - aMs;
      return (a.score ?? 1) - (b.score ?? 1);
    })
    .slice(0, 3)
    .map((a) => ({
      id: a.id,
      title: a.title,
      displayValue: a.displayValue || '',
      savingsMs: Math.round(Number(a.details?.overallSavingsMs || 0)),
      savingsKb: Math.round(Number(a.details?.overallSavingsBytes || 0) / 1024),
    }));

  return {
    scores: {
      performance: scoreOf('performance'),
      seo: scoreOf('seo'),
      accessibility: scoreOf('accessibility'),
      bestPractices: scoreOf('best-practices'),
    },
    vitals,
    opportunities,
  };
}

async function runSinglePsi(config, strategy, fetchImpl) {
  const params = new URLSearchParams({
    url: `${config.siteUrl}/`,
    strategy,
  });
  for (const cat of ['performance', 'seo', 'accessibility', 'best-practices']) {
    params.append('category', cat);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetchImpl(
      `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params.toString()}`,
      { redirect: 'error', headers: config.psiApiKey ? { 'X-Goog-Api-Key': config.psiApiKey } : {}, signal: controller.signal }
    );
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.lighthouseResult) {
      const msg = res.ok ? 'Некорректный ответ PageSpeed API' : `HTTP ${res.status}`;
      return { status: 'error', reason: msg };
    }
    return { status: 'ok', ...extractStrategyResult(json) };
  } catch (err) {
    return {
      status: 'error',
      reason: err.name === 'AbortError' ? 'Таймаут PageSpeed API' : 'Ошибка запроса PageSpeed API',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function collectPageSpeed(
  config,
  db,
  { fetchImpl = globalThis.fetch, force = false } = {}
) {
  const cacheKey = `psi:${config.siteUrl}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) {
      return { ...cached.data, fromCache: true, cacheAgeSec: cached.ageSec };
    }
  }

  const [mobile, desktop] = await Promise.all([
    runSinglePsi(config, 'mobile', fetchImpl),
    runSinglePsi(config, 'desktop', fetchImpl),
  ]);

  const ok = mobile.status === 'ok' || desktop.status === 'ok';
  const payload = {
    status: ok ? 'ok' : 'error',
    reason: ok ? null : mobile.reason || desktop.reason || 'Не удалось получить данные PageSpeed',
    fetchedAt: Date.now(),
    mobile,
    desktop,
    fromCache: false,
  };

  if (ok && db) {
    db.setCache(cacheKey, payload, PSI_CACHE_TTL_SEC);
  }
  return payload;
}
