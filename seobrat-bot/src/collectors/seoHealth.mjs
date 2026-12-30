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

async function fetchEndpoint(fetchImpl, url, { method = 'GET', timeoutMs = 10_000, userAgent = 'seobrat-bot/1.0' } = {}) {
  const started = Date.now();
  const failed = (error) => ({ status: 0, ttfbMs: Date.now() - started, text: '', headers: {}, error });
  try {
    const res = await fetchImpl(url, {
      method,
      redirect: 'manual',
      headers: {
        'User-Agent': userAgent,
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
              validTo: Number.isFinite(validToMs) ? new Date(validToMs).toISOString() : null,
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

function resolveSameOriginImageUrl(siteUrl, ogImageValue, configuredPath) {
  const base = new URL(siteUrl);
  const candidate = configuredPath ? new URL(configuredPath, base).href : ogImageValue;
  if (!candidate) return '';
  try {
    const resolved = new URL(candidate, base);
    if (!['http:', 'https:'].includes(resolved.protocol)) return '';
    if (resolved.hostname !== base.hostname) return '';
    return resolved.href;
  } catch {
    return '';
  }
}

function canonicalMatchesHome(canonical, siteUrl) {
  if (!canonical) return false;
  return canonical === siteUrl || canonical === `${siteUrl}/`;
}

function canonicalMatchesUrl(actual, expected, siteUrl) {
  if (!actual || !expected) return false;
  if (expected === siteUrl || expected === `${siteUrl}/`) {
    return canonicalMatchesHome(actual, siteUrl);
  }
  return actual === expected;
}

export async function collectSeoHealth(
  config,
  { fetchImpl = globalThis.fetch, tlsChecker = checkTlsCertificate } = {}
) {
  const siteUrl = config.siteUrl;
  let parsedUrl;
  try {
    parsedUrl = new URL(siteUrl);
  } catch {
    return { status: 'error', reason: 'Некорректный SITE_URL' };
  }
  const hostname = parsedUrl.hostname;
  const isHttps = parsedUrl.protocol === 'https:';
  if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
    return { status: 'error', reason: 'Некорректный SITE_URL' };
  }

  const seoCfg = config.seo || {};
  const alternateLocales = Array.isArray(seoCfg.alternateLocales) ? seoCfg.alternateLocales : [];
  const defaultLocale = seoCfg.defaultLocale || (alternateLocales.length > 0 ? 'en' : '');
  const xDefaultLocale = String(seoCfg.xDefaultLocale || defaultLocale).trim().toLowerCase();
  const deferredProviders = new Set(
    Array.isArray(seoCfg.deferredAnalyticsProviders)
      ? seoCfg.deferredAnalyticsProviders.map((p) => String(p || '').toLowerCase())
      : []
  );
  const hasIndexNowKey = /^[a-z0-9-]{8,128}$/i.test(config.indexNowKey ?? '');
  const requireLlmsTxt = seoCfg.requireLlmsTxt !== false;
  const requireIndexNow = Boolean(seoCfg.requireIndexNow || hasIndexNowKey);
  const healthPath = seoCfg.healthPath !== undefined ? seoCfg.healthPath : '/api/health';
  const requireApiNoindex = seoCfg.requireApiNoindex !== false;
  const userAgent = `seobrat-bot/1.0 (+${siteUrl})`;
  const reqOpts = (extra = {}) => ({ ...extra, userAgent });

  const [
    homeRes,
    altLocaleResponses,
    robotsRes,
    sitemapRes,
    llmsRes,
    indexNowRes,
    healthRes,
    tlsInfo,
  ] = await Promise.all([
    fetchEndpoint(fetchImpl, `${siteUrl}/`, reqOpts()),
    Promise.all(
      alternateLocales.map((loc) =>
        fetchEndpoint(fetchImpl, `${siteUrl}${loc.path}`, reqOpts())
      )
    ),
    fetchEndpoint(fetchImpl, `${siteUrl}/robots.txt`, reqOpts()),
    fetchEndpoint(fetchImpl, `${siteUrl}/sitemap.xml`, reqOpts()),
    requireLlmsTxt ? fetchEndpoint(fetchImpl, `${siteUrl}/llms.txt`, reqOpts()) : Promise.resolve(null),
    hasIndexNowKey ? fetchEndpoint(fetchImpl, `${siteUrl}/${config.indexNowKey}.txt`, reqOpts()) : Promise.resolve({ status: 0, text: '' }),
    healthPath ? fetchEndpoint(fetchImpl, `${siteUrl}${healthPath}`, reqOpts()) : Promise.resolve(null),
    isHttps ? tlsChecker(hostname, Number(parsedUrl.port) || 443) : Promise.resolve({ status: 'warn', detail: 'HTTP без TLS' }),
  ]);

  const checks = [];
  const addCheck = (key, label, status, weight, detail) => {
    checks.push({ key, label, status, weight, detail });
  };

  // 1. Homepage availability & TTFB
  const homeHtml = homeRes.text || '';
  const homeLabel = defaultLocale ? `Главная / (${defaultLocale.toUpperCase()})` : 'Главная /';
  if (homeRes.status === 200) {
    const ttfbStatus = homeRes.ttfbMs <= 1200 ? 'ok' : 'warn';
    addCheck('home_en', homeLabel, ttfbStatus, 12, `HTTP 200 · ${homeRes.ttfbMs} мс`);
  } else {
    addCheck('home_en', homeLabel, 'fail', 12, homeRes.error || `HTTP ${homeRes.status}`);
  }

  // 2. Canonical (+ hreflang if multilingual)
  const homeLinks = linkAttributes(homeHtml);
  const homeCanonical = homeLinks.find((link) => link.rel?.toLowerCase() === 'canonical')?.href;
  const canonicalHomeOk = canonicalMatchesHome(homeCanonical, siteUrl);

  if (alternateLocales.length > 0) {
    const hasAlternate = (lang, href) => homeLinks.some((link) =>
      link.rel?.toLowerCase() === 'alternate' &&
      link.hreflang?.toLowerCase() === lang &&
      canonicalMatchesUrl(link.href, href, siteUrl));
    const xDefaultAlt = alternateLocales.find((loc) => loc.lang === xDefaultLocale);
    const expectedXDefault = xDefaultAlt ? `${siteUrl}${xDefaultAlt.path}` : `${siteUrl}/`;
    const hasHrefDefault = hasAlternate('x-default', expectedXDefault);
    const hasHrefPrimary = defaultLocale ? hasAlternate(defaultLocale, `${siteUrl}/`) : true;
    const altStatus = alternateLocales.map((loc) => ({
      lang: loc.lang,
      ok: hasAlternate(loc.lang, `${siteUrl}${loc.path}`),
    }));
    const allAltOk = altStatus.every((a) => a.ok);
    const canonicalOk = canonicalHomeOk && hasHrefPrimary && allAltOk && hasHrefDefault;
    addCheck(
      'canonical_hreflang',
      `Canonical + hreflang (${[defaultLocale, ...alternateLocales.map((l) => l.lang), 'x-default'].filter(Boolean).join('/')})`,
      canonicalOk ? 'ok' : homeCanonical ? 'warn' : 'fail',
      8,
      canonicalOk
        ? `canonical и все ${altStatus.length + 2} hreflang на месте`
        : `canonical=${homeCanonical ? 'не совпадает' : 'нет'}, hreflang: ${[
            defaultLocale ? `${defaultLocale}=${hasHrefPrimary ? 'ok' : 'нет'}` : null,
            ...altStatus.map((a) => `${a.lang}=${a.ok ? 'ok' : 'нет'}`),
            `x-default=${hasHrefDefault ? 'ok' : 'нет'}`,
          ].filter(Boolean).join(', ')}`
    );
  } else {
    addCheck(
      'canonical_hreflang',
      'Canonical URL',
      canonicalHomeOk ? 'ok' : homeCanonical ? 'warn' : 'fail',
      8,
      canonicalHomeOk
        ? `canonical на месте (${homeCanonical})`
        : homeCanonical
          ? 'canonical не совпадает с главной'
          : 'canonical не найден'
    );
  }

  // 3. Alternate locale pages (when configured)
  for (const [idx, loc] of alternateLocales.entries()) {
    const res = altLocaleResponses[idx];
    const html = res?.text || '';
    const htmlLang = extractTagAttr(html, /<html\b[^>]*\blang=["']([^"']+)["']/i).toLowerCase();
    const ogLocale = extractPropertyContent(html, 'og:locale');
    const canonical = linkAttributes(html).find((link) => link.rel?.toLowerCase() === 'canonical')?.href;
    const expectedCanonical = `${siteUrl}${loc.path}`;
    const ok =
      res?.status === 200 &&
      htmlLang === loc.lang &&
      (!loc.ogLocale || ogLocale === loc.ogLocale) &&
      canonical === expectedCanonical;
    addCheck(
      loc.lang === 'en' ? 'home_alt_en' : `home_${loc.lang}`,
      `Локаль ${loc.lang.toUpperCase()} (${loc.path})`,
      ok ? 'ok' : res?.status === 200 ? 'warn' : 'fail',
      7,
      ok
        ? `HTTP 200 · lang=${loc.lang}${loc.ogLocale ? ` · og:locale=${loc.ogLocale}` : ''}`
        : `HTTP ${res?.status ?? 0} · lang=${htmlLang === loc.lang ? loc.lang : 'не совпадает'}${
            loc.ogLocale ? ` · og:locale=${ogLocale === loc.ogLocale ? loc.ogLocale : 'не совпадает'}` : ''
          }`
    );
  }

  // 4. OpenGraph & Twitter Card & OG image
  const ogImage = extractPropertyContent(homeHtml, 'og:image');
  const twitterCard = (extractAllMetaContents(homeHtml, 'twitter:card')[0] || '').toLowerCase();
  const expectedTwitterCards = Array.isArray(seoCfg.expectedTwitterCards) && seoCfg.expectedTwitterCards.length > 0
    ? seoCfg.expectedTwitterCards
    : ['summary_large_image', 'summary'];
  const ogImageUrl = resolveSameOriginImageUrl(siteUrl, ogImage, seoCfg.ogImagePath);
  const ogImageRes = ogImageUrl
    ? await fetchEndpoint(fetchImpl, ogImageUrl, reqOpts({ method: 'HEAD' }))
    : { status: 0, headers: {} };
  const ogImgHttpOk =
    ogImageRes.status === 200 && /image\//i.test(ogImageRes.headers['content-type'] || '');
  const twitterOk = expectedTwitterCards.includes(twitterCard);
  const socialOk = Boolean(ogImage) && twitterOk && ogImgHttpOk;
  addCheck(
    'social_meta',
    'OpenGraph + Twitter Card + og:image',
    socialOk ? 'ok' : ogImage ? 'warn' : 'fail',
    7,
    socialOk
      ? `og:image ok (${ogImageRes.headers['content-length'] || '?'} Б), twitter=${twitterCard}`
      : `og:image=${ogImage ? 'есть' : 'нет'}, img HTTP ${ogImageRes.status}, twitter=${twitterOk ? twitterCard : (twitterCard || 'нет')}`
  );

  // 5. JSON-LD structured data
  const ldBlocks = extractJsonLdBlocks(homeHtml);
  const invalidLd = ldBlocks.some((b) => b.__parseError);
  const graphBlock = ldBlocks.find((b) => !b.__parseError && Array.isArray(b['@graph']) && b['@graph'].length > 0);
  const typedBlocks = ldBlocks.filter((b) => !b.__parseError && Boolean(b['@type']));
  const ldOk = seoCfg.jsonLdRequireGraph
    ? Boolean(graphBlock) && !invalidLd
    : (Boolean(graphBlock) || typedBlocks.length > 0) && !invalidLd;
  addCheck(
    'json_ld',
    seoCfg.jsonLdRequireGraph ? 'Структурированные данные JSON-LD (@graph)' : 'Структурированные данные JSON-LD',
    ldOk ? 'ok' : 'fail',
    7,
    ldOk
      ? graphBlock
        ? `Валидный @graph (${graphBlock['@graph'].length} сущностей)`
        : `Валидный JSON-LD (${typedBlocks.map((b) => b['@type']).join(', ')})`
      : invalidLd
        ? 'Ошибка парсинга JSON-LD'
        : seoCfg.jsonLdRequireGraph
          ? 'Блок @graph не найден'
          : 'Блок JSON-LD не найден'
  );

  // 6. Analytics tags (supports consent-deferred, GTM, direct gtag.js, Metrika, Clarity)
  const consentMetaName = seoCfg.consentMetaName || '';
  const allLocalePages = [homeRes, ...altLocaleResponses];
  const deferredPages = consentMetaName
    ? allLocalePages.map((page) =>
        page.status === 200 && extractAllMetaContents(page.text, consentMetaName).includes('consent-required'))
    : [];
  const prematureTags = /(?:googletagmanager\.com\/(?:gtm\.js|gtag\/js|ns\.html)|mc\.(?:yandex\.ru|yandex\.com)\/(?:metrika\/tag\.js|watch\/)|clarity\.ms\/tag\/)/i;

  if (deferredPages.some(Boolean)) {
    const isDeferred = deferredPages.every(Boolean) &&
      !allLocalePages.some((page) => prematureTags.test(page.text));
    addCheck(
      'analytics_tags',
      'Аналитика',
      isDeferred ? 'ok' : 'fail',
      12,
      isDeferred
        ? 'Отложена до согласия посетителя на всех версиях сайта'
        : 'Режим согласия различается по локалям или найден ранний запуск аналитики'
    );
  } else {
    const analyticsMode = config.analyticsMode || 'auto';
    const expectGtm = analyticsMode === 'gtm' || (analyticsMode === 'auto' && Boolean(config.gtmId));
    const expectGtag = analyticsMode === 'gtag' || (analyticsMode === 'auto' && !expectGtm && Boolean(config.gaMeasurementId));
    const expectYm = Boolean(config.yandexMetrikaId);
    const expectClarity = Boolean(config.clarityProjectId);
    const expectedAny = expectGtm || expectGtag || expectYm || expectClarity;

    if (!expectedAny) {
      addCheck(
        'analytics_tags',
        'Аналитика',
        'fail',
        12,
        'Счётчики аналитики не заданы в конфиге'
      );
    } else {
      const gtmDeferred = deferredProviders.has('gtm');
      const ga4Deferred = deferredProviders.has('ga4');
      const clarityDeferred = deferredProviders.has('clarity');
      const [gtmRes, gtagRes] = await Promise.all([
        expectGtm && !gtmDeferred
          ? fetchEndpoint(fetchImpl, `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(config.gtmId)}`, reqOpts({ method: 'HEAD' }))
          : Promise.resolve(null),
        expectGtag && !ga4Deferred
          ? fetchEndpoint(fetchImpl, `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.gaMeasurementId)}`, reqOpts({ method: 'HEAD' }))
          : Promise.resolve(null),
      ]);

      const found = [];
      const problems = [];

      if (expectGtm) {
        const hasGtm = homeHtml.includes(config.gtmId);
        const hasGtmLoader = /googletagmanager\.com\/gtm\.js/i.test(homeHtml);
        if (gtmDeferred) {
          if (hasGtm && !hasGtmLoader) found.push('GTM (после согласия)');
          else {
            if (!hasGtm) problems.push('нет GTM');
            if (hasGtmLoader) problems.push('ранний запуск gtm.js до согласия');
          }
        } else {
          const hasDuplicateGtag = hasGtm && /googletagmanager\.com\/gtag\/js/i.test(homeHtml);
          if (hasGtm && gtmRes?.status === 200 && !hasDuplicateGtag) {
            found.push('GTM (HTTP 200)');
          } else {
            if (!hasGtm) problems.push('нет GTM');
            if (hasDuplicateGtag) problems.push('дубль gtag/js при активном GTM');
            if (gtmRes && gtmRes.status !== 200) problems.push(`gtm.js HTTP ${gtmRes.status}`);
          }
        }
      }

      if (expectGtag) {
        const hasGtagId = homeHtml.includes(config.gaMeasurementId);
        const hasGtagScript = /googletagmanager\.com\/gtag\/js/i.test(homeHtml);
        if (ga4Deferred) {
          if (hasGtagId && !hasGtagScript) found.push(`GA4 ${config.gaMeasurementId} (после согласия)`);
          else {
            if (!hasGtagId) problems.push(`нет ${config.gaMeasurementId}`);
            if (hasGtagScript) problems.push('ранний запуск gtag/js до согласия');
          }
        } else if (hasGtagId && hasGtagScript && gtagRes?.status === 200) {
          found.push(`GA4 gtag (${config.gaMeasurementId}, HTTP 200)`);
        } else {
          if (!hasGtagId) problems.push(`нет ${config.gaMeasurementId}`);
          if (!hasGtagScript) problems.push('нет gtag/js');
          if (gtagRes && gtagRes.status !== 200) problems.push(`gtag.js HTTP ${gtagRes.status}`);
        }
      }

      if (expectYm) {
        if (homeHtml.includes(config.yandexMetrikaId)) found.push('Метрика');
        else problems.push('нет Метрики');
      }

      if (expectClarity) {
        const hasClarityId = homeHtml.includes(config.clarityProjectId);
        const hasClarityLoader = /clarity\.ms\/tag\//i.test(homeHtml);
        if (clarityDeferred) {
          if (hasClarityId && !hasClarityLoader) found.push('Clarity (после согласия)');
          else {
            if (!hasClarityId) problems.push('нет Clarity');
            if (hasClarityLoader) problems.push('ранний запуск Clarity до согласия');
          }
        } else if (hasClarityId) {
          found.push('Clarity');
        } else {
          problems.push('нет Clarity');
        }
      }

      const analyticsOk = problems.length === 0;
      const analyticsPartial = !analyticsOk && found.length > 0;
      addCheck(
        'analytics_tags',
        `Аналитика (${[
          expectGtm ? 'GTM' : null,
          expectGtag ? 'GA4' : null,
          expectYm ? 'Метрика' : null,
          expectClarity ? 'Clarity' : null,
        ].filter(Boolean).join(', ')})`,
        analyticsOk ? 'ok' : analyticsPartial ? 'warn' : 'fail',
        12,
        analyticsOk ? `${found.join(', ')} найдены` : problems.join('; ')
      );
    }
  }

  // 7. Search engine verifications (meta tags or DNS TXT)
  const expectedGoogleVerif = seoCfg.expectedGoogleVerification ?? config.expectedGoogleVerification ?? '';
  const expectedYandexVerifs = seoCfg.expectedYandexVerifications ?? config.expectedYandexVerifications ?? [];
  const expectedBingVerif = seoCfg.expectedBingVerification ?? config.expectedBingVerification ?? '';
  const googleDnsVerif = seoCfg.googleDnsVerification || '';
  const yandexDnsVerif = seoCfg.yandexDnsVerification || '';
  const dnsProviders = [
    googleDnsVerif ? 'Google' : null,
    yandexDnsVerif ? 'Яндекс' : null,
  ].filter(Boolean);

  const googleVerifs = extractAllMetaContents(homeHtml, 'google-site-verification');
  const yandexVerifs = extractAllMetaContents(homeHtml, 'yandex-verification');
  const bingVerifs = extractAllMetaContents(homeHtml, 'msvalidate.01');
  const missingVerifs = [];
  if (expectedGoogleVerif && !googleVerifs.includes(expectedGoogleVerif)) {
    missingVerifs.push('Google');
  }
  for (const [i, token] of expectedYandexVerifs.entries()) {
    if (!yandexVerifs.includes(token)) {
      missingVerifs.push(`Yandex(${i + 1})`);
    }
  }
  if (expectedBingVerif && !bingVerifs.includes(expectedBingVerif)) {
    missingVerifs.push('Bing');
  }
  const verificationCount = Number(Boolean(expectedGoogleVerif)) +
    expectedYandexVerifs.length + Number(Boolean(expectedBingVerif));

  if (verificationCount > 0) {
    addCheck(
      'verifications',
      'Верификации поисковиков (meta-теги)',
      missingVerifs.length === 0 ? 'ok' : 'fail',
      8,
      missingVerifs.length === 0
        ? `Все ${verificationCount} мета-тега подтверждены`
        : `Отсутствуют: ${missingVerifs.join(', ')}`
    );
  } else if (dnsProviders.length > 0) {
    addCheck(
      'verifications',
      'Верификация поисковиков (DNS TXT)',
      'ok',
      8,
      `Подтверждение настроено через DNS TXT (${dnsProviders.join(', ')})`
    );
  } else {
    addCheck(
      'verifications',
      'Верификации поисковиков',
      'warn',
      8,
      'Мета-теги для проверки не заданы'
    );
  }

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

  // 10. llms.txt (optional per project)
  if (requireLlmsTxt && llmsRes) {
    const llmsOk = llmsRes.status === 200 && llmsRes.text.trim().length > 40;
    addCheck(
      'llms_txt',
      'llms.txt (AI-поисковики)',
      llmsOk ? 'ok' : 'warn',
      5,
      llmsOk ? `HTTP 200 · ${llmsRes.text.trim().length} симв.` : `HTTP ${llmsRes.status}`
    );
  }

  // 11. IndexNow key file (when enabled)
  if (requireIndexNow) {
    const indexNowOk =
      indexNowRes.status === 200 && indexNowRes.text.trim() === config.indexNowKey;
    addCheck(
      'indexnow_key',
      'Ключ IndexNow',
      hasIndexNowKey ? (indexNowOk ? 'ok' : 'fail') : 'warn',
      5,
      !hasIndexNowKey
        ? 'Ключ IndexNow не задан или некорректен'
        : indexNowOk ? 'HTTP 200 · ключ совпадает' : `HTTP ${indexNowRes.status}`
    );
  }

  // 12. Health endpoint (+ optional X-Robots-Tag: noindex, nofollow)
  if (healthPath && healthRes) {
    if (requireApiNoindex) {
      const robotsHeader = healthRes.headers['x-robots-tag'] || '';
      const apiNoindexOk =
        healthRes.status === 200 &&
        /noindex/i.test(robotsHeader) &&
        /nofollow/i.test(robotsHeader);
      addCheck(
        'api_noindex',
        `${healthPath} + X-Robots-Tag: noindex, nofollow`,
        apiNoindexOk ? 'ok' : healthRes.status === 200 ? 'warn' : 'fail',
        7,
        apiNoindexOk
          ? 'HTTP 200 · X-Robots-Tag: noindex, nofollow'
          : 'Директивы noindex и nofollow не подтверждены'
      );
    } else {
      const apiOk = healthRes.status === 200;
      addCheck(
        'api_noindex',
        `API health (${healthPath})`,
        apiOk ? 'ok' : 'fail',
        7,
        apiOk ? `HTTP 200 · ${healthRes.ttfbMs} мс` : healthRes.error || `HTTP ${healthRes.status}`
      );
    }
  }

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
    ttfbMs: homeRes.ttfbMs,
    homeStatus: homeRes.status,
    tls: tlsInfo,
    checks,
    counts: {
      ok: checks.filter((c) => c.status === 'ok').length,
      warn: checks.filter((c) => c.status === 'warn').length,
      fail: checks.filter((c) => c.status === 'fail').length,
    },
  };
}
