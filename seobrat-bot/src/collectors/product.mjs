import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { finiteNumber } from '../reliability.mjs';

async function fetchJsonWithTimeout(fetchImpl, url, { headers = {}, timeoutMs = 6000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetchImpl(url, {
      redirect: 'error',
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    const ttfbMs = Date.now() - started;
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || typeof data !== 'object' || Array.isArray(data)) {
      return {
        ok: false,
        status: res.status,
        ttfbMs,
        error: res.ok ? 'Некорректный JSON от API продукта' : `HTTP ${res.status}`,
        data: null,
      };
    }
    return { ok: true, status: res.status, ttfbMs, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ttfbMs: Date.now() - started,
      error: err.name === 'AbortError' ? 'Таймаут API продукта' : 'Ошибка запроса API продукта',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function computeSrmCheck(usersA, usersB) {
  const a = Math.max(0, finiteNumber(usersA));
  const b = Math.max(0, finiteNumber(usersB));
  const total = a + b;
  if (total < 20) {
    return { ready: false, total, ratioA: total > 0 ? a / total : 0.5, chiSquare: 0, warning: false };
  }
  const expected = total / 2;
  const chiSquare = ((a - expected) ** 2) / expected + ((b - expected) ** 2) / expected;
  return {
    ready: true,
    total,
    ratioA: a / total,
    chiSquare: Math.round(chiSquare * 100) / 100,
    warning: chiSquare > 6.635, // p < 0.01 for df=1
  };
}

function enrichVariant(raw) {
  const users = finiteNumber(raw?.users);
  const invoicesTotal = finiteNumber(raw?.invoices_total);
  const paidCount = finiteNumber(raw?.paid_count);
  const paidUsers = finiteNumber(raw?.paid_users);
  const revenueKopeks = finiteNumber(raw?.revenue_kopeks);
  const avgDepositKopeks = finiteNumber(raw?.avg_deposit_kopeks, paidCount > 0 ? Math.round(revenueKopeks / paidCount) : 0);
  return {
    users,
    invoicesTotal,
    paidCount,
    paidUsers,
    revenueRub: Math.round(revenueKopeks / 100),
    avgDepositRub: Math.round(avgDepositKopeks / 100),
    arpuRub: users > 0 ? Math.round((revenueKopeks / 100) / users) : 0,
    arppuRub: paidUsers > 0 ? Math.round((revenueKopeks / 100) / paidUsers) : 0,
    userConversionRate: users > 0 ? paidUsers / users : 0,
    invoiceConversionRate: invoicesTotal > 0 ? paidCount / invoicesTotal : 0,
  };
}

function openReadOnlySqlite(dbPath) {
  let plain;
  try {
    plain = new DatabaseSync(dbPath, { readOnly: true });
    plain.exec('PRAGMA busy_timeout = 1500');
    // Touch sqlite_master so WAL/SHM readonly errors fail here instead of on the first real query.
    plain.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
    return plain;
  } catch {
    try {
      plain?.close();
    } catch {
      // ignore close errors
    }
    const uri = `file:${encodeURI(dbPath)}?mode=ro&immutable=1`;
    return new DatabaseSync(uri, { readOnly: true });
  }
}

function tableExists(db, name) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1").get(name)
  );
}

export function readProductDbStats(dbPath, nowMs = Date.now()) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { status: 'not_configured', reason: 'SQLite продукта не настроена или недоступна' };
  }

  let db;
  try {
    db = openReadOnlySqlite(dbPath);
    const nowSec = nowMs / 1000;
    const since24h = nowSec - 86400;
    const since7d = nowSec - 7 * 86400;

    const usersRow = db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN access_status = 'approved' THEN 1 ELSE 0 END) AS approved,
          SUM(CASE WHEN access_status = 'pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new24h,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new7d,
          SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS active24h,
          SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END) AS active7d
         FROM users`
      )
      .get(since24h, since7d, since24h, since7d);

    const jobsRow = db
      .prepare(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last24h,
          SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last7d,
          SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS queued,
          SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running,
          SUM(CASE WHEN status = 'failed' AND created_at >= ? THEN 1 ELSE 0 END) AS failed24h
         FROM jobs`
      )
      .get(since24h, since7d, since24h);

    const topTools = db
      .prepare(
        `SELECT tool_id, COUNT(*) AS cnt
         FROM jobs
         WHERE created_at >= ?
         GROUP BY tool_id
         ORDER BY cnt DESC
         LIMIT 5`
      )
      .all(since7d)
      .map((r) => ({ toolId: String(r.tool_id || ''), count: Number(r.cnt || 0) }));

    const payRow = db
      .prepare(
        `SELECT
          COUNT(*) AS invoices_total,
          SUM(CASE WHEN is_paid = 1 THEN 1 ELSE 0 END) AS paid_total,
          SUM(CASE WHEN is_paid = 1 AND COALESCE(paid_at, created_at) >= ? THEN 1 ELSE 0 END) AS paid24h,
          SUM(CASE WHEN is_paid = 1 AND COALESCE(paid_at, created_at) >= ? THEN 1 ELSE 0 END) AS paid7d,
          COALESCE(SUM(CASE WHEN is_paid = 1 THEN amount_kopeks ELSE 0 END), 0) AS rev_total,
          COALESCE(SUM(CASE WHEN is_paid = 1 AND COALESCE(paid_at, created_at) >= ? THEN amount_kopeks ELSE 0 END), 0) AS rev24h,
          COALESCE(SUM(CASE WHEN is_paid = 1 AND COALESCE(paid_at, created_at) >= ? THEN amount_kopeks ELSE 0 END), 0) AS rev7d,
          SUM(CASE WHEN is_paid = 0 AND status = 'PENDING' THEN 1 ELSE 0 END) AS pending_count
         FROM platega_payments
         WHERE provider_mode != 'mock'`
      )
      .get(since24h, since7d, since24h, since7d);

    const byProvider = db
      .prepare(
        `SELECT
          provider_mode,
          COUNT(*) AS invoices,
          SUM(CASE WHEN is_paid = 1 THEN 1 ELSE 0 END) AS paid,
          COALESCE(SUM(CASE WHEN is_paid = 1 THEN amount_kopeks ELSE 0 END), 0) AS rev
         FROM platega_payments
         WHERE provider_mode != 'mock'
         GROUP BY provider_mode
         ORDER BY paid DESC, invoices DESC`
      )
      .all()
      .map((r) => ({
        provider: String(r.provider_mode || 'unknown'),
        invoices: Number(r.invoices || 0),
        paid: Number(r.paid || 0),
        revenueRub: Math.round(Number(r.rev || 0) / 100),
      }));

    let sheetUnlocks = null;
    if (tableExists(db, 'sheet_unlocks')) {
      const sheetRow = db
        .prepare(
          `SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last24h,
            SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last7d,
            COALESCE(SUM(price_kopeks), 0) AS rev_total,
            COALESCE(SUM(CASE WHEN created_at >= ? THEN price_kopeks ELSE 0 END), 0) AS rev7d
           FROM sheet_unlocks`
        )
        .get(since24h, since7d, since7d);
      sheetUnlocks = {
        total: Number(sheetRow?.total || 0),
        last24h: Number(sheetRow?.last24h || 0),
        last7d: Number(sheetRow?.last7d || 0),
        revenueTotalRub: Math.round(Number(sheetRow?.rev_total || 0) / 100),
        revenue7dRub: Math.round(Number(sheetRow?.rev7d || 0) / 100),
      };
    }

    return {
      status: 'ok',
      users: {
        total: Number(usersRow?.total || 0),
        approved: Number(usersRow?.approved || 0),
        pending: Number(usersRow?.pending || 0),
        new24h: Number(usersRow?.new24h || 0),
        new7d: Number(usersRow?.new7d || 0),
        active24h: Number(usersRow?.active24h || 0),
        active7d: Number(usersRow?.active7d || 0),
      },
      jobs: {
        total: Number(jobsRow?.total || 0),
        last24h: Number(jobsRow?.last24h || 0),
        last7d: Number(jobsRow?.last7d || 0),
        queued: Number(jobsRow?.queued || 0),
        running: Number(jobsRow?.running || 0),
        failed24h: Number(jobsRow?.failed24h || 0),
        topTools7d: topTools,
      },
      payments: {
        invoicesTotal: Number(payRow?.invoices_total || 0),
        paidTotal: Number(payRow?.paid_total || 0),
        paid24h: Number(payRow?.paid24h || 0),
        paid7d: Number(payRow?.paid7d || 0),
        revenueTotalRub: Math.round(Number(payRow?.rev_total || 0) / 100),
        revenue24hRub: Math.round(Number(payRow?.rev24h || 0) / 100),
        revenue7dRub: Math.round(Number(payRow?.rev7d || 0) / 100),
        pendingCount: Number(payRow?.pending_count || 0),
        byProvider,
      },
      sheetUnlocks,
    };
  } catch {
    return { status: 'error', reason: 'Ошибка чтения SQLite продукта' };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function collectProductStats(config, { fetchImpl = globalThis.fetch } = {}) {
  const base = config.productApiBase;
  if (!base) {
    return { status: 'not_configured', reason: 'Локальный API продукта не подключён' };
  }

  const healthPath = config.productHealthPath || '/api/health';
  const abPath = config.productAbStatsPath || '/api/internal/admin/ab-stats';
  const canQueryAb = Boolean(config.productInternalSecret && abPath);

  const [healthRes, abRes] = await Promise.all([
    fetchJsonWithTimeout(fetchImpl, `${base}${healthPath}`),
    canQueryAb
      ? fetchJsonWithTimeout(fetchImpl, `${base}${abPath}`, {
          headers: { 'X-Internal-Secret': config.productInternalSecret },
        })
      : Promise.resolve(null),
  ]);

  const dbStats = readProductDbStats(config.productDbPath);
  const h = healthRes.data || {};
  const apiOk = healthRes.ok && Boolean(h.ok);

  let abTest = { status: 'not_configured', reason: 'Секрет внутреннего API не задан' };
  if (canQueryAb) {
    if (abRes?.ok && abRes.data?.variants && typeof abRes.data.variants === 'object') {
      const varA = enrichVariant(abRes.data.variants.A);
      const varB = enrichVariant(abRes.data.variants.B);
      abTest = {
        status: 'ok',
        enabled: Boolean(abRes.data.enabled),
        experimentId: String(abRes.data.experiment_id || 'ab_test'),
        variants: { A: varA, B: varB },
        srm: computeSrmCheck(varA.users, varB.users),
      };
    } else {
      abTest = { status: 'error', reason: abRes?.error || 'Не удалось получить статистику A/B' };
    }
  }

  return {
    status: apiOk ? 'ok' : 'error',
    fetchedAt: Date.now(),
    api: {
      ok: apiOk,
      status: healthRes.status,
      ttfbMs: healthRes.ttfbMs,
      error: healthRes.error || (!apiOk ? `HTTP ${healthRes.status}` : null),
      service: String(h.service || config.name || 'Product'),
    },
    workerAlive: apiOk ? Boolean(h.worker_alive) : null,
    queuePaused: apiOk ? Boolean(h.queue_paused) : null,
    queuedCount: apiOk ? finiteNumber(h.queued_count) : null,
    runningCount: apiOk ? finiteNumber(h.running_count) : null,
    toolsCount: apiOk ? finiteNumber(h.tools_count, null) : null,
    midiEngine: apiOk ? String(h.midi_engine || '') : '',
    paymentProviderMode: apiOk ? String(h.payment_provider_mode || '') : '',
    activeProviders: apiOk && Array.isArray(h.active_providers)
      ? h.active_providers.map((p) => String(p || '').trim()).filter(Boolean)
      : [],
    accessControlMode: apiOk ? String(h.access_control_mode || '') : '',
    abTest,
    db: dbStats,
  };
}

function normalizeProductUserRow(r) {
  const id = Number(r?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const createdRaw = Number(r?.created_at);
  return {
    id,
    externalId: r?.telegram_id !== undefined && r?.telegram_id !== null ? String(r.telegram_id) : '',
    username: String(r?.username || '').trim().replace(/^@+/, ''),
    firstName: String(r?.first_name || '').trim(),
    lastName: String(r?.last_name || '').trim(),
    accessStatus: String(r?.access_status || '').trim(),
    referredBy: r?.referred_by_user_id ?? r?.referrer_user_id ?? null,
    createdAtMs: Number.isFinite(createdRaw) && createdRaw > 0
      ? (createdRaw > 1e12 ? createdRaw : createdRaw * 1000)
      : Date.now(),
  };
}

export function readProductUsersFromDb(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { status: 'not_configured', users: [] };
  }
  let db;
  try {
    db = openReadOnlySqlite(dbPath);
    const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
    if (!cols.has('id')) return { status: 'error', reason: 'В таблице users нет колонки id', users: [] };
    const selectCols = [
      'id',
      cols.has('telegram_id') ? 'telegram_id' : 'NULL AS telegram_id',
      cols.has('username') ? 'username' : "'' AS username",
      cols.has('first_name') ? 'first_name' : "'' AS first_name",
      cols.has('last_name') ? 'last_name' : "'' AS last_name",
      cols.has('access_status') ? 'access_status' : "'' AS access_status",
      cols.has('referrer_user_id') ? 'referrer_user_id' : 'NULL AS referrer_user_id',
      cols.has('created_at') ? 'created_at' : '0 AS created_at',
    ];
    const rows = db
      .prepare(`SELECT ${selectCols.join(', ')} FROM users ORDER BY id DESC LIMIT 50`)
      .all();
    const users = rows.map(normalizeProductUserRow).filter(Boolean).sort((a, b) => a.id - b.id);
    return { status: 'ok', source: 'sqlite', users };
  } catch {
    return { status: 'error', reason: 'Ошибка чтения пользователей из SQLite', users: [] };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function collectProductUsers(config, { fetchImpl = globalThis.fetch } = {}) {
  const base = config.productApiBase;
  const usersPath = config.productUsersPath || '/api/internal/admin/users';
  if (base && config.productInternalSecret && usersPath) {
    const res = await fetchJsonWithTimeout(
      fetchImpl,
      `${base}${usersPath}?page=0&per_page=50`,
      { headers: { 'X-Internal-Secret': config.productInternalSecret } }
    );
    if (res.ok && Array.isArray(res.data?.items)) {
      const users = res.data.items.map(normalizeProductUserRow).filter(Boolean).sort((a, b) => a.id - b.id);
      return { status: 'ok', source: 'api', users };
    }
  }
  return readProductUsersFromDb(config.productDbPath);
}

function maskEmail(raw) {
  const val = String(raw || '').trim();
  const at = val.indexOf('@');
  if (at <= 0 || at === val.length - 1) return '';
  const local = val.slice(0, at);
  const domain = val.slice(at + 1);
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

function normalizeProductPaymentRow(r) {
  const id = Number(r?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const provider = String(r?.provider_mode || '').trim();
  if (provider === 'mock' || !r?.is_paid) return null;
  const paidRaw = Number(r?.paid_at || r?.updated_at || r?.created_at);
  return {
    id,
    userId: Number(r?.user_id || 0),
    externalId: r?.user_telegram_id !== undefined && r?.user_telegram_id !== null ? String(r.user_telegram_id) : '',
    username: String(r?.user_username || r?.username || '').trim().replace(/^@+/, ''),
    firstName: String(r?.user_first_name || r?.first_name || '').trim(),
    emailMasked: maskEmail(r?.user_email || r?.email),
    provider: provider || 'unknown',
    methodName: String(r?.payment_method_name_ru || '').trim(),
    amountRub: Math.round(finiteNumber(r?.amount_kopeks) / 100),
    bonusRub: Math.round(finiteNumber(r?.bonus_kopeks) / 100),
    abVariant: String(r?.ab_variant || '').trim(),
    paidAtMs: Number.isFinite(paidRaw) && paidRaw > 0
      ? (paidRaw > 1e12 ? paidRaw : paidRaw * 1000)
      : Date.now(),
  };
}

export function readProductPaymentsFromDb(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { status: 'not_configured', payments: [] };
  }
  let db;
  try {
    db = openReadOnlySqlite(dbPath);
    if (!tableExists(db, 'platega_payments')) return { status: 'ok', source: 'sqlite', payments: [] };
    const hasUsers = tableExists(db, 'users');
    const userCols = hasUsers ? new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)) : new Set();
    const sql = hasUsers
      ? `SELECT p.id, p.user_id, p.provider_mode, p.amount_kopeks, p.is_paid, p.paid_at, p.created_at,
                ${userCols.has('telegram_id') ? 'u.telegram_id' : 'NULL'} AS user_telegram_id,
                ${userCols.has('username') ? 'u.username' : "''"} AS user_username,
                ${userCols.has('first_name') ? 'u.first_name' : "''"} AS user_first_name,
                ${userCols.has('email') ? 'u.email' : "''"} AS user_email
         FROM platega_payments p
         LEFT JOIN users u ON u.id = p.user_id
         WHERE p.is_paid = 1 AND p.provider_mode != 'mock'
         ORDER BY p.id DESC LIMIT 50`
      : `SELECT id, user_id, provider_mode, amount_kopeks, is_paid, paid_at, created_at
         FROM platega_payments
         WHERE is_paid = 1 AND provider_mode != 'mock'
         ORDER BY id DESC LIMIT 50`;
    const payments = db.prepare(sql).all().map(normalizeProductPaymentRow).filter(Boolean).sort((a, b) => a.id - b.id);
    return { status: 'ok', source: 'sqlite', payments };
  } catch {
    return { status: 'error', reason: 'Ошибка чтения оплат из SQLite', payments: [] };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function collectProductPayments(config, { fetchImpl = globalThis.fetch } = {}) {
  const base = config.productApiBase;
  const payPath = config.productPaymentsPath || '/api/internal/admin/payments';
  if (base && config.productInternalSecret && payPath) {
    const res = await fetchJsonWithTimeout(
      fetchImpl,
      `${base}${payPath}?limit=50`,
      { headers: { 'X-Internal-Secret': config.productInternalSecret } }
    );
    if (res.ok && Array.isArray(res.data?.items)) {
      const payments = res.data.items.map(normalizeProductPaymentRow).filter(Boolean).sort((a, b) => a.id - b.id);
      return { status: 'ok', source: 'api', payments };
    }
  }
  return readProductPaymentsFromDb(config.productDbPath);
}

export function collectProductSheetUnlocks(config) {
  const dbPath = config.productDbPath;
  if (!dbPath || !fs.existsSync(dbPath)) {
    return { status: 'not_configured', unlocks: [] };
  }
  let db;
  try {
    db = openReadOnlySqlite(dbPath);
    if (!tableExists(db, 'sheet_unlocks')) return { status: 'ok', source: 'sqlite', unlocks: [] };
    const hasUsers = tableExists(db, 'users');
    const userCols = hasUsers ? new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)) : new Set();
    const sql = hasUsers
      ? `SELECT s.id, s.user_id, s.feature, s.instrument, s.price_kopeks, s.created_at,
                ${userCols.has('username') ? 'u.username' : "''"} AS user_username,
                ${userCols.has('first_name') ? 'u.first_name' : "''"} AS user_first_name
         FROM sheet_unlocks s
         LEFT JOIN users u ON u.id = s.user_id
         ORDER BY s.id DESC LIMIT 50`
      : `SELECT id, user_id, feature, instrument, price_kopeks, created_at
         FROM sheet_unlocks
         ORDER BY id DESC LIMIT 50`;
    const unlocks = db.prepare(sql).all().map((r) => {
      const id = Number(r?.id);
      if (!Number.isSafeInteger(id) || id <= 0) return null;
      const createdRaw = Number(r?.created_at);
      return {
        id,
        userId: Number(r?.user_id || 0),
        username: String(r?.user_username || '').trim().replace(/^@+/, ''),
        firstName: String(r?.user_first_name || '').trim(),
        feature: String(r?.feature || 'sheet_unlock').trim(),
        instrument: String(r?.instrument || '').trim(),
        priceRub: Math.round(finiteNumber(r?.price_kopeks) / 100),
        createdAtMs: Number.isFinite(createdRaw) && createdRaw > 0
          ? (createdRaw > 1e12 ? createdRaw : createdRaw * 1000)
          : Date.now(),
      };
    }).filter(Boolean).sort((a, b) => a.id - b.id);
    return { status: 'ok', source: 'sqlite', unlocks };
  } catch {
    return { status: 'error', reason: 'Ошибка чтения разблокировок нот из SQLite', unlocks: [] };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}
