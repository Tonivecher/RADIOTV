import fs from 'node:fs';
import { resolvePublicFile } from './static.mjs';

const SITE_ORIGIN = 'https://radio.tonivecher.online';
const GTM_ID_RE = /^GTM-[A-Z0-9]+$/i;
const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const YANDEX_METRIKA_ID_RE = /^\d{5,12}$/;
const CLARITY_ID_RE = /^[a-z0-9]{6,20}$/i;
const VERIFICATION_TOKEN_RE = /^[A-Za-z0-9._=-]{4,128}$/;

export const SEO_LOCALE_META = {
  en: {
    lang: 'en',
    canonical: `${SITE_ORIGIN}/`,
    title: 'ToniVecherRadio · Car 4:20 — Live Deep-Tech & Deep House Radio',
    description:
      'Listen to ToniVecherRadio 24/7 across Main, Deep, and DeepTech channels. Blind deep-tech and deep house sets with a 10-band DSP EQ, waveform markers, and chat.',
    ogLocale: 'en_US',
    ogLocaleAlternate: 'ru_RU',
    imageAlt:
      'ToniVecherRadio Car 4:20 — 24/7 deep-tech, tech, and deep house live internet radio',
  },
  ru: {
    lang: 'ru',
    canonical: `${SITE_ORIGIN}/?lang=ru`,
    title: 'ToniVecherRadio · Вагон 4:20 — Deep-Tech и Deep House радио 24/7',
    description:
      'Слушай ToniVecherRadio 24/7: три канала Main, Deep и DeepTech без треклистов, 10-полосный DSP-эквалайзер, отметки на волне и живой чат.',
    ogLocale: 'ru_RU',
    ogLocaleAlternate: 'en_US',
    imageAlt:
      'ToniVecherRadio Вагон 4:20 — круглосуточное онлайн-радио deep-tech, tech и deep house',
  },
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function replaceMetaContent(html, attrName, attrValue, nextContent) {
  const escapedAttr = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(<meta\\b[^>]*\\b${attrName}="${escapedAttr}"[^>]*\\bcontent=")[^"]*("[^>]*>)`,
    'i'
  );
  return html.replace(pattern, `$1${escapeHtml(nextContent)}$2`);
}

function replaceLinkHref(html, relValue, nextHref) {
  const escapedRel = relValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(<link\\b[^>]*\\brel="${escapedRel}"[^>]*\\bhref=")[^"]*("[^>]*>)`,
    'i'
  );
  return html.replace(pattern, `$1${escapeHtml(nextHref)}$2`);
}

function injectPlaceholder(html, marker, snippet) {
  if (html.includes(marker)) {
    return html.replace(marker, snippet);
  }
  if (!snippet) {
    return html;
  }
  return html.replace(/<\/head>/i, `    ${snippet}\n  </head>`);
}

function injectBodyPlaceholder(html, marker, snippet) {
  if (html.includes(marker)) {
    return html.replace(marker, snippet);
  }
  if (!snippet) {
    return html;
  }
  return html.replace(/(<body\b[^>]*>)/i, `$1\n    ${snippet}`);
}

function readAnalyticsConfig(env) {
  const rawGtm = String(env.RADIOTV_GTM_ID || '').trim();
  const rawGa = String(env.RADIOTV_GA_MEASUREMENT_ID || '').trim();
  const rawYm = String(env.RADIOTV_YANDEX_METRIKA_ID || '').trim();
  const rawClarity = String(env.RADIOTV_CLARITY_ID || '').trim();

  return {
    gaMeasurementId: rawGa && GA_MEASUREMENT_ID_RE.test(rawGa) ? rawGa.toUpperCase() : '',
    gtmId: rawGtm && GTM_ID_RE.test(rawGtm) ? rawGtm.toUpperCase() : '',
    yandexMetrikaId: rawYm && YANDEX_METRIKA_ID_RE.test(rawYm) ? rawYm : '',
    clarityId: rawClarity && CLARITY_ID_RE.test(rawClarity) ? rawClarity : '',
  };
}

function appendVerificationMeta(tags, metaName, rawValue) {
  const tokens = String(rawValue || '')
    .split(',')
    .map((item) => item.trim())
    .filter((token) => token && VERIFICATION_TOKEN_RE.test(token));
  for (const token of new Set(tokens)) {
    tags.push(`<meta name="${metaName}" content="${escapeHtml(token)}" />`);
  }
}

function buildVerificationTags(env) {
  const tags = [];
  appendVerificationMeta(tags, 'google-site-verification', env.RADIOTV_GOOGLE_SITE_VERIFICATION);
  appendVerificationMeta(tags, 'yandex-verification', env.RADIOTV_YANDEX_VERIFICATION);
  appendVerificationMeta(tags, 'msvalidate.01', env.RADIOTV_BING_VERIFICATION);
  return tags.join('\n    ');
}

function buildAnalyticsHead(env) {
  const { gaMeasurementId, gtmId, yandexMetrikaId, clarityId } = readAnalyticsConfig(env);
  const configEntries = [];
  if (gaMeasurementId) {
    configEntries.push(`gaMeasurementId:${JSON.stringify(gaMeasurementId)}`);
  }
  if (gtmId) {
    configEntries.push(`gtmId:${JSON.stringify(gtmId)}`);
  }
  if (yandexMetrikaId) {
    configEntries.push(`yandexMetrikaId:${JSON.stringify(yandexMetrikaId)}`);
  }
  if (clarityId) {
    configEntries.push(`clarityId:${JSON.stringify(clarityId)}`);
  }
  if (configEntries.length === 0) {
    return '';
  }

  const snippets = [`<script>window.__RADIOTV_CONFIG__={${configEntries.join(',')}};</script>`];

  if (gtmId) {
    snippets.push(
      `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer',${JSON.stringify(gtmId)});</script>`
    );
  } else if (gaMeasurementId) {
    const safeGaId = escapeHtml(gaMeasurementId);
    snippets.push(
      `<script async src="https://www.googletagmanager.com/gtag/js?id=${safeGaId}"></script>`,
      `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaMeasurementId)},{send_page_view:true});</script>`
    );
  }

  if (yandexMetrikaId) {
    const ymNumericId = Number(yandexMetrikaId);
    snippets.push(
      `<script>(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");ym(${ymNumericId},"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:true});</script>`
    );
  }

  if (clarityId) {
    snippets.push(
      `<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(clarityId)});</script>`
    );
  }

  return snippets.join('\n    ');
}

function buildAnalyticsBody(env) {
  const { gtmId, yandexMetrikaId } = readAnalyticsConfig(env);
  const snippets = [];

  if (gtmId) {
    const safeGtmId = escapeHtml(gtmId);
    snippets.push(
      `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${safeGtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`
    );
  }

  if (yandexMetrikaId) {
    const safeYmId = escapeHtml(yandexMetrikaId);
    snippets.push(
      `<noscript><div><img src="https://mc.yandex.ru/watch/${safeYmId}" style="position:absolute;left:-9999px;" alt="" /></div></noscript>`
    );
  }

  return snippets.join('\n    ');
}

/**
 * Renders locale-aware SEO metadata, verification tags, and optional analytics
 * snippets (GTM, GA4, Yandex Metrika, Microsoft Clarity) into index.html.
 */
export function renderSeoHtml(htmlTemplate, options = {}) {
  const locale = options.locale === 'ru' ? 'ru' : 'en';
  const env = options.env || process.env;
  const meta = SEO_LOCALE_META[locale];

  let html = String(htmlTemplate);

  html = html.replace(/(<html\b[^>]*\blang=")[^"]*(")/i, `$1${meta.lang}$2`);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`);

  html = replaceMetaContent(html, 'name', 'description', meta.description);
  html = replaceLinkHref(html, 'canonical', meta.canonical);

  html = replaceMetaContent(html, 'property', 'og:url', meta.canonical);
  html = replaceMetaContent(html, 'property', 'og:title', meta.title);
  html = replaceMetaContent(html, 'property', 'og:description', meta.description);
  html = replaceMetaContent(html, 'property', 'og:locale', meta.ogLocale);
  html = replaceMetaContent(html, 'property', 'og:locale:alternate', meta.ogLocaleAlternate);
  html = replaceMetaContent(html, 'property', 'og:image:alt', meta.imageAlt);

  html = replaceMetaContent(html, 'name', 'twitter:title', meta.title);
  html = replaceMetaContent(html, 'name', 'twitter:description', meta.description);
  html = replaceMetaContent(html, 'name', 'twitter:image:alt', meta.imageAlt);

  html = injectPlaceholder(html, '<!--RADIOTV_VERIFICATION_TAGS-->', buildVerificationTags(env));
  html = injectPlaceholder(html, '<!--RADIOTV_ANALYTICS_HEAD-->', buildAnalyticsHead(env));
  html = injectBodyPlaceholder(html, '<!--RADIOTV_ANALYTICS_BODY-->', buildAnalyticsBody(env));

  return html;
}

const templateCache = {
  filePath: '',
  mtimeMs: 0,
  content: '',
};

async function readIndexTemplate(projectRoot) {
  const resolved = resolvePublicFile(projectRoot, '/index.html');
  if (!resolved) {
    return null;
  }
  let stat;
  try {
    stat = await fs.promises.stat(resolved);
  } catch {
    return null;
  }
  if (templateCache.filePath === resolved && templateCache.mtimeMs === stat.mtimeMs) {
    return templateCache.content;
  }
  const content = await fs.promises.readFile(resolved, 'utf8');
  templateCache.filePath = resolved;
  templateCache.mtimeMs = stat.mtimeMs;
  templateCache.content = content;
  return content;
}

/**
 * Serves `/` and `/index.html` with server-side locale metadata,
 * site verification tags, and optional runtime GA4 injection.
 */
export async function serveSeoHtml(req, res, projectRoot, urlObj, setCorsHeaders) {
  const template = await readIndexTemplate(projectRoot);
  if (template === null) {
    return false;
  }

  const locale = urlObj.searchParams.get('lang')?.toLowerCase() === 'ru' ? 'ru' : 'en';
  const rendered = renderSeoHtml(template, { locale, env: process.env });
  const body = Buffer.from(rendered, 'utf8');

  if (typeof setCorsHeaders === 'function') {
    setCorsHeaders(res);
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Vary: 'Accept-Encoding',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });

  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  res.end(body);
  return true;
}
