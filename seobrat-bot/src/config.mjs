import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BOT_ROOT = path.resolve(__dirname, '..');

export const RADIO_DEFAULT_FUNNEL_EVENTS = [
  { key: 'enter_ether', label: 'Вход в эфир' },
  { key: 'radio_play', label: 'Нажали Play' },
  { key: 'radio_pause', label: 'Пауза' },
  { key: 'channel_switch', label: 'Смена канала' },
  { key: 'view_change', label: 'Переключение экрана' },
  { key: 'dsp_toggle', label: 'Включение DSP EQ' },
  { key: 'dsp_preset_select', label: 'Выбор пресета DSP' },
  { key: 'waveform_moment_drop', label: 'Отметка на волне' },
  { key: 'chat_message_send', label: 'Сообщение в чат' },
  { key: 'language_switch', label: 'Смена языка' },
];

export const RADIO_DEFAULT_CUSTOM_DIMENSIONS = [
  { key: 'channels', dimension: 'customEvent:channel_id', title: 'Популярные каналы (channel_id)' },
  { key: 'views', dimension: 'customEvent:view', title: 'Экраны интерфейса (view)' },
  { key: 'presets', dimension: 'customEvent:preset_id', title: 'Пресеты DSP эквалайзера (preset_id)' },
];

export const RADIO_DEFAULT_FUNNEL_CONVERSION = {
  from: 'enter_ether',
  to: 'radio_play',
  label: 'Вход в эфир → Play',
  minFrom: 10,
  minRate: 0.5,
};

/**
 * Lightweight zero-dependency .env loader.
 * Does not override keys already present in targetEnv.
 */
export function loadDotEnv(envPath = path.join(BOT_ROOT, '.env'), targetEnv = process.env) {
  if (!fs.existsSync(envPath)) return;
  let content;
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {
    return;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIndex = normalized.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = normalized.slice(0, eqIndex).trim();
    if (!key || Object.prototype.hasOwnProperty.call(targetEnv, key)) continue;

    let value = normalized.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    targetEnv[key] = value;
  }
}

function parseOwnerIds(raw) {
  const values = String(raw ?? '').split(',').map((part) => part.trim());
  const ids = values.map(Number);
  if (!values.every((value, i) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(ids[i]))) {
    throw new Error('OWNER_IDS must contain explicit positive Telegram user IDs');
  }
  return [...new Set(ids)];
}

function parseCsvList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s || '').trim()).filter(Boolean);
  }
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function serviceUrl(value, envKey) {
  try {
    const url = new URL(String(value).trim());
    if (['http:', 'https:'].includes(url.protocol) && !url.username &&
        !url.password && !url.search && !url.hash) {
      return (url.origin + url.pathname).replace(/\/+$/, '');
    }
  } catch {
    // Report the variable name without its contents.
  }
  throw new Error(envKey + ' must contain an HTTP(S) URL without credentials, query or fragment');
}

function optionalServiceUrl(value, envKey) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  return serviceUrl(raw, envKey);
}

function resolveEnvField(raw, field, envField, env, fallback = '') {
  if (raw[envField]) {
    return String(env[raw[envField]] ?? '').trim();
  }
  if (raw[field] !== undefined && raw[field] !== null) {
    return String(raw[field]).trim();
  }
  return String(fallback ?? '').trim();
}

function sanitizeProjectId(rawId, fallback) {
  const cleaned = String(rawId || fallback || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return cleaned || 'default';
}

function normalizeFunnelEvents(raw, hasRadio) {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') return { key: item.trim(), label: item.trim() };
        if (item && typeof item === 'object' && item.key) {
          return { key: String(item.key).trim(), label: String(item.label || item.key).trim() };
        }
        return null;
      })
      .filter((item) => item && item.key);
  }
  return hasRadio ? RADIO_DEFAULT_FUNNEL_EVENTS : [];
}

function normalizeCustomDimensions(raw, hasRadio) {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (!item || typeof item !== 'object' || !item.key || !item.dimension) return null;
        return {
          key: String(item.key).trim(),
          dimension: String(item.dimension).trim(),
          title: String(item.title || item.key).trim(),
        };
      })
      .filter(Boolean);
  }
  return hasRadio ? RADIO_DEFAULT_CUSTOM_DIMENSIONS : [];
}

function normalizeAlternateLocales(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== 'object' || !item.lang || !item.path) return null;
      return {
        lang: String(item.lang).trim().toLowerCase(),
        path: String(item.path).trim(),
        ogLocale: String(item.ogLocale || '').trim(),
      };
    })
    .filter(Boolean);
}

function normalizeProject(raw, env, index) {
  const siteUrl = raw.siteUrl ? serviceUrl(raw.siteUrl, `PROJECT[${index}].SITE_URL`) : '';
  const hostname = siteUrl ? new URL(siteUrl).hostname : '';
  const id = sanitizeProjectId(raw.id, hostname.split('.')[0] || `site-${index + 1}`);
  const name = String(raw.name || hostname || id).trim();
  const shortName = String(raw.shortName || name).trim();
  const icon = String(raw.icon || '').trim();

  const radioApiBase = optionalServiceUrl(
    resolveEnvField(raw, 'radioApiBase', 'radioApiBaseEnv', env, ''),
    `PROJECT[${index}].RADIO_API_BASE`
  );
  const radioDbPath = resolveEnvField(raw, 'radioDbPath', 'radioDbPathEnv', env, '');
  const hasRadio = Boolean(radioApiBase);

  const productApiBase = optionalServiceUrl(
    resolveEnvField(raw, 'productApiBase', 'productApiBaseEnv', env, ''),
    `PROJECT[${index}].PRODUCT_API_BASE`
  );
  const productDbPath = resolveEnvField(raw, 'productDbPath', 'productDbPathEnv', env, '');
  const productInternalSecret = resolveEnvField(
    raw,
    'productInternalSecret',
    'productInternalSecretEnv',
    env,
    ''
  );
  const hasProduct = Boolean(productApiBase);

  const rawSeo = raw.seo && typeof raw.seo === 'object' ? raw.seo : {};
  const alternateLocales = normalizeAlternateLocales(rawSeo.alternateLocales);
  const defaultLocale = String(rawSeo.defaultLocale || (alternateLocales.length > 0 ? 'en' : '')).trim().toLowerCase();

  const expectedGoogleVerification = resolveEnvField(
    rawSeo,
    'expectedGoogleVerification',
    'expectedGoogleVerificationEnv',
    env,
    raw.expectedGoogleVerification ?? ''
  );
  const expectedYandexVerifications = parseCsvList(
    rawSeo.expectedYandexVerificationsEnv
      ? env[rawSeo.expectedYandexVerificationsEnv]
      : (rawSeo.expectedYandexVerifications ?? raw.expectedYandexVerifications ?? '')
  );
  const expectedBingVerification = resolveEnvField(
    rawSeo,
    'expectedBingVerification',
    'expectedBingVerificationEnv',
    env,
    raw.expectedBingVerification ?? ''
  );

  const gtmId = resolveEnvField(raw, 'gtmId', 'gtmIdEnv', env, '');
  const gaMeasurementId = resolveEnvField(raw, 'gaMeasurementId', 'gaMeasurementIdEnv', env, '');
  const analyticsMode = ['auto', 'gtm', 'gtag', 'deferred'].includes(raw.analyticsMode)
    ? raw.analyticsMode
    : 'auto';

  const gscSiteUrlRaw = resolveEnvField(raw, 'gscSiteUrl', 'gscSiteUrlEnv', env, '');
  const gscSiteUrl = gscSiteUrlRaw || (siteUrl ? `${siteUrl}/` : '');

  const indexNowKey = resolveEnvField(raw, 'indexNowKey', 'indexNowKeyEnv', env, '');
  const indexNowUrls = Array.isArray(raw.indexNowUrls)
    ? raw.indexNowUrls.map((u) => String(u || '').trim()).filter(Boolean)
    : null;
  const indexNowSitemapUrl = optionalServiceUrl(
    resolveEnvField(raw, 'indexNowSitemapUrl', 'indexNowSitemapUrlEnv', env, ''),
    `PROJECT[${index}].INDEXNOW_SITEMAP_URL`
  );

  const funnelEvents = normalizeFunnelEvents(raw.funnelEvents, hasRadio);
  const funnelConversion = raw.funnelConversion !== undefined
    ? raw.funnelConversion
    : (hasRadio ? RADIO_DEFAULT_FUNNEL_CONVERSION : null);
  const customDimensions = normalizeCustomDimensions(raw.customDimensions, hasRadio);

  const healthPath = rawSeo.healthPath !== undefined
    ? String(rawSeo.healthPath || '').trim()
    : (hasRadio ? '/api/health' : '');

  const yandexMetrikaId = resolveEnvField(raw, 'yandexMetrikaId', 'yandexMetrikaIdEnv', env, '');
  const yandexOauthToken = resolveEnvField(raw, 'yandexOauthToken', 'yandexOauthTokenEnv', env, '');
  const yandexWebmasterHost = resolveEnvField(raw, 'yandexWebmasterHost', 'yandexWebmasterHostEnv', env, '');
  const yandexDirectLogin = resolveEnvField(raw, 'yandexDirectLogin', 'yandexDirectLoginEnv', env, '');
  const yandexDirectToken = resolveEnvField(
    raw,
    'yandexDirectToken',
    'yandexDirectTokenEnv',
    env,
    yandexOauthToken
  );
  const yandexDirectCampaignIds = parseCsvList(
    raw.yandexDirectCampaignIdsEnv
      ? env[raw.yandexDirectCampaignIdsEnv]
      : (raw.yandexDirectCampaignIds ?? '')
  )
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  const yandexDirectLowBalanceRub = Math.max(0, Number(raw.yandexDirectLowBalanceRub || 0) || 0);
  const hasDirect = Boolean(yandexDirectLogin && yandexDirectToken);

  const project = {
    id,
    name,
    shortName,
    icon,
    siteUrl,
    hasRadio,
    radioApiBase,
    radioDbPath,
    hasProduct,
    productApiBase,
    productDbPath,
    productInternalSecret,
    productHealthPath: String(raw.productHealthPath || '/api/health').trim(),
    productAbStatsPath: String(raw.productAbStatsPath || '/api/internal/admin/ab-stats').trim(),
    productUsersPath: String(raw.productUsersPath || '/api/internal/admin/users').trim(),
    productPaymentsPath: String(raw.productPaymentsPath || '/api/internal/admin/payments').trim(),
    notifyNewUsers: Boolean(raw.notifyNewUsers),
    notifyNewPayments: Boolean(raw.notifyNewPayments),

    ga4PropertyId: resolveEnvField(raw, 'ga4PropertyId', 'ga4PropertyIdEnv', env, ''),
    gscSiteUrl,
    googleSaJsonPath: resolveEnvField(
      raw,
      'googleSaJsonPath',
      'googleSaJsonPathEnv',
      env,
      env.GOOGLE_SA_JSON_PATH || ''
    ),
    googleOauthClientId: resolveEnvField(
      raw,
      'googleOauthClientId',
      'googleOauthClientIdEnv',
      env,
      env.GOOGLE_OAUTH_CLIENT_ID || ''
    ),
    googleOauthClientSecret: resolveEnvField(
      raw,
      'googleOauthClientSecret',
      'googleOauthClientSecretEnv',
      env,
      env.GOOGLE_OAUTH_CLIENT_SECRET || ''
    ),
    googleOauthRefreshToken: resolveEnvField(
      raw,
      'googleOauthRefreshToken',
      'googleOauthRefreshTokenEnv',
      env,
      env.GOOGLE_OAUTH_REFRESH_TOKEN || ''
    ),

    yandexMetrikaId,
    yandexOauthToken,
    yandexWebmasterHost,
    hasDirect,
    yandexDirectLogin,
    yandexDirectToken,
    yandexDirectCampaignIds,
    yandexDirectLowBalanceRub,

    clarityProjectId: resolveEnvField(raw, 'clarityProjectId', 'clarityProjectIdEnv', env, ''),
    clarityApiToken: resolveEnvField(raw, 'clarityApiToken', 'clarityApiTokenEnv', env, ''),

    bingApiKey: resolveEnvField(raw, 'bingApiKey', 'bingApiKeyEnv', env, ''),
    psiApiKey: resolveEnvField(raw, 'psiApiKey', 'psiApiKeyEnv', env, env.PSI_API_KEY || ''),
    indexNowKey,
    indexNowUrls,
    indexNowSitemapUrl,

    gtmId,
    gaMeasurementId,
    analyticsMode,
    funnelEvents,
    funnelConversion,
    customDimensions,

    expectedGoogleVerification,
    expectedYandexVerifications,
    expectedBingVerification,

    seo: {
      defaultLocale,
      xDefaultLocale: String(rawSeo.xDefaultLocale || defaultLocale).trim().toLowerCase(),
      alternateLocales,
      deferredAnalyticsProviders: parseCsvList(rawSeo.deferredAnalyticsProviders ?? '')
        .map((p) => p.toLowerCase())
        .filter((p) => ['ga4', 'gtm', 'clarity'].includes(p)),
      ogImagePath: String(rawSeo.ogImagePath || '').trim(),
      expectedTwitterCards: Array.isArray(rawSeo.expectedTwitterCards) && rawSeo.expectedTwitterCards.length > 0
        ? rawSeo.expectedTwitterCards.map((c) => String(c).trim().toLowerCase())
        : ['summary_large_image', 'summary'],
      jsonLdRequireGraph: Boolean(rawSeo.jsonLdRequireGraph),
      consentMetaName: String(rawSeo.consentMetaName || '').trim(),
      healthPath,
      requireApiNoindex: rawSeo.requireApiNoindex !== undefined ? Boolean(rawSeo.requireApiNoindex) : hasRadio,
      requireLlmsTxt: rawSeo.requireLlmsTxt !== undefined ? Boolean(rawSeo.requireLlmsTxt) : hasRadio,
      requireIndexNow: rawSeo.requireIndexNow !== undefined ? Boolean(rawSeo.requireIndexNow) : Boolean(indexNowKey),
      expectedGoogleVerification,
      googleDnsVerification: String(rawSeo.googleDnsVerification || '').trim(),
      yandexDnsVerification: String(rawSeo.yandexDnsVerification || '').trim(),
      expectedYandexVerifications,
      expectedBingVerification,
    },
  };

  return project;
}

function buildSingleProjectFromEnv(env) {
  const rawSiteUrl = String(env.SITE_URL || '').trim();
  const hasRadioEnv = Boolean(String(env.RADIO_API_BASE || '').trim() || String(env.RADIO_DB_PATH || '').trim());
  const radioApiBase = String(env.RADIO_API_BASE || '').trim();
  const rawLocales = parseCsvList(env.SEO_ALTERNATE_LOCALES || '');
  const alternateLocales = rawLocales.length > 0
    ? rawLocales.map((entry) => {
        const [lang, localePath, ogLocale] = entry.split('|');
        return { lang, path: localePath || `/?lang=${lang}`, ogLocale: ogLocale || '' };
      })
    : (hasRadioEnv || env.SEO_RU_PATH ? [{ lang: 'ru', path: env.SEO_RU_PATH || '/?lang=ru', ogLocale: 'ru_RU' }] : []);

  return normalizeProject(
    {
      id: env.PROJECT_ID || 'default',
      name: env.PROJECT_NAME || (rawSiteUrl ? new URL(serviceUrl(rawSiteUrl, 'SITE_URL')).hostname : 'Site'),
      shortName: env.PROJECT_SHORT_NAME || env.PROJECT_NAME || '',
      siteUrl: rawSiteUrl,
      radioApiBase,
      radioDbPath: env.RADIO_DB_PATH || '',
      ga4PropertyId: env.GA4_PROPERTY_ID || '',
      gscSiteUrl: env.GSC_SITE_URL || '',
      googleSaJsonPath: env.GOOGLE_SA_JSON_PATH || '',
      googleOauthClientId: env.GOOGLE_OAUTH_CLIENT_ID || '',
      googleOauthClientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET || '',
      googleOauthRefreshToken: env.GOOGLE_OAUTH_REFRESH_TOKEN || '',
      yandexMetrikaId: env.YANDEX_METRIKA_ID || '',
      yandexOauthToken: env.YANDEX_OAUTH_TOKEN || '',
      yandexWebmasterHost: env.YANDEX_WEBMASTER_HOST || '',
      clarityProjectId: env.CLARITY_PROJECT_ID || '',
      clarityApiToken: env.CLARITY_API_TOKEN || '',
      bingApiKey: env.BING_API_KEY || '',
      psiApiKey: env.PSI_API_KEY || '',
      indexNowKey: env.INDEXNOW_KEY || '',
      indexNowUrls: env.INDEXNOW_URLS ? parseCsvList(env.INDEXNOW_URLS) : null,
      indexNowSitemapUrl: env.INDEXNOW_SITEMAP_URL || '',
      gtmId: env.GTM_ID || '',
      gaMeasurementId: env.GA_MEASUREMENT_ID || '',
      analyticsMode: env.ANALYTICS_MODE || 'auto',
      seo: {
        defaultLocale: env.SEO_DEFAULT_LOCALE || (alternateLocales.length > 0 ? 'en' : ''),
        xDefaultLocale: env.SEO_X_DEFAULT_LOCALE || '',
        alternateLocales,
        deferredAnalyticsProviders: parseCsvList(env.SEO_DEFERRED_ANALYTICS_PROVIDERS || ''),
        ogImagePath: env.SEO_OG_IMAGE_PATH || '',
        jsonLdRequireGraph: env.SEO_JSONLD_REQUIRE_GRAPH === '1',
        consentMetaName: env.SEO_CONSENT_META_NAME || '',
        healthPath: env.SEO_HEALTH_PATH !== undefined ? env.SEO_HEALTH_PATH : '/api/health',
        requireApiNoindex: env.SEO_REQUIRE_API_NOINDEX !== '0',
        requireLlmsTxt: env.SEO_REQUIRE_LLMS_TXT !== '0',
        requireIndexNow: env.SEO_REQUIRE_INDEXNOW === '1' || Boolean(env.INDEXNOW_KEY),
        expectedGoogleVerification: env.EXPECTED_GOOGLE_VERIFICATION || '',
        googleDnsVerification: env.GOOGLE_DNS_VERIFICATION || '',
        expectedYandexVerifications: env.EXPECTED_YANDEX_VERIFICATIONS || '',
        expectedBingVerification: env.EXPECTED_BING_VERIFICATION || '',
      },
    },
    env,
    0
  );
}

function loadProjectsFile(projectsPath, env) {
  if (!fs.existsSync(projectsPath)) {
    throw new Error('PROJECTS_CONFIG_PATH file does not exist');
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(projectsPath, 'utf8'));
  } catch {
    throw new Error('PROJECTS_CONFIG_PATH contains invalid JSON');
  }
  const rawList = Array.isArray(parsed) ? parsed : parsed?.projects;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new Error('PROJECTS_CONFIG_PATH must define a non-empty projects array');
  }
  const seenIds = new Set();
  return rawList.map((raw, idx) => {
    const project = normalizeProject(raw, env, idx);
    if (!project.siteUrl) {
      throw new Error(`PROJECTS_CONFIG_PATH project "${project.id}" requires siteUrl`);
    }
    if (seenIds.has(project.id)) {
      throw new Error(`PROJECTS_CONFIG_PATH contains duplicate project id "${project.id}"`);
    }
    seenIds.add(project.id);
    return project;
  });
}

export function loadConfig(env = process.env, options = {}) {
  if (options.loadEnvFile !== false) {
    loadDotEnv(options.envPath || path.join(BOT_ROOT, '.env'), env);
  }

  const ownerIds = parseOwnerIds(env.OWNER_IDS);
  const projectsConfigPath = String(env.PROJECTS_CONFIG_PATH || '').trim();
  const projects = projectsConfigPath
    ? loadProjectsFile(projectsConfigPath, env)
    : [buildSingleProjectFromEnv(env)];

  const primary = projects[0];
  const defaultBotDb = fs.existsSync('/var/lib/seobrat-bot')
    ? '/var/lib/seobrat-bot/seobrat.sqlite'
    : path.join(BOT_ROOT, 'data', 'seobrat.sqlite');

  const config = {
    ...primary,
    telegramBotToken: String(env.TELEGRAM_BOT_TOKEN || '').trim(),
    ownerIds,
    botDbPath: String(env.BOT_DB_PATH || defaultBotDb).trim(),
    projectsConfigPath,
    projects,
    defaultProjectId: primary.id,
    getProject(projectId) {
      if (!projectId) return projects[0];
      return projects.find((item) => item.id === projectId) || projects[0];
    },
    setupTelegramProfile: env.TELEGRAM_SETUP_PROFILE === '1',
    avatarPath: path.join(BOT_ROOT, 'assets', 'avatar.png'),
  };

  if (options.requireToken) {
    if (!config.telegramBotToken) {
      throw new Error('TELEGRAM_BOT_TOKEN is required');
    }
    if (!primary.siteUrl) {
      throw new Error('SITE_URL is required');
    }
  }

  return config;
}
