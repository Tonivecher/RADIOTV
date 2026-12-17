import crypto from 'node:crypto';
import fs from 'node:fs';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
];

const FUNNEL_EVENTS = [
  'enter_ether',
  'radio_play',
  'radio_pause',
  'channel_switch',
  'view_change',
  'dsp_toggle',
  'dsp_preset_select',
  'waveform_moment_drop',
  'chat_message_send',
  'language_switch',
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
    return { status: 'not_configured', reason: `Файл ключа Google SA не найден: ${jsonPath}` };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    if (!parsed.client_email || !parsed.private_key) {
      return { status: 'error', reason: 'В Google SA JSON нет client_email или private_key' };
    }
    return { status: 'ok', sa: parsed };
  } catch (err) {
    return { status: 'error', reason: `Не удалось прочитать Google SA JSON: ${err.message}` };
  }
}

export async function getGoogleAccessToken(config, { fetchImpl = globalThis.fetch } = {}) {
  const saResult = readServiceAccount(config.googleSaJsonPath);
  if (saResult.status !== 'ok') {
    return saResult;
  }

  const cacheKey = `${saResult.sa.client_email}:${config.googleSaJsonPath}`;
  const cached = tokenMemoryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return { status: 'ok', token: cached.token };
  }

  const assertion = signGoogleJwt(saResult.sa, GOOGLE_SCOPES);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetchImpl(saResult.sa.token_uri || GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) {
      return {
        status: 'error',
        reason: data?.error_description || data?.error || `OAuth HTTP ${res.status}`,
      };
    }
    // Cache access token for 50 minutes
    tokenMemoryCache.set(cacheKey, {
      token: data.access_token,
      expiresAt: Date.now() + 50 * 60 * 1000,
    });
    return { status: 'ok', token: data.access_token };
  } catch (err) {
    return {
      status: 'error',
      reason: err.name === 'AbortError' ? 'Таймаут Google OAuth' : err.message,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function googleApiFetch(fetchImpl, url, token, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return { ok: false, status: res.status, error: msg, data };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err.name === 'AbortError' ? 'Таймаут Google API' : err.message,
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function periodToGa4StartDate(period) {
  if (period === '1d') return '1daysAgo';
  if (period === '30d') return '30daysAgo';
  return '7daysAgo';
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
    googleApiFetch(fetchImpl, base, auth.token, {
      method: 'POST',
      body: { metrics: [{ name: 'activeUsers' }, { name: 'eventCount' }] },
    }),
    googleApiFetch(fetchImpl, base, auth.token, {
      method: 'POST',
      body: {
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }],
        limit: 8,
      },
    }),
    googleApiFetch(fetchImpl, base, auth.token, {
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

  const cacheKey = `ga4:${config.ga4PropertyId}:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const auth = await getGoogleAccessToken(config, { fetchImpl });
  if (auth.status !== 'ok') return auth;

  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(
    config.ga4PropertyId
  )}:runReport`;
  const dateRanges = [{ startDate: periodToGa4StartDate(period), endDate: 'today' }];

  const [
    summaryRes,
    eventsRes,
    countriesRes,
    sourcesRes,
    channelsRes,
    viewsRes,
    presetsRes,
  ] = await Promise.all([
    googleApiFetch(fetchImpl, url, auth.token, {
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
    googleApiFetch(fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'eventName' }],
        metrics: [{ name: 'eventCount' }],
        dimensionFilter: {
          filter: {
            fieldName: 'eventName',
            inListFilter: { values: FUNNEL_EVENTS },
          },
        },
        limit: 20,
      },
    }),
    googleApiFetch(fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'country' }],
        metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
        orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
        limit: 6,
      },
    }),
    googleApiFetch(fetchImpl, url, auth.token, {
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
    googleApiFetch(fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'customEvent:channel_id' }],
        metrics: [{ name: 'eventCount' }],
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
        limit: 8,
      },
    }),
    googleApiFetch(fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'customEvent:view' }],
        metrics: [{ name: 'eventCount' }],
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
        limit: 8,
      },
    }),
    googleApiFetch(fetchImpl, url, auth.token, {
      method: 'POST',
      body: {
        dateRanges,
        dimensions: [{ name: 'customEvent:preset_id' }],
        metrics: [{ name: 'eventCount' }],
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
        limit: 8,
      },
    }),
  ]);

  if (!summaryRes.ok) {
    return { status: 'error', reason: summaryRes.error };
  }

  const row = summaryRes.data?.rows?.[0];
  const funnel = {};
  for (const ev of FUNNEL_EVENTS) funnel[ev] = 0;
  for (const r of eventsRes.data?.rows || []) {
    const name = r.dimensionValues?.[0]?.value;
    if (name) funnel[name] = parseMetricNumber(r, 0);
  }

  const mapDimRows = (res) =>
    res.ok
      ? (res.data?.rows || [])
          .map((r) => ({
            key: r.dimensionValues?.[0]?.value || '',
            count: parseMetricNumber(r, 0),
          }))
          .filter((item) => item.key && item.key !== '(not set)')
      : [];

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
    customDimensions: {
      channels: mapDimRows(channelsRes),
      views: mapDimRows(viewsRes),
      presets: mapDimRows(presetsRes),
    },
    fromCache: false,
  };

  if (db) {
    db.setCache(cacheKey, result, 300);
  }
  return result;
}

function formatDateIso(daysAgo) {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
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

  const cacheKey = `gsc:${config.gscSiteUrl}:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const auth = await getGoogleAccessToken(config, { fetchImpl });
  if (auth.status !== 'ok') return auth;

  const days = period === '7d' ? 7 : 28;
  // GSC has a ~2 day lag, query up to today (API returns latest available)
  const startDate = formatDateIso(days + 1);
  const endDate = formatDateIso(1);

  const encodedSite = encodeURIComponent(config.gscSiteUrl);
  const queryUrl = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`;
  const sitemapsUrl = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodedSite}/sitemaps`;

  const [totalsRes, queriesRes, pagesRes, sitemapsRes] = await Promise.all([
    googleApiFetch(fetchImpl, queryUrl, auth.token, {
      method: 'POST',
      body: { startDate, endDate },
    }),
    googleApiFetch(fetchImpl, queryUrl, auth.token, {
      method: 'POST',
      body: { startDate, endDate, dimensions: ['query'], rowLimit: 10 },
    }),
    googleApiFetch(fetchImpl, queryUrl, auth.token, {
      method: 'POST',
      body: { startDate, endDate, dimensions: ['page'], rowLimit: 5 },
    }),
    googleApiFetch(fetchImpl, sitemapsUrl, auth.token),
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
      clicks: Number(totalRow.clicks || 0),
      impressions: Number(totalRow.impressions || 0),
      ctr: Number(totalRow.ctr || 0),
      position: Number(totalRow.position || 0),
    },
    topQueries: (queriesRes.data?.rows || []).map((r) => ({
      query: r.keys?.[0] || '',
      clicks: Number(r.clicks || 0),
      impressions: Number(r.impressions || 0),
      ctr: Number(r.ctr || 0),
      position: Number(r.position || 0),
    })),
    topPages: (pagesRes.data?.rows || []).map((r) => ({
      page: r.keys?.[0] || '',
      clicks: Number(r.clicks || 0),
      impressions: Number(r.impressions || 0),
      ctr: Number(r.ctr || 0),
      position: Number(r.position || 0),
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
        warnings: Number(s.warnings || 0),
        errors: Number(s.errors || 0),
        submitted: Number(webContent?.submitted || 0),
        indexed: Number(webContent?.indexed || 0),
      };
    }),
    fromCache: false,
  };

  if (db) {
    db.setCache(cacheKey, result, 600);
  }
  return result;
}
