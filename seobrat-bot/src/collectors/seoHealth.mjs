import tls from 'node:tls';

const MAX_RESPONSE_BYTES = 1024 * 1024;

async function readBoundedBody(response) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      length += value.byteLength;
      if (length > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

async function fetchEndpoint(fetchImpl, url, { method = 'GET', timeoutMs = 10_000 } = {}) {
  const started = Date.now();
  const failed = (error) => ({ status: 0, ttfbMs: Date.now() - started, text: '', headers: {}, error });
  try {
    const res = await fetchImpl(url, {
      method,
      redirect: 'manual',
      headers: {
        'User-Agent': 'SEOBRATkabot/1.0 (+https://radio.tonivecher.online)',
        Accept: '*/*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const ttfbMs = Date.now() - started;
    const headers = {};
    res.headers?.forEach?.((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    if (method === 'HEAD' || !res.ok) {
      void res.body?.cancel().catch(() => {});
      return { status: res.status, ttfbMs, text: '', headers };
    }
    const text = await readBoundedBody(res);
    return text === null ? failed('Ответ превышает 1 МиБ') : { status: res.status, ttfbMs, text, headers };
  } catch (error) {
    return failed(error.name === 'TimeoutError' ? 'Таймаут запроса' : 'Ошибка запроса');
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
            const authError = [
              'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'ERR_TLS_CERT_ALTNAME_INVALID',
              'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT',
              'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
            ].find((code) => code === socket.authorizationError);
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
              authError: authorized ? null : authError ?? 'TLS_CERTIFICATE_INVALID',
              validTo: 'Некорректный срок сертификата',
              daysRemaining,
              issuer: cert.issuer?.O || cert.issuer?.CN || '',
              subject: cert.subject?.CN || hostname,
              detail: !authorized
                  ? 'Сертификат не прошёл проверку (' + (authError ?? 'TLS_CERTIFICATE_INVALID') + ')'
                  : daysRemaining !== null
                  ? `до ${new Date(validToMs).toISOString().slice(0, 10)} (${daysRemaining} дн.)`
                  : 'Некорректный срок сертификата',
            });
          } catch {
            socket.destroy();
            done({ status: 'fail', detail: 'Ошибка TLS-соединения' });
          }
        }
      );

      socket.setTimeout(timeoutMs, () => {
        socket.destroy();
        done({ status: 'fail', detail: 'Таймаут TLS-соединения' });
      });

      socket.on('error', () => {
        done({ status: 'fail', detail: 'Ошибка TLS-соединения' });
      });
    } catch {
      done({ status: 'fail', detail: 'Ошибка TLS-соединения' });
    }
  });
}

function extractTagAttr(html, regex) {
  const m = regex.exec(html);
  return m ? m[1].trim() : '';
}

function linkAttributes(html) {
  return Array.from(html.matchAll(/<link\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi), ([tag]) => {
    const attributes = Object.create(null);
    for (const [, name, double, single, unquoted] of tag.matchAll(
      /\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g
    )) {
      attributes[name.toLowerCase()] = (double ?? single ?? unquoted).trim();
    }
    return attributes;
  });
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
      const block = JSON.parse(m[1].trim());
      const entries = Array.isArray(block) ? block : [block];
      for (const entry of entries) {
        blocks.push(entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : { __parseError: true });
      }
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
  if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
    return { status: 'error', reason: 'Некорректный SITE_URL' };
  }
  const hasIndexNowKey = /^[a-z0-9-]{8,128}$/i.test(config.indexNowKey ?? '');

  const [
    homeEn,
    homeRu,
    robotsRes,
    sitemapRes,
    llmsRes,
    ogImageRes,
    indexNowRes,
    healthRes,
    tlsInfo,
  ] = await Promise.all([
    fetchEndpoint(fetchImpl, `${siteUrl}/`),
    fetchEndpoint(fetchImpl, `${siteUrl}/?lang=ru`),
    fetchEndpoint(fetchImpl, `${siteUrl}/robots.txt`),
    fetchEndpoint(fetchImpl, `${siteUrl}/sitemap.xml`),
    fetchEndpoint(fetchImpl, `${siteUrl}/llms.txt`),
    fetchEndpoint(fetchImpl, `${siteUrl}/brand/og-cover.jpg`, { method: 'HEAD' }),
    hasIndexNowKey ? fetchEndpoint(fetchImpl, `${siteUrl}/${config.indexNowKey}.txt`) : { status: 0, text: '' },
    fetchEndpoint(fetchImpl, `${siteUrl}/api/health`),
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
  const enLinks = linkAttributes(enHtml);
  const enCanonical = enLinks.find((link) => link.rel?.toLowerCase() === 'canonical')?.href;
  const hasAlternate = (lang, href) => enLinks.some((link) =>
    link.rel?.toLowerCase() === 'alternate' && link.hreflang?.toLowerCase() === lang && link.href === href);
  const hasHrefEn = hasAlternate('en', siteUrl + '/');
  const hasHrefRu = hasAlternate('ru', siteUrl + '/?lang=ru');
  const hasHrefDefault = hasAlternate('x-default', siteUrl + '/');
  const canonicalOk = enCanonical === `${siteUrl}/` && hasHrefEn && hasHrefRu && hasHrefDefault;
  addCheck(
    'canonical_hreflang',
    'Canonical + hreflang (en/ru/x-default)',
    canonicalOk ? 'ok' : enCanonical ? 'warn' : 'fail',
    8,
    canonicalOk
      ? 'canonical и все 3 hreflang на месте'
      : `canonical=${enCanonical ? 'не совпадает' : 'нет'}, hreflang: en=${hasHrefEn ? 'ok' : 'нет'}, ru=${hasHrefRu ? 'ok' : 'нет'}, x-default=${hasHrefDefault ? 'ok' : 'нет'}`
  );

  // 3. RU locale page
  const ruHtml = homeRu.text || '';
  const ruLang = extractTagAttr(ruHtml, /<html\b[^>]*\blang=["']([^"']+)["']/i).toLowerCase();
  const ruOgLocale = extractPropertyContent(ruHtml, 'og:locale');
  const ruCanonical = linkAttributes(ruHtml).find((link) => link.rel?.toLowerCase() === 'canonical')?.href;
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
      : `HTTP ${homeRu.status} · lang=${ruLang === 'ru' ? 'ru' : 'не совпадает'} · og:locale=${ruOgLocale === 'ru_RU' ? 'ru_RU' : 'не совпадает'}`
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
      : `og:image=${ogImage ? 'есть' : 'нет'}, img HTTP ${ogImageRes.status}, twitter=${twitterCard ? 'не совпадает' : 'нет'}`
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

  // 6. Analytics
  const deferredPages = [homeEn, homeRu].map((page) =>
    page.status === 200 && extractAllMetaContents(page.text, 'radiotv-analytics').includes('consent-required'));
  const prematureTags = /(?:googletagmanager\.com\/(?:gtm\.js|gtag\/js|ns\.html)|mc\.(?:yandex\.ru|yandex\.com)\/(?:metrika\/tag\.js|watch\/)|clarity\.ms\/tag\/)/i;
  if (deferredPages.some(Boolean)) {
    const isDeferred = deferredPages.every(Boolean) &&
      ![homeEn, homeRu].some((page) => prematureTags.test(page.text));
    addCheck('analytics_tags', 'Аналитика', isDeferred ? 'ok' : 'fail', 12,
      isDeferred ? 'Отложена до согласия посетителя на обеих версиях сайта'
        : 'Режим согласия различается по локалям или найден ранний запуск аналитики');
  } else {
    const gtmRes = config.gtmId
      ? await fetchEndpoint(fetchImpl, `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(config.gtmId)}`, { method: 'HEAD' })
      : { status: 0 };
    const hasGtm = Boolean(config.gtmId) && enHtml.includes(config.gtmId);
    const hasYm = Boolean(config.yandexMetrikaId) && enHtml.includes(config.yandexMetrikaId);
    const hasClarity = Boolean(config.clarityProjectId) && enHtml.includes(config.clarityProjectId);
    const hasDuplicateGtag = hasGtm && /googletagmanager\.com\/gtag\/js/i.test(enHtml);
    const analyticsOk = hasGtm && hasYm && hasClarity && !hasDuplicateGtag && gtmRes.status === 200;
    const analyticsProblems = [];
    if (!hasGtm) analyticsProblems.push(config.gtmId ? 'нет GTM' : 'ID GTM не задан');
    if (!hasYm) analyticsProblems.push(config.yandexMetrikaId ? 'нет Метрики' : 'ID Метрики не задан');
    if (!hasClarity) analyticsProblems.push(config.clarityProjectId ? 'нет Clarity' : 'ID Clarity не задан');
    if (hasDuplicateGtag) analyticsProblems.push('дубль gtag/js при активном GTM');
    if (config.gtmId && gtmRes.status !== 200) analyticsProblems.push(`gtm.js HTTP ${gtmRes.status}`);
    addCheck(
      'analytics_tags',
      'Аналитика (GTM, Метрика, Clarity, без дубля gtag)',
      analyticsOk ? 'ok' : hasGtm && hasYm ? 'warn' : 'fail',
      12,
      analyticsOk
        ? 'GTM (HTTP 200), Метрика и Clarity найдены'
        : analyticsProblems.join('; ')
    );
  }

  // 7. Verification meta tags (Google, 2x Yandex, Bing)
  const googleVerifs = extractAllMetaContents(enHtml, 'google-site-verification');
  const yandexVerifs = extractAllMetaContents(enHtml, 'yandex-verification');
  const bingVerifs = extractAllMetaContents(enHtml, 'msvalidate.01');
  const missingVerifs = [];
  if (config.expectedGoogleVerification && !googleVerifs.includes(config.expectedGoogleVerification)) {
    missingVerifs.push('Google');
  }
  for (const [i, token] of config.expectedYandexVerifications.entries()) {
    if (!yandexVerifs.includes(token)) {
      missingVerifs.push(`Yandex(${i + 1})`);
    }
  }
  if (config.expectedBingVerification && !bingVerifs.includes(config.expectedBingVerification)) {
    missingVerifs.push('Bing');
  }
  const verificationCount = Number(Boolean(config.expectedGoogleVerification)) +
    config.expectedYandexVerifications.length + Number(Boolean(config.expectedBingVerification));
  addCheck(
    'verifications',
    'Верификации поисковиков (Google, 2×Яндекс, Bing)',
    verificationCount === 0 ? 'warn' : missingVerifs.length === 0 ? 'ok' : 'fail',
    8,
    verificationCount === 0 ? 'Мета-теги для проверки не заданы'
      : missingVerifs.length === 0
      ? `Все ${verificationCount} мета-тега подтверждены`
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
    hasIndexNowKey ? (indexNowOk ? 'ok' : 'fail') : 'warn',
    5,
    !hasIndexNowKey ? 'Ключ IndexNow не задан или некорректен'
      : indexNowOk ? 'HTTP 200 · ключ совпадает' : `HTTP ${indexNowRes.status}`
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
      ? 'HTTP 200 · X-Robots-Tag: noindex, nofollow'
      : 'Директивы noindex и nofollow не подтверждены'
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
