import tls from 'node:tls';

async function fetchEndpoint(fetchImpl, url, { method = 'GET', timeoutMs = 10_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetchImpl(url, {
      method,
      redirect: 'follow',
      headers: {
        'User-Agent': 'SEOBRATkabot/1.0 (+https://radio.tonivecher.online)',
        Accept: '*/*',
      },
      signal: controller.signal,
    });
    const ttfbMs = Date.now() - started;
    const text = method === 'HEAD' ? '' : await res.text();
    const headers = {};
    res.headers?.forEach?.((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { ok: res.ok, status: res.status, ttfbMs, text, headers, url: res.url || url };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ttfbMs: Date.now() - started,
      text: '',
      headers: {},
      error: err.name === 'AbortError' ? 'timeout' : err.message,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function checkTlsCertificate(hostname, port = 443, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      const socket = tls.connect(
        {
          host: hostname,
          port,
          servername: hostname,
          rejectUnauthorized: false,
        },
        () => {
          try {
            const cert = socket.getPeerCertificate();
            const authorized = socket.authorized;
            const authError = socket.authorizationError || null;
            socket.end();

            if (!cert || !cert.valid_to) {
              return done({ status: 'fail', detail: 'Сертификат не получен' });
            }
            const validToMs = Date.parse(cert.valid_to);
            const daysRemaining = Number.isFinite(validToMs)
              ? Math.floor((validToMs - Date.now()) / (24 * 60 * 60 * 1000))
              : null;

            done({
              status:
                !authorized || daysRemaining === null || daysRemaining < 7
                  ? 'fail'
                  : daysRemaining < 21
                    ? 'warn'
                    : 'ok',
              authorized,
              authError: authError ? String(authError) : null,
              validTo: cert.valid_to,
              daysRemaining,
              issuer: cert.issuer?.O || cert.issuer?.CN || '',
              subject: cert.subject?.CN || hostname,
              detail:
                daysRemaining !== null
                  ? `до ${new Date(validToMs).toISOString().slice(0, 10)} (${daysRemaining} дн.)`
                  : cert.valid_to,
            });
          } catch (err) {
            socket.destroy();
            done({ status: 'fail', detail: err.message });
          }
        }
      );

      socket.setTimeout(timeoutMs, () => {
        socket.destroy();
        done({ status: 'fail', detail: 'Таймаут TLS-соединения' });
      });

      socket.on('error', (err) => {
        done({ status: 'fail', detail: err.message });
      });
    } catch (err) {
      done({ status: 'fail', detail: err.message });
    }
  });
}

function extractTagAttr(html, regex) {
  const m = regex.exec(html);
  return m ? m[1].trim() : '';
}

function extractAllMetaContents(html, metaName) {
  const escaped = metaName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const results = [];
  const re1 = new RegExp(
    `<meta\\b[^>]*\\bname=["']${escaped}["'][^>]*\\bcontent=["']([^"']+)["'][^>]*>`,
    'gi'
  );
  const re2 = new RegExp(
    `<meta\\b[^>]*\\bcontent=["']([^"']+)["'][^>]*\\bname=["']${escaped}["'][^>]*>`,
    'gi'
  );
  for (const re of [re1, re2]) {
    let m;
    while ((m = re.exec(html)) !== null) {
      results.push(m[1].trim());
    }
  }
  return Array.from(new Set(results));
}

function extractPropertyContent(html, propName) {
  const escaped = propName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m1 = new RegExp(
    `<meta\\b[^>]*\\bproperty=["']${escaped}["'][^>]*\\bcontent=["']([^"']+)["'][^>]*>`,
    'i'
  ).exec(html);
  if (m1) return m1[1].trim();
  const m2 = new RegExp(
    `<meta\\b[^>]*\\bcontent=["']([^"']+)["'][^>]*\\bproperty=["']${escaped}["'][^>]*>`,
    'i'
  ).exec(html);
  return m2 ? m2[1].trim() : '';
}

function extractJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      blocks.push(JSON.parse(m[1].trim()));
    } catch {
      blocks.push({ __parseError: true });
    }
  }
  return blocks;
}

export async function collectSeoHealth(
  config,
  { fetchImpl = globalThis.fetch, tlsChecker = checkTlsCertificate } = {}
) {
  const siteUrl = config.siteUrl;
  const parsedUrl = new URL(siteUrl);
  const hostname = parsedUrl.hostname;
  const isHttps = parsedUrl.protocol === 'https:';

  const [
    homeEn,
    homeRu,
    robotsRes,
    sitemapRes,
    llmsRes,
    ogImageRes,
    indexNowRes,
    healthRes,
    gtmRes,
    tlsInfo,
  ] = await Promise.all([
    fetchEndpoint(fetchImpl, `${siteUrl}/`),
    fetchEndpoint(fetchImpl, `${siteUrl}/?lang=ru`),
    fetchEndpoint(fetchImpl, `${siteUrl}/robots.txt`),
    fetchEndpoint(fetchImpl, `${siteUrl}/sitemap.xml`),
    fetchEndpoint(fetchImpl, `${siteUrl}/llms.txt`),
    fetchEndpoint(fetchImpl, `${siteUrl}/brand/og-cover.jpg`, { method: 'HEAD' }),
    fetchEndpoint(fetchImpl, `${siteUrl}/${config.indexNowKey}.txt`),
    fetchEndpoint(fetchImpl, `${siteUrl}/api/health`),
    fetchEndpoint(fetchImpl, `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(config.gtmId)}`, {
      method: 'HEAD',
    }),
    isHttps ? tlsChecker(hostname, Number(parsedUrl.port) || 443) : Promise.resolve({ status: 'warn', detail: 'HTTP без TLS' }),
  ]);

  const checks = [];
  const addCheck = (key, label, status, weight, detail) => {
    checks.push({ key, label, status, weight, detail });
  };

  // 1. Homepage EN availability & TTFB
  const enHtml = homeEn.text || '';
  if (homeEn.status === 200) {
    const ttfbStatus = homeEn.ttfbMs <= 1200 ? 'ok' : 'warn';
    addCheck('home_en', 'Главная / (EN)', ttfbStatus, 12, `HTTP 200 · ${homeEn.ttfbMs} мс`);
  } else {
    addCheck('home_en', 'Главная / (EN)', 'fail', 12, homeEn.error || `HTTP ${homeEn.status}`);
  }

  // 2. Canonical & hreflang
  const enCanonical = extractTagAttr(
    enHtml,
    /<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i
  );
  const hasHrefEn = /<link\b[^>]*\brel=["']alternate["'][^>]*\bhreflang=["']en["'][^>]*>/i.test(enHtml);
  const hasHrefRu = /<link\b[^>]*\brel=["']alternate["'][^>]*\bhreflang=["']ru["'][^>]*>/i.test(enHtml);
  const hasHrefDefault = /<link\b[^>]*\brel=["']alternate["'][^>]*\bhreflang=["']x-default["'][^>]*>/i.test(enHtml);
  const canonicalOk = enCanonical === `${siteUrl}/` && hasHrefEn && hasHrefRu && hasHrefDefault;
  addCheck(
    'canonical_hreflang',
    'Canonical + hreflang (en/ru/x-default)',
    canonicalOk ? 'ok' : enCanonical ? 'warn' : 'fail',
    8,
    canonicalOk
      ? 'canonical и все 3 hreflang на месте'
      : `canonical=${enCanonical || 'нет'}, hreflang: en=${hasHrefEn ? 'ok' : 'нет'}, ru=${hasHrefRu ? 'ok' : 'нет'}, x-default=${hasHrefDefault ? 'ok' : 'нет'}`
  );

  // 3. RU locale page
  const ruHtml = homeRu.text || '';
  const ruLang = extractTagAttr(ruHtml, /<html\b[^>]*\blang=["']([^"']+)["']/i).toLowerCase();
  const ruOgLocale = extractPropertyContent(ruHtml, 'og:locale');
  const ruCanonical = extractTagAttr(
    ruHtml,
    /<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i
  );
  const ruOk =
    homeRu.status === 200 &&
    ruLang === 'ru' &&
    ruOgLocale === 'ru_RU' &&
    ruCanonical === `${siteUrl}/?lang=ru`;
  addCheck(
    'home_ru',
    'Русская версия /?lang=ru',
    ruOk ? 'ok' : homeRu.status === 200 ? 'warn' : 'fail',
    7,
    ruOk
      ? `HTTP 200 · lang=ru · og:locale=ru_RU`
      : `HTTP ${homeRu.status} · lang=${ruLang || 'нет'} · og:locale=${ruOgLocale || 'нет'}`
  );

  // 4. OpenGraph & Twitter Card & OG image
  const ogImage = extractPropertyContent(enHtml, 'og:image');
  const twitterCard = extractAllMetaContents(enHtml, 'twitter:card')[0] || '';
  const ogImgHttpOk =
    ogImageRes.status === 200 && /image\//i.test(ogImageRes.headers['content-type'] || '');
  const socialOk = Boolean(ogImage) && twitterCard === 'summary_large_image' && ogImgHttpOk;
  addCheck(
    'social_meta',
    'OpenGraph + Twitter Card + og-cover.jpg',
    socialOk ? 'ok' : ogImage ? 'warn' : 'fail',
    7,
    socialOk
      ? `og:image ok (${ogImageRes.headers['content-length'] || '?'} Б), twitter=summary_large_image`
      : `og:image=${ogImage ? 'есть' : 'нет'}, img HTTP ${ogImageRes.status}, twitter=${twitterCard || 'нет'}`
  );

  // 5. JSON-LD @graph
  const ldBlocks = extractJsonLdBlocks(enHtml);
  const validGraph = ldBlocks.some((b) => !b.__parseError && Array.isArray(b['@graph']) && b['@graph'].length > 0);
  const invalidLd = ldBlocks.some((b) => b.__parseError);
  addCheck(
    'json_ld',
    'Структурированные данные JSON-LD (@graph)',
    validGraph && !invalidLd ? 'ok' : 'fail',
    7,
    validGraph && !invalidLd
      ? `Валидный @graph (${ldBlocks.find((b) => Array.isArray(b['@graph']))['@graph'].length} сущностей)`
      : invalidLd
        ? 'Ошибка парсинга JSON-LD'
        : 'Блок @graph не найден'
  );

  // 6. Analytics stack (GTM, YM, Clarity, no duplicate gtag/js when GTM active)
  const hasGtm = enHtml.includes(config.gtmId);
  const hasYm = enHtml.includes(config.yandexMetrikaId);
  const hasClarity = enHtml.includes(config.clarityProjectId);
  const hasDuplicateGtag = hasGtm && /googletagmanager\.com\/gtag\/js/i.test(enHtml);
  const analyticsOk = hasGtm && hasYm && hasClarity && !hasDuplicateGtag && gtmRes.status === 200;
  const analyticsProblems = [];
  if (!hasGtm) analyticsProblems.push(`нет GTM ${config.gtmId}`);
  if (!hasYm) analyticsProblems.push(`нет Метрики ${config.yandexMetrikaId}`);
  if (!hasClarity) analyticsProblems.push(`нет Clarity ${config.clarityProjectId}`);
  if (hasDuplicateGtag) analyticsProblems.push('дубль gtag/js при активном GTM');
  if (gtmRes.status !== 200) analyticsProblems.push(`gtm.js HTTP ${gtmRes.status}`);
  addCheck(
    'analytics_tags',
    'Аналитика (GTM, Метрика, Clarity, без дубля gtag)',
    analyticsOk ? 'ok' : hasGtm && hasYm ? 'warn' : 'fail',
    12,
    analyticsOk
      ? `${config.gtmId} (HTTP 200), YM ${config.yandexMetrikaId}, Clarity ${config.clarityProjectId}`
      : analyticsProblems.join('; ')
  );

  // 7. Verification meta tags (Google, 2x Yandex, Bing)
  const googleVerifs = extractAllMetaContents(enHtml, 'google-site-verification');
  const yandexVerifs = extractAllMetaContents(enHtml, 'yandex-verification');
  const bingVerifs = extractAllMetaContents(enHtml, 'msvalidate.01');
  const missingVerifs = [];
  if (config.expectedGoogleVerification && !googleVerifs.includes(config.expectedGoogleVerification)) {
    missingVerifs.push('Google');
  }
  for (const token of config.expectedYandexVerifications) {
    if (!yandexVerifs.includes(token)) {
      missingVerifs.push(`Yandex(${token.slice(0, 6)})`);
    }
  }
  if (config.expectedBingVerification && !bingVerifs.includes(config.expectedBingVerification)) {
    missingVerifs.push('Bing');
  }
  addCheck(
    'verifications',
    'Верификации поисковиков (Google, 2×Яндекс, Bing)',
    missingVerifs.length === 0 ? 'ok' : 'fail',
    8,
    missingVerifs.length === 0
      ? `Все ${1 + config.expectedYandexVerifications.length + 1} мета-тега подтверждены`
      : `Отсутствуют: ${missingVerifs.join(', ')}`
  );

  // 8. robots.txt
  const robotsOk =
    robotsRes.status === 200 &&
    /User-agent:/i.test(robotsRes.text) &&
    /Sitemap:/i.test(robotsRes.text);
  addCheck(
    'robots_txt',
    'robots.txt',
    robotsOk ? 'ok' : 'fail',
    6,
    robotsOk ? 'HTTP 200 · User-agent и Sitemap указаны' : `HTTP ${robotsRes.status}`
  );

  // 9. sitemap.xml
  const sitemapOk =
    sitemapRes.status === 200 &&
    /<urlset\b/i.test(sitemapRes.text) &&
    sitemapRes.text.includes(hostname);
  addCheck(
    'sitemap_xml',
    'sitemap.xml',
    sitemapOk ? 'ok' : 'fail',
    6,
    sitemapOk ? 'HTTP 200 · валидный XML sitemap' : `HTTP ${sitemapRes.status}`
  );

  // 10. llms.txt
  const llmsOk = llmsRes.status === 200 && llmsRes.text.trim().length > 40;
  addCheck(
    'llms_txt',
    'llms.txt (AI-поисковики)',
    llmsOk ? 'ok' : 'warn',
    5,
    llmsOk ? `HTTP 200 · ${llmsRes.text.trim().length} симв.` : `HTTP ${llmsRes.status}`
  );

  // 11. IndexNow key file
  const indexNowOk =
    indexNowRes.status === 200 && indexNowRes.text.trim() === config.indexNowKey;
  addCheck(
    'indexnow_key',
    'Ключ IndexNow',
    indexNowOk ? 'ok' : 'fail',
    5,
    indexNowOk ? 'HTTP 200 · ключ совпадает' : `HTTP ${indexNowRes.status}`
  );

  // 12. /api/health X-Robots-Tag
  const robotsHeader = healthRes.headers['x-robots-tag'] || '';
  const apiNoindexOk =
    healthRes.status === 200 &&
    /noindex/i.test(robotsHeader) &&
    /nofollow/i.test(robotsHeader);
  addCheck(
    'api_noindex',
    '/api/health + X-Robots-Tag: noindex, nofollow',
    apiNoindexOk ? 'ok' : healthRes.status === 200 ? 'warn' : 'fail',
    7,
    apiNoindexOk
      ? `HTTP 200 · X-Robots-Tag: ${robotsHeader}`
      : `HTTP ${healthRes.status} · X-Robots-Tag: ${robotsHeader || 'нет'}`
  );

  // 13. TLS certificate
  addCheck(
    'tls_cert',
    'SSL / TLS сертификат',
    tlsInfo.status,
    10,
    tlsInfo.detail || 'Нет данных'
  );

  // Calculate weighted 0–100 score
  const totalWeight = checks.reduce((sum, c) => sum + c.weight, 0);
  const earned = checks.reduce((sum, c) => {
    if (c.status === 'ok') return sum + c.weight;
    if (c.status === 'warn') return sum + c.weight * 0.5;
    return sum;
  }, 0);
  const score = totalWeight > 0 ? Math.round((earned / totalWeight) * 100) : 0;

  return {
    status: 'ok',
    fetchedAt: Date.now(),
    siteUrl,
    score,
    ttfbMs: homeEn.ttfbMs,
    homeStatus: homeEn.status,
    tls: tlsInfo,
    checks,
    counts: {
      ok: checks.filter((c) => c.status === 'ok').length,
      warn: checks.filter((c) => c.status === 'warn').length,
      fail: checks.filter((c) => c.status === 'fail').length,
    },
  };
}
