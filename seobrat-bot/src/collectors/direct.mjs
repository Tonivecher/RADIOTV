import { setTimeout as sleep } from 'node:timers/promises';
import { finiteNumber } from '../reliability.mjs';

const DIRECT_CAMPAIGNS_URL = 'https://api.direct.yandex.com/json/v501/campaigns';
const DIRECT_ADS_URL = 'https://api.direct.yandex.com/json/v501/ads';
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

const DIRECT_ALLOWED_ACTIONS = new Set(['suspend', 'resume', 'moderate']);
const STRATEGY_KEY_MAP = {
  HIGHEST_POSITION: 'HighestPosition',
  WB_MAXIMUM_CLICKS: 'WbMaximumClicks',
  WB_MAXIMUM_CONVERSION_RATE: 'WbMaximumConversionRate',
  AVERAGE_CPC: 'AverageCpc',
  AVERAGE_CPA: 'AverageCpa',
  PAY_FOR_CONVERSION: 'PayForConversion',
};

function extractUnifiedBudgetInfo(campaign) {
  const strategy = campaign?.UnifiedCampaign?.BiddingStrategy;
  if (!strategy || typeof strategy !== 'object') {
    return {
      strategyType: '',
      budgetPlacement: '',
      budgetStrategyKey: '',
      weeklyBudgetRub: null,
      bidCeilingRub: null,
    };
  }
  for (const placement of ['Search', 'Network']) {
    const branch = strategy[placement];
    const type = String(branch?.BiddingStrategyType || '');
    if (!type || type === 'SERVING_OFF') continue;
    const strategyKey = STRATEGY_KEY_MAP[type] || '';
    const obj = strategyKey && branch[strategyKey] && typeof branch[strategyKey] === 'object'
      ? branch[strategyKey]
      : null;
    const weeklyMicros = obj?.WeeklySpendLimit;
    const bidMicros = obj?.BidCeiling;
    return {
      strategyType: type,
      budgetPlacement: placement,
      budgetStrategyKey: strategyKey,
      weeklyBudgetRub: Number.isFinite(Number(weeklyMicros)) ? Math.round(Number(weeklyMicros) / 1_000_000) : null,
      bidCeilingRub: Number.isFinite(Number(bidMicros)) ? Math.round(Number(bidMicros) / 1_000_000) : null,
    };
  }
  return {
    strategyType: '',
    budgetPlacement: '',
    budgetStrategyKey: '',
    weeklyBudgetRub: null,
    bidCeilingRub: null,
  };
}

function parseDirectResultItem(data, resultKey) {
  const item = Array.isArray(data?.result?.[resultKey]) ? data.result[resultKey][0] : null;
  if (!item) {
    return { ok: false, errors: ['Пустой ответ Директ API'], warnings: [] };
  }
  const errors = Array.isArray(item.Errors)
    ? item.Errors.map((e) => `${e.Code || ''}: ${e.Message || e.Details || 'Ошибка'}`.trim())
    : [];
  const warnings = Array.isArray(item.Warnings)
    ? item.Warnings.map((w) => `${w.Code || ''}: ${w.Message || w.Details || ''}`.trim())
    : [];
  return {
    ok: errors.length === 0,
    id: item.Id ? Number(item.Id) : null,
    errors,
    warnings,
  };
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
  const cacheKey = `ydirect:${login}:${campaignIds.join(',') || 'all'}:v3:${period}`;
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
          FieldNames: ['Id', 'Name', 'Type', 'State', 'Status', 'StatusClarification', 'StatusPayment', 'DailyBudget', 'Funds', 'Statistics', 'Currency'],
          UnifiedCampaignFieldNames: ['BiddingStrategy'],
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
    const budgetInfo = extractUnifiedBudgetInfo(c);
    return {
      id: Number(c.Id),
      name: String(c.Name || `#${c.Id}`),
      type: String(c.Type || ''),
      state: String(c.State || 'UNKNOWN'),
      status: String(c.Status || 'UNKNOWN'),
      statusClarification: String(c.StatusClarification || '').trim(),
      currency: String(c.Currency || 'RUB'),
      dailyBudget,
      ...budgetInfo,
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

export async function setDirectCampaignAction(
  config,
  campaignId,
  action,
  { fetchImpl = globalThis.fetch } = {}
) {
  const token = config.yandexDirectToken || config.yandexOauthToken || '';
  const login = config.yandexDirectLogin || '';
  const id = Number(campaignId);
  if (!token || !login) return { ok: false, errors: ['Директ не настроен'], warnings: [] };
  if (!DIRECT_ALLOWED_ACTIONS.has(action)) return { ok: false, errors: ['Недопустимое действие'], warnings: [] };
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, errors: ['Некорректный ID кампании'], warnings: [] };

  const headers = {
    Authorization: `Bearer ${token}`,
    'Client-Login': login,
    'Accept-Language': 'ru',
  };

  if (action === 'moderate') {
    const adsRes = await fetchDirectJson(
      fetchImpl,
      DIRECT_ADS_URL,
      {
        method: 'get',
        params: {
          SelectionCriteria: { CampaignIds: [id] },
          FieldNames: ['Id', 'Status', 'State'],
        },
      },
      headers
    );
    const ads = Array.isArray(adsRes.data?.result?.Ads) ? adsRes.data.result.Ads : [];
    const draftIds = ads
      .filter((a) => a.Status === 'DRAFT' || a.Status === 'REJECTED')
      .map((a) => Number(a.Id))
      .filter((n) => Number.isSafeInteger(n) && n > 0);

    if (adsRes.ok && draftIds.length > 0) {
      const modAdsRes = await fetchDirectJson(
        fetchImpl,
        DIRECT_ADS_URL,
        {
          method: 'moderate',
          params: { SelectionCriteria: { Ids: draftIds } },
        },
        headers
      );
      if (!modAdsRes.ok) {
        return { ok: false, errors: [modAdsRes.error || 'Ошибка модерации объявлений'], warnings: [] };
      }
      const modResults = Array.isArray(modAdsRes.data?.result?.ModerateResults)
        ? modAdsRes.data.result.ModerateResults
        : [];
      const adErrors = [];
      const adWarnings = [];
      let sentOk = 0;
      for (const item of modResults) {
        const errs = Array.isArray(item.Errors) ? item.Errors : [];
        if (errs.length === 0) sentOk += 1;
        for (const e of errs) adErrors.push(`${e.Code || ''}: ${e.Message || e.Details || 'Ошибка'}`.trim());
        for (const w of Array.isArray(item.Warnings) ? item.Warnings : []) {
          adWarnings.push(`${w.Code || ''}: ${w.Message || w.Details || ''}`.trim());
        }
      }
      // Best-effort campaign moderate call in case the campaign itself still requires transition.
      if (sentOk > 0) {
        await fetchDirectJson(
          fetchImpl,
          DIRECT_CAMPAIGNS_URL,
          { method: 'moderate', params: { SelectionCriteria: { Ids: [id] } } },
          headers
        );
      }
      if (adErrors.length > 0 && sentOk === 0) {
        return { ok: false, id, errors: [...new Set(adErrors)].slice(0, 4), warnings: [...new Set(adWarnings)].slice(0, 3) };
      }
      const partialNote = adErrors.length > 0
        ? [`Ошибки по ${modResults.length - sentOk} объявлениям: ${[...new Set(adErrors)].slice(0, 2).join('; ')}`]
        : [];
      return {
        ok: true,
        id,
        moderatedAds: sentOk,
        errors: [],
        warnings: [...partialNote, ...new Set(adWarnings)].slice(0, 4),
      };
    }
  }

  const res = await fetchDirectJson(
    fetchImpl,
    DIRECT_CAMPAIGNS_URL,
    {
      method: action,
      params: { SelectionCriteria: { Ids: [id] } },
    },
    headers
  );
  if (!res.ok) return { ok: false, errors: [res.error || 'Ошибка Директ API'], warnings: [] };
  const resultKey = action === 'suspend' ? 'SuspendResults' : action === 'resume' ? 'ResumeResults' : 'ModerateResults';
  return parseDirectResultItem(res.data, resultKey);
}

export function parseDirectSearchQueryTsv(tsv) {
  if (typeof tsv !== 'string') return null;
  const lines = tsv
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;
  const headers = lines[0].split('\t').map((h) => h.trim());
  if (!headers.includes('Query')) return null;

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t');
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = cols[j] ?? '';
    }
    const query = String(row.Query || '').trim();
    if (!query) continue;
    rows.push({
      query,
      impressions: parseDirectNumber(row.Impressions),
      clicks: parseDirectNumber(row.Clicks),
      ctr: parseDirectNumber(row.Ctr),
      avgCpc: parseDirectNumber(row.AvgCpc),
      cost: Math.round(parseDirectNumber(row.Cost) * 100) / 100,
      conversions: parseDirectNumber(row.Conversions),
      bounceRate: row.BounceRate === '--' || row.BounceRate === '' ? null : parseDirectNumber(row.BounceRate),
    });
  }
  return rows;
}

export async function collectDirectSearchQueries(
  config,
  campaignId,
  period = '7d',
  { db = null, fetchImpl = globalThis.fetch, force = false, wait = sleep } = {}
) {
  const token = config.yandexDirectToken || config.yandexOauthToken || '';
  const login = config.yandexDirectLogin || '';
  const id = Number(campaignId);
  if (!token || !login) return { status: 'not_configured', reason: 'Не настроен Яндекс Директ' };
  if (!Number.isSafeInteger(id) || id <= 0) return { status: 'error', reason: 'Некорректный ID кампании' };

  const cacheKey = `ydirect_sq:${login}:${id}:${period}`;
  if (!force && db) {
    const cached = db.getCache(cacheKey);
    if (cached) return { ...cached.data, fromCache: true };
  }

  const body = {
    params: {
      SelectionCriteria: {
        Filter: [{ Field: 'CampaignId', Operator: 'IN', Values: [String(id)] }],
      },
      FieldNames: ['Query', 'Impressions', 'Clicks', 'Ctr', 'AvgCpc', 'Cost', 'Conversions', 'BounceRate'],
      ReportName: `seobrat_sq_${id}_${period}_v1`.slice(0, 64),
      ReportType: 'SEARCH_QUERY_PERFORMANCE_REPORT',
      DateRangeType: periodToDirectDateRange(period),
      Format: 'TSV',
      IncludeVAT: 'NO',
      IncludeDiscount: 'NO',
    },
  };

  for (let attempt = 0; attempt < 4; attempt++) {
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
        const rows = parseDirectSearchQueryTsv(text);
        if (!rows) return { status: 'error', reason: 'Некорректный TSV поисковых запросов' };
        rows.sort((a, b) => (b.cost - a.cost) || (b.clicks - a.clicks) || (b.impressions - a.impressions));
        const totals = rows.reduce(
          (acc, r) => {
            acc.impressions += r.impressions;
            acc.clicks += r.clicks;
            acc.cost += r.cost;
            acc.conversions += r.conversions;
            return acc;
          },
          { impressions: 0, clicks: 0, cost: 0, conversions: 0 }
        );
        totals.cost = Math.round(totals.cost * 100) / 100;
        const result = {
          status: 'ok',
          campaignId: id,
          period,
          fetchedAt: Date.now(),
          totalQueries: rows.length,
          totals,
          queries: rows.slice(0, 20),
          fromCache: false,
        };
        if (db) db.setCache(cacheKey, result, DIRECT_CACHE_TTL_SEC);
        return result;
      }
      if ((res.status === 201 || res.status === 202) && attempt < 3) {
        const retrySec = Math.min(Math.max(Number(res.headers?.get?.('retryin')) || 2, 1), 5);
        await wait(retrySec * 1000);
        continue;
      }
      if (res.status === 201 || res.status === 202) {
        return { status: 'pending', reason: 'Отчёт ещё формируется в Яндексе — нажми «Обновить» через 10–15 секунд.' };
      }
      return { status: 'error', reason: `Отчёт запросов HTTP ${res.status}` };
    } catch (err) {
      return {
        status: 'error',
        reason: err.name === 'AbortError' ? 'Таймаут отчёта запросов' : 'Ошибка отчёта запросов',
      };
    } finally {
      clearTimeout(timer);
    }
  }
  return { status: 'pending', reason: 'Отчёт ещё формируется в Яндексе.' };
}

export async function updateDirectCampaignWeeklyBudget(
  config,
  campaignId,
  weeklyBudgetRub,
  { fetchImpl = globalThis.fetch } = {}
) {
  const token = config.yandexDirectToken || config.yandexOauthToken || '';
  const login = config.yandexDirectLogin || '';
  const id = Number(campaignId);
  const amount = Math.round(Number(weeklyBudgetRub));
  if (!token || !login) return { ok: false, errors: ['Директ не настроен'], warnings: [] };
  if (!Number.isSafeInteger(id) || id <= 0) return { ok: false, errors: ['Некорректный ID кампании'], warnings: [] };
  if (!Number.isSafeInteger(amount) || amount < 300 || amount > 100_000) {
    return { ok: false, errors: ['Бюджет должен быть от 300 до 100 000 ₽/нед'], warnings: [] };
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    'Client-Login': login,
    'Accept-Language': 'ru',
  };
  const currentRes = await fetchDirectJson(
    fetchImpl,
    DIRECT_CAMPAIGNS_URL,
    {
      method: 'get',
      params: {
        SelectionCriteria: { Ids: [id] },
        FieldNames: ['Id', 'Type'],
        UnifiedCampaignFieldNames: ['BiddingStrategy'],
      },
    },
    headers
  );
  if (!currentRes.ok) return { ok: false, errors: [currentRes.error || 'Не удалось прочитать кампанию'], warnings: [] };
  const raw = currentRes.data?.result?.Campaigns?.[0];
  const info = extractUnifiedBudgetInfo(raw);
  if (!info.budgetPlacement || !info.budgetStrategyKey) {
    return { ok: false, errors: ['Не удалось определить структуру стратегии кампании'], warnings: [] };
  }

  const existingStrategy = raw.UnifiedCampaign.BiddingStrategy;
  const existingBranch = existingStrategy[info.budgetPlacement];
  const existingStrategyObj = existingBranch[info.budgetStrategyKey] || {};
  const nextBiddingStrategy = {
    ...existingStrategy,
    [info.budgetPlacement]: {
      ...existingBranch,
      [info.budgetStrategyKey]: {
        ...existingStrategyObj,
        WeeklySpendLimit: amount * 1_000_000,
      },
    },
  };

  const updateRes = await fetchDirectJson(
    fetchImpl,
    DIRECT_CAMPAIGNS_URL,
    {
      method: 'update',
      params: {
        Campaigns: [{
          Id: id,
          UnifiedCampaign: { BiddingStrategy: nextBiddingStrategy },
        }],
      },
    },
    headers
  );
  if (!updateRes.ok) return { ok: false, errors: [updateRes.error || 'Ошибка обновления бюджета'], warnings: [] };
  return parseDirectResultItem(updateRes.data, 'UpdateResults');
}
