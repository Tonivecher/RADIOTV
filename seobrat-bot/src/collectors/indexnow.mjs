const INDEXNOW_ENDPOINTS = [
  { name: 'Яндекс IndexNow', url: 'https://yandex.com/indexnow' },
  { name: 'IndexNow Global (Bing/Seznam)', url: 'https://api.indexnow.org/indexnow' },
];

export function getIndexNowPayload(config) {
  const key = config.indexNowKey;
  if (!/^[a-z0-9-]{8,128}$/i.test(key ?? '')) return null;
  let site;
  try {
    site = new URL(config.siteUrl);
  } catch {
    return null;
  }
  if (site.protocol !== 'https:' || site.username || site.password ||
      site.pathname !== '/' || site.search || site.hash) return null;
  return {
    host: site.hostname,
    key,
    keyLocation: `${site.origin}/${key}.txt`,
    urlList: [`${site.origin}/`, `${site.origin}/?lang=ru`],
  };
}

export async function pingIndexNow(config, { fetchImpl = globalThis.fetch } = {}) {
  const payload = getIndexNowPayload(config);
  if (!payload) return { status: 'not_configured', reason: 'IndexNow не настроен' };
  const results = await Promise.all(INDEXNOW_ENDPOINTS.map(async ({ name, url }) => {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000),
      });
      const ok = res.status === 200 || res.status === 202;
      const detail = res.status === 202 ? 'HTTP 202 (принято в очередь)'
        : res.status === 200 ? 'HTTP 200 (принято)' : `HTTP ${res.status}`;
      return { name, ok, status: res.status, detail };
    } catch (error) {
      return {
        name, ok: false, status: 0,
        detail: error.name === 'TimeoutError' ? 'таймаут' : 'Ошибка запроса',
      };
    }
  }));

  return {
    status: results.every((r) => r.ok) ? 'ok' : results.some((r) => r.ok) ? 'partial' : 'error',
    fetchedAt: Date.now(),
    urls: payload.urlList,
    results,
  };
}
