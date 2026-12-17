const INDEXNOW_ENDPOINTS = [
  { name: 'Яндекс IndexNow', url: 'https://yandex.com/indexnow' },
  { name: 'IndexNow Global (Bing/Seznam)', url: 'https://api.indexnow.org/indexnow' },
];

export async function pingIndexNow(config, { fetchImpl = globalThis.fetch } = {}) {
  const siteUrl = config.siteUrl;
  const host = new URL(siteUrl).hostname;
  const key = config.indexNowKey;
  const keyLocation = `${siteUrl}/${key}.txt`;
  const urlList = [`${siteUrl}/`, `${siteUrl}/?lang=ru`];

  const payload = {
    host,
    key,
    keyLocation,
    urlList,
  };

  const results = await Promise.all(
    INDEXNOW_ENDPOINTS.map(async (ep) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetchImpl(ep.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        const ok = res.status === 200 || res.status === 202;
        let detail = `HTTP ${res.status}`;
        if (!ok) {
          const text = (await res.text().catch(() => '')).slice(0, 120);
          if (text) detail += ` (${text})`;
        } else if (res.status === 202) {
          detail = 'HTTP 202 (принято в очередь)';
        } else {
          detail = 'HTTP 200 (принято)';
        }
        return { name: ep.name, endpoint: ep.url, ok, status: res.status, detail };
      } catch (err) {
        return {
          name: ep.name,
          endpoint: ep.url,
          ok: false,
          status: 0,
          detail: err.name === 'AbortError' ? 'таймаут' : err.message,
        };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return {
    status: results.every((r) => r.ok) ? 'ok' : results.some((r) => r.ok) ? 'partial' : 'error',
    fetchedAt: Date.now(),
    urls: urlList,
    results,
  };
}
