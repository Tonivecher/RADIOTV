const INDEXNOW_ENDPOINTS = [
  { name: 'Яндекс IndexNow', url: 'https://yandex.com/indexnow' },
  { name: 'IndexNow Global (Bing/Seznam)', url: 'https://api.indexnow.org/indexnow' },
];

function buildIndexNowUrls(site, config) {
  if (Array.isArray(config.indexNowUrls) && config.indexNowUrls.length > 0) {
    const valid = [];
    for (const raw of config.indexNowUrls) {
      try {
        const resolved = new URL(raw, site.origin);
        if (resolved.origin === site.origin) valid.push(resolved.href);
      } catch {
        // skip invalid entries
      }
    }
    if (valid.length > 0) return [...new Set(valid)];
  }

  const urls = [`${site.origin}/`];
  const alternateLocales = config.seo?.alternateLocales;
  if (Array.isArray(alternateLocales)) {
    for (const loc of alternateLocales) {
      if (loc?.path) urls.push(`${site.origin}${loc.path}`);
    }
  }
  return [...new Set(urls)];
}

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
    urlList: buildIndexNowUrls(site, config),
  };
}

const MAX_SITEMAP_BYTES = 1024 * 1024;
const MAX_INDEXNOW_URLS = 500;

function decodeXmlEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function extractSitemapUrls(xmlText, expectedOrigin, maxUrls = MAX_INDEXNOW_URLS) {
  if (typeof xmlText !== 'string' || !xmlText) return [];
  const urls = [];
  const locRe = /<loc>\s*([^<]+?)\s*<\/loc>/gi;
  let match;
  while ((match = locRe.exec(xmlText)) !== null) {
    try {
      const resolved = new URL(decodeXmlEntities(match[1].trim()), expectedOrigin);
      if (resolved.protocol === 'https:' && resolved.origin === expectedOrigin) {
        urls.push(resolved.href);
        if (urls.length >= maxUrls) break;
      }
    } catch {
      // skip invalid URLs
    }
  }
  return [...new Set(urls)];
}

async function fetchSitemapUrls(fetchImpl, sitemapUrl, expectedOrigin) {
  if (!sitemapUrl) return [];
  let parsed;
  try {
    parsed = new URL(sitemapUrl);
  } catch {
    return [];
  }
  if (parsed.protocol !== 'https:' || parsed.origin !== expectedOrigin) return [];
  try {
    const res = await fetchImpl(parsed.href, {
      redirect: 'error',
      headers: { Accept: 'application/xml,text/xml,*/*' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const text = await res.text();
    if (text.length > MAX_SITEMAP_BYTES) return [];
    return extractSitemapUrls(text, expectedOrigin);
  } catch {
    return [];
  }
}

export async function pingIndexNow(config, { fetchImpl = globalThis.fetch } = {}) {
  const payload = getIndexNowPayload(config);
  if (!payload) return { status: 'not_configured', reason: 'IndexNow не настроен' };
  const expectedOrigin = `https://${payload.host}`;
  if (config.indexNowSitemapUrl) {
    const liveUrls = await fetchSitemapUrls(fetchImpl, config.indexNowSitemapUrl, expectedOrigin);
    if (liveUrls.length > 0) {
      payload.urlList = liveUrls;
    }
  }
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
      const rawCode = error?.cause?.code || error?.code || '';
      const safeCode = /^[A-Z0-9_]{2,32}$/i.test(String(rawCode)) ? ` (${rawCode})` : '';
      return {
        name, ok: false, status: 0,
        detail: error.name === 'TimeoutError' ? 'таймаут' : `Ошибка запроса${safeCode}`,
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
