import crypto from 'node:crypto';
import fs from 'node:fs';
import { finiteNumber } from '../reliability.mjs';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
];

const tokenMemoryCache = new Map();

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Pure Node.js RS256 JWT signer for Google Service Account credentials.
 */
export function signGoogleJwt(
  serviceAccount,
  scopes = GOOGLE_SCOPES,
  nowSec = Math.floor(Date.now() / 1000)
) {
  if (!serviceAccount?.client_email || !serviceAccount?.private_key) {
    throw new Error('Google Service Account JSON missing client_email or private_key');
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: serviceAccount.client_email,
    scope: Array.isArray(scopes) ? scopes.join(' ') : String(scopes),
    aud: serviceAccount.token_uri || GOOGLE_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(serviceAccount.private_key);

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function readServiceAccount(jsonPath) {
  if (!jsonPath) {
    return { status: 'not_configured', reason: 'Не указан GOOGLE_SA_JSON_PATH' };
  }
  if (!fs.existsSync(jsonPath)) {
    return { status: 'not_configured', reason: 'Файл ключа Google SA не найден' };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    if (!parsed.client_email || !parsed.private_key) {
      return { status: 'error', reason: 'В Google SA JSON нет client_email или private_key' };
    }
    return { status: 'ok', sa: parsed };
  } catch {
    return { status: 'error', reason: 'Не удалось прочитать Google SA JSON' };
  }
}

function hasOauthRefreshCredentials(config) {
  return Boolean(
    config.googleOauthClientId &&
    config.googleOauthClientSecret &&
    config.googleOauthRefreshToken
  );
}

export function isGoogleAuthConfigured(config) {
  if (hasOauthRefreshCredentials(config)) return true;
  return Boolean(config.googleSaJsonPath && fs.existsSync(config.googleSaJsonPath));
}

function authCacheKey(config) {
  if (config.googleSaJsonPath) return `sa:${config.googleSaJsonPath}`;
  if (hasOauthRefreshCredentials(config)) {
    const hash = crypto
      .createHash('sha256')
      .update(`${config.googleOauthClientId}:${config.googleOauthRefreshToken}`)
      .digest('hex')
      .slice(0, 16);
    return `oauth:${hash}`;
  }
  return null;
}

export async function getGoogleAccessToken(config, { fetchImpl = globalThis.fetch } = {}) {
  const key = authCacheKey(config);
  if (!key) {
    return { status: 'not_configured', reason: 'Не настроены ключи Google API (SA JSON или OAuth)' };
  }
  let cache = tokenMemoryCache.get(key);
  if (!cache) {
    cache = {};
    tokenMemoryCache.set(key, cache);
  }
  if (cache.expiresAt > Date.now()) return { status: 'ok', token: cache.token };
  cache.inFlight ??= requestAccessToken(config, fetchImpl, cache).finally(() => { cache.inFlight = null; });
  return cache.inFlight;
}

async function requestAccessToken(config, fetchImpl, cache) {
  const started = Date.now();
  try {
    let bodyParams;
    if (config.googleSaJsonPath && (fs.existsSync(config.googleSaJsonPath) || !hasOauthRefreshCredentials(config))) {
      const saResult = readServiceAccount(config.googleSaJsonPath);
      if (saResult.status !== 'ok') return saResult;
      const assertion = signGoogleJwt({ ...saResult.sa, token_uri: GOOGLE_TOKEN_URL });
      bodyParams = new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      });
    } else if (hasOauthRefreshCredentials(config)) {
      bodyParams = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: config.googleOauthClientId,
        client_secret: config.googleOauthClientSecret,
        refresh_token: config.googleOauthRefreshToken,
      });
    } else {
      return { status: 'not_configured', reason: 'Не настроены ключи Google API' };
    }

    const res = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
      signal: AbortSignal.timeout(12_000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { status: 'error', reason: `OAuth HTTP ${res.status}` };
    const seconds = Number(data?.expires_in);
    if (typeof data?.access_token !== 'string' || !data.access_token ||
        !Number.isSafeInteger(seconds) || seconds <= 0) {
      return { status: 'error', reason: 'Некорректный ответ Google OAuth' };
    }
    cache.token = data.access_token;
    cache.expiresAt = started + (seconds - Math.min(60, seconds * 0.1)) * 1000;
    return { status: 'ok', token: cache.token };
  } catch (error) {
    return {
      status: 'error',
      reason: error.name === 'TimeoutError' ? 'Таймаут Google OAuth' : 'Не удалось получить токен Google OAuth',
    };
  }
}

async function googleApiFetch(config, fetchImpl, url, token, options) {
  const result = await requestGoogleApi(fetchImpl, url, token, options);
  if (result.status !== 401) return result;
  const key = authCacheKey(config);
  const cache = key ? tokenMemoryCache.get(key) : null;
  if (cache?.token === token) cache.expiresAt = 0;
  const refreshed = await getGoogleAccessToken(config, { fetchImpl });
  if (refreshed.status !== 'ok') return { ...result, error: refreshed.reason };
  const retry = await requestGoogleApi(fetchImpl, url, refreshed.token, options);
  if (retry.status === 401 && cache?.token === refreshed.token) cache.expiresAt = 0;
  return retry;
}

async function requestGoogleApi(fetchImpl, url, token, { method = 'GET', body } = {}) {
  try {
    const res = await fetchImpl(url, {
      method,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}`, data: null };
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        (data.rows !== undefined && (!Array.isArray(data.rows) || data.rows.some((row) => !row || typeof row !== 'object'))) ||
        (data.sitemap !== undefined && !Array.isArray(data.sitemap)) ||
        (url.startsWith('https://analyticsdata.googleapis.com/') &&
          !Array.isArray(data.metricHeaders) && !Array.isArray(data.rows) &&
          !(typeof data.kind === 'string' && data.kind.startsWith('analyticsData#')))) {
      return { ok: false, malformed: true, status: res.status, error: 'Некорректный ответ Google API', data: null };
    }
    return { ok: true, status: res.status, data };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error.name === 'TimeoutError' ? 'Таймаут Google API' : 'Ошибка запроса Google API',
      data: null,
    };
  }
}

function periodToGa4StartDate(period) {
  if (period === '1d') return 'yesterday';
  if (period === '30d') return '29daysAgo';
  return '6daysAgo';
}

function parseMetricNumber(row, index) {
  const raw = row?.metricValues?.[index]?.value;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

export async function collectGa4Realtime(config, { fetchImpl = globalThis.fetch } = {}) {
  if (!config.ga4PropertyId) {
    return { status: 'not_configured', reason: 'Не указан GA4_PROPERTY_ID' };
  }
  const auth = await getGoogleAccessToken(config, { fetchImpl });
  if (auth.status !== 'ok') return auth;

  const base = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(
    config.ga4PropertyId
  )}:runRealtimeReport`;

  const [totalsRes, eventsRes, countriesRes] = await Promise.all([
    googleApiFetch(config, fetchImpl, base, auth.token, {
      method: 'POST',
      body: { metrics: [{ name: 'activeUsers' }, { name: 'eventCount' }] },
    }),
    googleApiFetch(config, fetchImpl, base, auth.token, {
      method: 'POST',
      body: {
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }],
        limit: 8,
      },
    }),
    googleApiFetch(config, fetchImpl, base, auth.token, {
      method: 'POST',
      body: {
        dimensions: [{ name: 'country' }],
        metrics: [{ name: 'activeUsers' }],
        limit: 5,
      },
    }),
  ]);

  if (!totalsRes.ok) {
    return { status: 'error', reason: totalsRes.error };
  }

  const totalRow = totalsRes.data?.rows?.[0];
  return {
    status: 'ok',
    fetchedAt: Date.now(),
    activeUsers30m: parseMetricNumber(totalRow, 0),
    eventCount30m: parseMetricNumber(totalRow, 1),
    topEvents: (eventsRes.data?.rows || []).map((r) => ({
      name: r.dimensionValues?.[0]?.value || '',
      count: parseMetricNumber(r, 0),
    })),
    countries: (countriesRes.data?.rows || []).map((r) => ({
      country: r.dimensionValues?.[0]?.value || 'Unknown',
      users: parseMetricNumber(r, 0),
    })),
  };
}

export async function collectGa4Report(
  config,
  period = '7d',
  { db = null, fetchImpl = globalThis.fetch, force = false } = {}
) {
  if (!config.ga4PropertyId) {
    return { status: 'not_configured', reason: 'Не указан GA4_PROPERTY_ID' };
  }

  const cacheKey = `ga4:${config.ga4PropertyId}:v3:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const auth = await getGoogleAccessToken(config, { fetchImpl });
  if (auth.status !== 'ok') return auth;

  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(
    config.ga4PropertyId
  )}:runReport`;
  const dateRanges = [{ startDate: periodToGa4StartDate(period), endDate: period === '1d' ? 'yesterday' : 'today' }];

  const funnelEvents = Array.isArray(config.funnelEvents)
    ? config.funnelEvents.map((ev) => (typeof ev === 'string' ? ev : ev.key)).filter(Boolean)
    : [];
  const customDimSpecs = Array.isArray(config.customDimensions) ? config.customDimensions : [];

  const [
    summaryRes,
    eventsRes,
    countriesRes,
    sourcesRes,
    ...dimResponses
  ] = await Promise.all([
    googleApiFetch(config, fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        metrics: [
          { name: 'activeUsers' },
          { name: 'sessions' },
          { name: 'engagedSessions' },
          { name: 'engagementRate' },
          { name: 'averageSessionDuration' },
          { name: 'screenPageViews' },
        ],
      },
    }),
    funnelEvents.length > 0
      ? googleApiFetch(config, fetchImpl, url, auth.token, {
          method: 'POST',
          body: {
            dateRanges,
            dimensions: [{ name: 'eventName' }],
            metrics: [{ name: 'eventCount' }],
            dimensionFilter: {
              filter: {
                fieldName: 'eventName',
                inListFilter: { values: funnelEvents },
              },
            },
            limit: Math.max(20, funnelEvents.length),
          },
        })
      : Promise.resolve({ ok: true, data: { rows: [] } }),
    googleApiFetch(config, fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'country' }],
        metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 6,
      },
    }),
    googleApiFetch(config, fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'sessionDefaultChannelGroup' }],
        metrics: [{ name: 'sessions' }, { name: 'activeUsers' }],
        orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
        limit: 6,
      },
    }),
    // Custom dimensions — may fail independently if not yet registered in GA4 Admin
    ...customDimSpecs.map((spec) =>
      googleApiFetch(config, fetchImpl, url, auth.token, {
        method: 'POST',
        body: {
          dateRanges,
          dimensions: [{ name: spec.dimension }],
          metrics: [{ name: 'eventCount' }],
          orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
          limit: 8,
        },
      })
    ),
  ]);

  if (!summaryRes.ok) {
    return { status: 'error', reason: summaryRes.error };
  }

  const row = summaryRes.data?.rows?.[0];
  const funnel = {};
  for (const ev of funnelEvents) funnel[ev] = eventsRes.ok ? 0 : null;
  for (const r of eventsRes.data?.rows || []) {
    const name = r.dimensionValues?.[0]?.value;
    if (name) funnel[name] = parseMetricNumber(r, 0);
  }

  const mapDimRows = (res) =>
    res?.ok
      ? (res.data?.rows || [])
          .map((r) => ({
            key: r.dimensionValues?.[0]?.value || '',
            count: parseMetricNumber(r, 0),
          }))
          .filter((item) => item.key && item.key !== '(not set)')
      : [];

  const customDimensions = {};
  for (const [idx, spec] of customDimSpecs.entries()) {
    customDimensions[spec.key] = mapDimRows(dimResponses[idx]);
  }

  const result = {
    status: 'ok',
    period,
    fetchedAt: Date.now(),
    summary: {
      activeUsers: parseMetricNumber(row, 0),
      sessions: parseMetricNumber(row, 1),
      engagedSessions: parseMetricNumber(row, 2),
      engagementRate: parseMetricNumber(row, 3),
      avgSessionDurationSec: parseMetricNumber(row, 4),
      pageViews: parseMetricNumber(row, 5),
    },
    funnel,
    countries: (countriesRes.data?.rows || []).map((r) => ({
      country: r.dimensionValues?.[0]?.value || 'Unknown',
      users: parseMetricNumber(r, 0),
      sessions: parseMetricNumber(r, 1),
    })),
    channelGroups: (sourcesRes.data?.rows || []).map((r) => ({
      channel: r.dimensionValues?.[0]?.value || 'Other',
      sessions: parseMetricNumber(r, 0),
      users: parseMetricNumber(r, 1),
    })),
    customDimensions,
    fromCache: false,
  };

  const responses = [summaryRes, eventsRes, countriesRes, sourcesRes, ...dimResponses];
  if (db && responses.every((response) => !response.malformed)) {
    db.setCache(cacheKey, result, 300);
  }
  return result;
}

function formatDateIso(daysAgo, today) {
  const d = new Date(today - daysAgo * 86400_000);
  return d.toISOString().slice(0, 10);
}

export async function collectGscReport(
  config,
  period = '28d',
  { db = null, fetchImpl = globalThis.fetch, force = false } = {}
) {
  if (!config.gscSiteUrl) {
    return { status: 'not_configured', reason: 'Не указан GSC_SITE_URL' };
  }

  const cacheKey = `gsc:${config.gscSiteUrl}:v2:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const auth = await getGoogleAccessToken(config, { fetchImpl });
  if (auth.status !== 'ok') return auth;

  const days = period === '7d' ? 7 : 28;
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format();
  const today = Date.parse(`${localDate}T00:00:00Z`);
  const startDate = formatDateIso(days, today);
  const endDate = formatDateIso(1, today);

  const encodedSite = encodeURIComponent(config.gscSiteUrl);
  const queryUrl = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`;
  const sitemapsUrl = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodedSite}/sitemaps`;

  const [totalsRes, queriesRes, pagesRes, sitemapsRes] = await Promise.all([
    googleApiFetch(config, fetchImpl, queryUrl, auth.token, {
      method: 'POST',
      body: { startDate, endDate },
    }),
    googleApiFetch(config, fetchImpl, queryUrl, auth.token, {
      method: 'POST',
      body: { startDate, endDate, dimensions: ['query'], rowLimit: 10 },
    }),
    googleApiFetch(config, fetchImpl, queryUrl, auth.token, {
      method: 'POST',
      body: { startDate, endDate, dimensions: ['page'], rowLimit: 5 },
    }),
    googleApiFetch(config, fetchImpl, sitemapsUrl, auth.token),
  ]);

  if (!totalsRes.ok) {
    return { status: 'error', reason: totalsRes.error };
  }

  const totalRow = totalsRes.data?.rows?.[0] || {};
  const result = {
    status: 'ok',
    period: `${days}d`,
    range: { startDate, endDate },
    fetchedAt: Date.now(),
    totals: {
      clicks: finiteNumber(totalRow.clicks),
      impressions: finiteNumber(totalRow.impressions),
      ctr: finiteNumber(totalRow.ctr),
      position: finiteNumber(totalRow.position),
    },
    queriesAvailable: queriesRes.ok,
    topQueries: (queriesRes.data?.rows || []).map((r) => ({
      query: r.keys?.[0] || '',
      clicks: finiteNumber(r.clicks),
      impressions: finiteNumber(r.impressions),
      ctr: finiteNumber(r.ctr),
      position: finiteNumber(r.position),
    })),
    topPages: (pagesRes.data?.rows || []).map((r) => ({
      page: r.keys?.[0] || '',
      clicks: finiteNumber(r.clicks),
      impressions: finiteNumber(r.impressions),
      ctr: finiteNumber(r.ctr),
      position: finiteNumber(r.position),
    })),
    sitemaps: (sitemapsRes.data?.sitemap || []).map((s) => {
      const webContent = Array.isArray(s.contents)
        ? s.contents.find((c) => c.type === 'web') || s.contents[0]
        : null;
      return {
        path: s.path,
        lastSubmitted: s.lastSubmitted || null,
        lastDownloaded: s.lastDownloaded || null,
        isPending: Boolean(s.isPending),
        warnings: finiteNumber(s.warnings),
        errors: finiteNumber(s.errors),
        submitted: Number(webContent?.submitted || 0),
        indexed: Number(webContent?.indexed || 0),
      };
    }),
    fromCache: false,
  };

  if (db && [totalsRes, queriesRes, pagesRes, sitemapsRes].every((response) => response.ok)) {
    db.setCache(cacheKey, result, 600);
  }
  return result;
}
