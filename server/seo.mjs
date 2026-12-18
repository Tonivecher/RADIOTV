import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { matchesIfNoneMatch, resolvePublicFile } from './static.mjs';
import SEO_LOCALE_META from './seo-locales.json' with { type: 'json' };

const GTM_ID_RE = /^GTM-[A-Z0-9]+$/i;
const GA_MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const YANDEX_METRIKA_ID_RE = /^\d{5,12}$/;
const CLARITY_ID_RE = /^[a-z0-9]{6,20}$/i;
const VERIFICATION_TOKEN_RE = /^[A-Za-z0-9._=-]{4,128}$/;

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

function buildAnalyticsConfig(env) {
  const config = Object.fromEntries(
    Object.entries(readAnalyticsConfig(env)).filter(([, value]) => value)
  );
  return Object.keys(config).length
    ? `<script type="application/json" id="radiotv-analytics-config">${JSON.stringify(config)}</script>`
    : '';
}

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

  html = html.replace(/(<script type="application\/ld\+json" id="radio-structured-data">)[\s\S]*?(<\/script>)/i,
    (block, start, end) => {
      const data = JSON.parse(block.slice(start.length, -end.length));
      const page = data['@graph'].find((node) => node['@type'] === 'WebPage');
      if (page) {
        Object.assign(page, {
          '@id': `${meta.canonical}#webpage`,
          url: meta.canonical,
          name: meta.title,
          description: meta.description,
          inLanguage: meta.lang,
        });
      }
      return start + JSON.stringify(data).replace(/</g, '\\u003c') + end;
    });

  if (locale === 'ru') {
    for (const [id, copy] of Object.entries({
      'radio-startup-message': 'Первый запуск займёт чуть больше времени. Загружаем 3D-сцену.',
      'radio-startup-lite': 'Лайт-версия ↗',
      'radio-startup-retry': 'Повторить',
      'radio-nojs-description': meta.description,
      'radio-nojs-requirement': 'Чтобы слушать радио, включите JavaScript в браузере.',
    })) {
      html = html.replace(new RegExp(`(<[a-z]+ id="${id}"[^>]*>)[\\s\\S]*?(</[a-z]+>)`, 'i'),
        (_, open, close) => open + escapeHtml(copy) + close);
    }
    html = html.replace(/(id="radio-startup-lite" href=")\/lite\.html"/, '$1/lite.html?lang=ru"');
  }

  html = injectPlaceholder(html, '<!--RADIOTV_VERIFICATION_TAGS-->', buildVerificationTags(env));
  html = injectPlaceholder(html, '<!--RADIOTV_ANALYTICS_CONFIG-->', buildAnalyticsConfig(env));

  return html;
}

const templateCache = {
  filePath: '',
  mtimeMs: 0,
  content: '',
};

async function readIndexTemplate(projectRoot) {
  const resolved = await resolvePublicFile(projectRoot, '/index.html');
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
 * Serves the canonical home page with server-side locale metadata,
 * site verification tags, and inert analytics configuration.
 */
export async function serveSeoHtml(req, res, projectRoot, urlObj) {
  const template = await readIndexTemplate(projectRoot);
  if (template === null) {
    return false;
  }

  const locale = urlObj.searchParams.get('lang')?.toLowerCase() === 'ru' ? 'ru' : 'en';
  const rendered = renderSeoHtml(template, { locale, env: process.env });
  const body = Buffer.from(rendered, 'utf8');

  const etag = `"${createHash('sha256').update(body).digest('base64url')}"`;
  const cacheHeaders = {
    ETag: etag,
    'Cache-Control': 'public, no-cache',
    'Content-Language': locale,
  };
  if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
    res.writeHead(304, cacheHeaders);
    res.end();
    return true;
  }
  res.writeHead(200, {
    ...cacheHeaders,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });

  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  res.end(body);
  return true;
}
