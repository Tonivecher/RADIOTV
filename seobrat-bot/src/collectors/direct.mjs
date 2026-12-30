import { setTimeout as sleep } from 'node:timers/promises';
import { finiteNumber } from '../reliability.mjs';

const DIRECT_CAMPAIGNS_URL = 'https://api.direct.yandex.com/json/v501/campaigns';
const DIRECT_REPORTS_URL = 'https://api.direct.yandex.com/json/v5/reports';
const DIRECT_LIVE4_URL = 'https://api.direct.yandex.ru/live/v4/json/';
const DIRECT_CACHE_TTL_SEC = 600;

function periodToDirectDateRange(period) {
  if (period === '1d') return 'YESTERDAY';
  if (period === '30d') return 'LAST_30_DAYS';
  return 'LAST_7_DAYS';
}

function parseDirectNumber(raw) {
  if (raw === undefined || raw === null) return 0;
  const cleaned = String(raw).trim();
  if (!cleaned || cleaned === '--') return 0;
  const num = Number(cleaned.replace(',', '.'));
  return Number.isFinite(num) ? num : 0;
}

export function parseDirectReportTsv(tsv) {
  if (typeof tsv !== 'string') return null;
  const lines = tsv
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;
  const headers = lines[0].split('\t').map((h) => h.trim());
  if (!headers.includes('CampaignId')) return null;

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t');
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = cols[j] ?? '';
    }
    rows.push({
      campaignId: Number(row.CampaignId),
      campaignName: String(row.CampaignName || ''),
      impressions: parseDirectNumber(row.Impressions),
      clicks: parseDirectNumber(row.Clicks),
      ctr: parseDirectNumber(row.Ctr),
      avgCpc: parseDirectNumber(row.AvgCpc),
      cost: parseDirectNumber(row.Cost),
      conversions: parseDirectNumber(row.Conversions),
    });
  }
  return rows;
}

async function fetchDirectJson(fetchImpl, url, body, headers = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}`, data: null };
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, status: res.status, error: 'Некорректный ответ Директ API', data: null };
    }
    if (data.error || data.error_code) {
      const code = data.error?.error_code ?? data.error_code ?? '';
      return { ok: false, status: res.status, error: `Директ API ошибка ${code}`.trim(), data: null };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err.name === 'AbortError' ? 'Таймаут Директ API' : 'Ошибка запроса Директ API',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDirectReport(fetchImpl, token, login, campaignIds, period, wait = sleep) {
  const filter = campaignIds.length > 0
    ? [{ Field: 'CampaignId', Operator: 'IN', Values: campaignIds.map(String) }]
    : [];
  const reportName = `seobrat_${login}_${period}_${campaignIds.join('_') || 'all'}`.slice(0, 64);
  const body = {
    params: {
      SelectionCriteria: filter.length > 0 ? { Filter: filter } : {},
      FieldNames: ['CampaignId', 'CampaignName', 'Impressions', 'Clicks', 'Ctr', 'AvgCpc', 'Cost', 'Conversions'],
      ReportName: reportName,
      ReportType: 'CAMPAIGN_PERFORMANCE_REPORT',
      DateRangeType: periodToDirectDateRange(period),
      Format: 'TSV',
      IncludeVAT: 'NO',
      IncludeDiscount: 'NO',
    },
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetchImpl(DIRECT_REPORTS_URL, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${token}`,
          'Client-Login': login,
          'Accept-Language': 'ru',
          'Content-Type': 'application/json; charset=utf-8',
          processingMode: 'auto',
          returnMoneyInMicros: 'false',
          skipReportHeader: 'true',
          skipReportSummary: 'true',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (res.status === 200) {
        const text = await res.text();
        const rows = parseDirectReportTsv(text);
        if (!rows) return { ok: false, error: 'Некорректный TSV отчёта Директа', rows: [] };
        return { ok: true, rows };
      }
      if ((res.status === 201 || res.status === 202) && attempt < 2) {
        const retrySec = Math.min(Math.max(Number(res.headers?.get?.('retryin')) || 2, 1), 5);
        await wait(retrySec * 1000);
        continue;
      }
      return { ok: false, error: `Отчёт Директа HTTP ${res.status}`, rows: [] };
    } catch (err) {
      return {
        ok: false,
        error: err.name === 'AbortError' ? 'Таймаут отчёта Директа' : 'Ошибка отчёта Директа',
        rows: [],
      };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: 'Отчёт Директа готовится слишком долго', rows: [] };
}

export async function collectYandexDirect(
  config,
  period = '7d',
  { db = null, fetchImpl = globalThis.fetch, force = false, wait = sleep } = {}
) {
  const token = config.yandexDirectToken || config.yandexOauthToken || '';
  const login = config.yandexDirectLogin || '';
  if (!token) {
    return { status: 'not_configured', reason: 'Не задан токен Яндекс Директа' };
  }
  if (!login) {
    return { status: 'not_configured', reason: 'Не задан логин Яндекс Директа' };
  }

  const campaignIds = Array.isArray(config.yandexDirectCampaignIds)
    ? config.yandexDirectCampaignIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)
    : [];
  const cacheKey = `ydirect:${login}:${campaignIds.join(',') || 'all'}:v2:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const v5Headers = {
    Authorization: `Bearer ${token}`,
    'Client-Login': login,
    'Accept-Language': 'ru',
  };

  const [campaignsRes, accountRes, reportRes] = await Promise.all([
    fetchDirectJson(
      fetchImpl,
      DIRECT_CAMPAIGNS_URL,
      {
        method: 'get',
        params: {
          SelectionCriteria: campaignIds.length > 0 ? { Ids: campaignIds } : {},
          FieldNames: ['Id', 'Name', 'State', 'Status', 'StatusClarification', 'StatusPayment', 'DailyBudget', 'Funds', 'Statistics', 'Currency'],
        },
      },
      v5Headers
    ),
    fetchDirectJson(
      fetchImpl,
      DIRECT_LIVE4_URL,
      {
        method: 'AccountManagement',
        token,
        param: {
          Action: 'Get',
          SelectionCriteria: { Logins: [login] },
        },
      }
    ),
    fetchDirectReport(fetchImpl, token, login, campaignIds, period, wait),
  ]);

  if (!campaignsRes.ok && !accountRes.ok && !reportRes.ok) {
    return {
      status: 'error',
      reason: campaignsRes.error || accountRes.error || reportRes.error || 'Ошибка Директ API',
    };
  }

  const reportById = new Map();
  for (const row of reportRes.rows || []) {
    if (Number.isFinite(row.campaignId)) reportById.set(row.campaignId, row);
  }

  const rawCampaigns = Array.isArray(campaignsRes.data?.result?.Campaigns)
    ? campaignsRes.data.result.Campaigns
    : [];
  const campaigns = rawCampaigns.map((c) => {
    const perf = reportById.get(Number(c.Id)) || null;
    const dailyAmountMicros = c.DailyBudget?.Amount;
    const dailyBudget = Number.isFinite(Number(dailyAmountMicros))
      ? Math.round(Number(dailyAmountMicros) / 1_000_000)
      : null;
    return {
      id: Number(c.Id),
      name: String(c.Name || `#${c.Id}`),
      state: String(c.State || 'UNKNOWN'),
      status: String(c.Status || 'UNKNOWN'),
      statusClarification: String(c.StatusClarification || '').trim(),
      currency: String(c.Currency || 'RUB'),
      dailyBudget,
      impressions: perf ? perf.impressions : 0,
      clicks: perf ? perf.clicks : 0,
      ctr: perf ? perf.ctr : 0,
      avgCpc: perf ? perf.avgCpc : 0,
      cost: perf ? perf.cost : 0,
      conversions: perf ? perf.conversions : 0,
    };
  });

  const totals = (reportRes.rows || []).reduce(
    (acc, r) => {
      acc.impressions += r.impressions;
      acc.clicks += r.clicks;
      acc.cost += r.cost;
      acc.conversions += r.conversions;
      return acc;
    },
    { impressions: 0, clicks: 0, cost: 0, conversions: 0 }
  );
  const ctr = totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;
  const avgCpc = totals.clicks > 0 ? totals.cost / totals.clicks : 0;
  const cpa = totals.conversions > 0 ? totals.cost / totals.conversions : null;

  const accRow = Array.isArray(accountRes.data?.data?.Accounts)
    ? accountRes.data.data.Accounts[0]
    : null;
  const balance = accRow ? finiteNumber(accRow.Amount, null) : null;
  const availableBalance = accRow ? finiteNumber(accRow.AmountAvailableForTransfer, null) : null;
  const reservedAmount = balance !== null && availableBalance !== null && balance > availableBalance
    ? Math.round((balance - availableBalance) * 100) / 100
    : 0;
  const currency = String(accRow?.Currency || campaigns[0]?.currency || 'RUB');

  const result = {
    status: 'ok',
    period,
    login,
    fetchedAt: Date.now(),
    account: {
      available: balance !== null,
      balance,
      availableBalance,
      reservedAmount,
      currency,
      pausedByDayBudget: accRow?.EmailNotification?.PausedByDayBudget === 'Yes',
    },
    reportAvailable: reportRes.ok,
    totals: {
      impressions: totals.impressions,
      clicks: totals.clicks,
      ctr,
      avgCpc,
      cost: Math.round(totals.cost * 100) / 100,
      conversions: totals.conversions,
      cpa: cpa !== null ? Math.round(cpa * 100) / 100 : null,
    },
    campaigns,
    fromCache: false,
  };

  if (db && campaignsRes.ok && reportRes.ok) {
    db.setCache(cacheKey, result, DIRECT_CACHE_TTL_SEC);
  }
  return result;
}
