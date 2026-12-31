import { collectSeoHealth } from './collectors/seoHealth.mjs';
import { collectRadioStats } from './collectors/radio.mjs';
import {
  collectProductStats,
  collectProductUsers,
  collectProductPayments,
  collectProductSheetUnlocks,
} from './collectors/product.mjs';
import { collectYandexDirect } from './collectors/direct.mjs';
import {
  renderWatchdogAlert,
  renderWatchdogRecovery,
  renderNewUserAlert,
  renderNewUsersBatchAlert,
  renderNewPaymentAlert,
  renderNewPaymentsBatchAlert,
  renderNewSheetUnlockAlert,
  renderNewSheetUnlocksBatchAlert,
} from './reports.mjs';
import { buildWatchdogAlertKeyboard, buildNewUserAlertKeyboard } from './keyboards.mjs';
import { collectSafely } from './reliability.mjs';

const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours debounce while broken

/**
 * Returns current Moscow wall-clock components cleanly via Intl.DateTimeFormat.
 */
export function getMoscowClock(nowMs = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));

  const map = {};
  for (const p of parts) map[p.type] = p.value;

  const dateKey = `${map.year}-${map.month}-${map.day}`;
  const hour = Number(map.hour);
  const minute = Number(map.minute);
  const weekday = map.weekday; // 'Mon', 'Tue', ...

  // ISO week key based on Moscow date
  const dt = new Date(Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day)));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  const weekKey = `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return { dateKey, weekKey, weekday, hour, minute };
}

export function evaluateWatchdogTransitions(db, checks, nowMs = Date.now(), chatId) {
  const events = [];
  for (const check of checks) {
    const checkKey = chatId === undefined ? check.key : `${chatId}:${check.key}`;
    const previous = db.getWatchdogState(checkKey);
    const wasFailing = previous?.status === 'fail';
    if (check.ok && !wasFailing) continue;
    if (!check.ok && wasFailing && nowMs - previous.last_alert_at < ALERT_COOLDOWN_MS) continue;
    events.push({
      type: check.ok ? 'recovery' : 'alert',
      key: check.key,
      label: check.label,
      detail: check.detail,
      projectName: check.projectName,
      project: check.project,
      nextState: {
        checkKey,
        status: check.ok ? 'ok' : 'fail',
        detail: check.detail,
        lastAlertAt: check.ok ? 0 : nowMs,
        updatedAt: nowMs,
      },
    });
  }
  return events;
}

function projectHost(project) {
  try {
    return new URL(project.siteUrl).hostname;
  } catch {
    return project.siteUrl || project.name || 'site';
  }
}

export class BotScheduler {
  constructor({ config, db, api, sendDigestForChat, collectors = {}, logger = console }) {
    this.config = config;
    this.db = db;
    this.api = api;
    this.sendDigestForChat = sendDigestForChat;
    this.collectors = {
      collectSeoHealth: collectors.collectSeoHealth || collectSeoHealth,
      collectRadioStats: collectors.collectRadioStats || collectRadioStats,
      collectProductStats: collectors.collectProductStats || collectProductStats,
      collectProductUsers: collectors.collectProductUsers || collectProductUsers,
      collectProductPayments: collectors.collectProductPayments || collectProductPayments,
      collectProductSheetUnlocks: collectors.collectProductSheetUnlocks || collectProductSheetUnlocks,
      collectYandexDirect: collectors.collectYandexDirect || collectYandexDirect,
    };
    this.logger = logger;
    this.digestTimer = null;
    this.watchdogTimer = null;
    this.userWatchTimer = null;
    this.digestTask = null;
    this.watchdogTask = null;
    this.userWatchTask = null;
    this.stopping = false;
    this.lastPrunedDate = null;
  }

  start() {
    this.stopping = false;
    if (!this.digestTimer) {
      const digest = () => this.tickDigest().catch(() => this.logger.warn?.('[scheduler] Digest task failed'));
      this.digestTimer = setInterval(digest, 60_000);
      digest();
    }
    if (!this.watchdogTimer) {
      const watchdog = () => this.runWatchdog().catch(() => this.logger.warn?.('[scheduler] Watchdog task failed'));
      this.watchdogTimer = setInterval(watchdog, 10 * 60_000);
      watchdog();
    }
    if (!this.userWatchTimer) {
      const projects = Array.isArray(this.config.projects) ? this.config.projects : [this.config];
      if (projects.some((p) => p.hasProduct && (p.notifyNewUsers || p.notifyNewPayments))) {
        const usersTick = () => this.checkNewUsers().catch(() => this.logger.warn?.('[scheduler] Product event check failed'));
        this.userWatchTimer = setInterval(usersTick, 60_000);
        usersTick();
      }
    }
  }

  async stop() {
    this.stopping = true;
    clearInterval(this.digestTimer);
    clearInterval(this.watchdogTimer);
    clearInterval(this.userWatchTimer);
    this.digestTimer = null;
    this.watchdogTimer = null;
    this.userWatchTimer = null;
    await Promise.allSettled([this.digestTask, this.watchdogTask, this.userWatchTask]);
  }

  _targetChatIds() {
    return new Set([...this.config.ownerIds, ...this.db.listApprovedUserIds()]);
  }

  _hasAccess(chatId) {
    return this.config.ownerIds.includes(chatId) || this.db.getUser(chatId)?.role === 'approved';
  }

  tickDigest(nowMs = Date.now()) {
    if (this.stopping) return Promise.resolve();
    this.digestTask ??= this._tickDigest(nowMs).finally(() => { this.digestTask = null; });
    return this.digestTask;
  }

  async _tickDigest(nowMs) {
    const msk = getMoscowClock(nowMs);
    const minute = msk.hour * 60 + msk.minute;
    if (this.lastPrunedDate !== msk.dateKey) {
      this.db.pruneExpiredData(msk.dateKey, msk.weekKey, nowMs);
      this.lastPrunedDate = msk.dateKey;
    }
    const summaryCache = new Map();
    for (const chatId of this._targetChatIds()) {
      if (this.stopping) break;
      const settings = this.db.getSettings(chatId);
      const dailyMinute = Number(settings.digest_hour_msk) * 60 + Number(settings.digest_minute_msk);
      if (settings.digest_enabled && minute >= dailyMinute && (settings.last_digest_date || '') < msk.dateKey) {
        await this._deliverDigest(chatId, '1d', 'Утренний дайджест', 'last_digest_date', msk.dateKey, summaryCache);
      }
      if (settings.weekly_enabled && (msk.weekday !== 'Mon' || minute >= 600) &&
          (settings.last_weekly_key || '') < msk.weekKey) {
        await this._deliverDigest(chatId, '7d', 'Еженедельный разбор', 'last_weekly_key', msk.weekKey, summaryCache);
      }
    }
  }

  async _deliverDigest(chatId, period, heading, field, slot, summaryCache) {
    if (this.stopping || !this._hasAccess(chatId)) return;
    const enabled = period === '1d' ? 'digest_enabled' : 'weekly_enabled';
    if (!this.db.getSettings(chatId)[enabled]) return;
    try {
      const result = await this.sendDigestForChat(chatId, period, heading, { slot, summaryCache });
      if (result !== false) this.db.updateSettings(chatId, { [field]: slot });
    } catch {
      this.logger.warn?.('[scheduler] Digest delivery failed');
    }
  }

  runWatchdog(nowMs = Date.now()) {
    if (this.stopping) return Promise.resolve([]);
    this.watchdogTask ??= this._runWatchdog(nowMs).finally(() => { this.watchdogTask = null; });
    return this.watchdogTask;
  }

  async _runWatchdog(nowMs) {
    const recipients = this.config.ownerIds.filter((id) => this.db.getSettings(id).alerts_enabled);
    if (!recipients.length) return [];

    const projects = Array.isArray(this.config.projects) && this.config.projects.length > 0
      ? this.config.projects
      : [this.config];
    const primaryId = this.config.defaultProjectId || projects[0].id;
    const checks = [];

    for (const project of projects) {
      const prefix = project.id === primaryId ? '' : `${project.id}:`;
      const host = projectHost(project);
      const [seo, radio, product, direct] = await Promise.all([
        collectSafely(this.collectors.collectSeoHealth, project),
        project.hasRadio
          ? collectSafely(this.collectors.collectRadioStats, project)
          : Promise.resolve({ status: 'not_configured' }),
        project.hasProduct
          ? collectSafely(this.collectors.collectProductStats, project)
          : Promise.resolve({ status: 'not_configured' }),
        project.hasDirect && project.yandexDirectLowBalanceRub > 0
          ? collectSafely(this.collectors.collectYandexDirect, project, '1d', { db: this.db })
          : Promise.resolve({ status: 'not_configured' }),
      ]);

      const home = seo.checks?.find((check) => check.key === 'home_en');
      checks.push({
        key: `${prefix}site_home`,
        label: `Доступность ${host}`,
        ok: home ? home.status !== 'fail' : false,
        detail: home?.detail || 'Сайт не ответил',
        projectName: project.name,
        project,
      });

      if (project.hasRadio) {
        checks.push({
          key: `${prefix}radio_api`,
          label: 'Локальный API радио',
          ok: radio.status === 'ok' && radio.channelsAvailable !== false,
          detail: radio.status === 'ok'
            ? (radio.channelsAvailable === false ? 'Список каналов недоступен' : `HTTP 200 · ${radio.api?.ttfbMs ?? '—'} мс`)
            : radio.api?.error || 'API недоступен',
          projectName: project.name,
          project,
        });
      }

      if (project.hasProduct) {
        checks.push({
          key: `${prefix}product_api`,
          label: `Локальный API ${project.name}`,
          ok: product.status === 'ok',
          detail: product.status === 'ok'
            ? `HTTP 200 · ${product.api?.ttfbMs ?? '—'} мс`
            : product.api?.error || 'API недоступен',
          projectName: project.name,
          project,
        });
        if (product.status === 'ok') {
          checks.push({
            key: `${prefix}product_worker`,
            label: `Воркер обработки ${project.name}`,
            ok: product.workerAlive === true,
            detail: product.workerAlive
              ? `жив · очередь ${product.queuedCount ?? 0}`
              : 'worker_alive=false',
            projectName: project.name,
            project,
          });
        }
      }

      if (project.hasDirect && project.yandexDirectLowBalanceRub > 0 && direct.status === 'ok' && direct.account?.available) {
        const threshold = project.yandexDirectLowBalanceRub;
        const balance = direct.account.balance;
        checks.push({
          key: `${prefix}direct_balance`,
          label: `Баланс Яндекс Директа (${project.yandexDirectLogin})`,
          ok: balance >= threshold,
          detail: `${Math.round(balance)} ${direct.account.currency} (порог ${threshold})`,
          projectName: project.name,
          project,
        });
      }

      const trackedSeoKeys = project.hasRadio
        ? ['tls_cert', 'analytics_tags']
        : ['tls_cert', 'analytics_tags', 'api_noindex'];
      for (const key of trackedSeoKeys) {
        const check = seo.checks?.find((item) => item.key === key);
        if (check) {
          checks.push({
            ...check,
            key: `${prefix}${key}`,
            ok: check.status !== 'fail',
            projectName: project.name,
            project,
          });
        }
      }
    }

    const events = new Map();
    for (const chatId of recipients) {
      if (this.stopping || !this._hasAccess(chatId)) continue;
      for (const { key } of checks) {
        const previous = this.db.getWatchdogState(key);
        const scopedKey = String(chatId) + ':' + key;
        if (previous && !this.db.getWatchdogState(scopedKey)) {
          this.db.setWatchdogState({
            checkKey: scopedKey, status: previous.status, detail: '',
            lastAlertAt: previous.last_alert_at, updatedAt: previous.updated_at,
          });
        }
      }
      for (const ev of evaluateWatchdogTransitions(this.db, checks, nowMs, chatId)) {
        const settings = this.db.getSettings(chatId);
        if (this.stopping || !settings.alerts_enabled || !this._hasAccess(chatId)) break;
        const text = ev.type === 'alert'
          ? renderWatchdogAlert({ projectName: ev.projectName, checkLabel: ev.label, detail: ev.detail, tone: settings.tone })
          : renderWatchdogRecovery({ projectName: ev.projectName, checkLabel: ev.label, detail: ev.detail });
        try {
          await this.api.sendMessage(chatId, text, { reply_markup: buildWatchdogAlertKeyboard(ev.project) });
          this.db.setWatchdogState(ev.nextState);
          events.set(ev.key, ev);
        } catch {
          this.logger.warn?.('[watchdog] Notification delivery failed');
        }
      }
    }

    return [...events.values()];
  }

  checkNewUsers() {
    if (this.stopping) return Promise.resolve([]);
    this.userWatchTask ??= this._checkNewUsers().finally(() => { this.userWatchTask = null; });
    return this.userWatchTask;
  }

  async _deliverProductEventBatch({ project, items, stateKey, singleRenderer, batchRenderer, kindLabel }) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const maxId = Math.max(...items.map((x) => Number(x.id) || 0));
    if (maxId <= 0) return [];

    const rawCursor = this.db.getState(stateKey);
    if (rawCursor === null) {
      this.db.setState(stateKey, maxId);
      return [];
    }

    const cursor = Number(rawCursor);
    const fresh = items.filter((x) => x.id > (Number.isFinite(cursor) ? cursor : 0));
    if (fresh.length === 0) return [];

    const recipients = this.config.ownerIds.filter((id) => this.db.getSettings(id).alerts_enabled);
    if (recipients.length === 0) {
      this.db.setState(stateKey, maxId);
      return [];
    }

    const kb = buildNewUserAlertKeyboard(project);
    let deliveredAny = false;
    if (fresh.length <= 5) {
      for (const item of fresh) {
        const text = singleRenderer(project, item);
        for (const chatId of recipients) {
          if (this.stopping || !this._hasAccess(chatId)) continue;
          try {
            await this.api.sendMessage(chatId, text, { reply_markup: kb });
            deliveredAny = true;
          } catch {
            this.logger.warn?.(`[events] ${kindLabel} notification failed`);
          }
        }
      }
    } else {
      const text = batchRenderer(project, fresh);
      for (const chatId of recipients) {
        if (this.stopping || !this._hasAccess(chatId)) continue;
        try {
          await this.api.sendMessage(chatId, text, { reply_markup: kb });
          deliveredAny = true;
        } catch {
          this.logger.warn?.(`[events] ${kindLabel} batch notification failed`);
        }
      }
    }

    if (!deliveredAny) return [];
    this.db.setState(stateKey, maxId);
    return fresh;
  }

  async _checkNewUsers() {
    const projects = Array.isArray(this.config.projects) && this.config.projects.length > 0
      ? this.config.projects
      : [this.config];
    const sentEvents = [];

    for (const project of projects) {
      if (this.stopping || !project.hasProduct) continue;

      if (project.notifyNewUsers) {
        const res = await collectSafely(this.collectors.collectProductUsers, project);
        if (res.status === 'ok' && Array.isArray(res.users)) {
          const fresh = await this._deliverProductEventBatch({
            project,
            items: res.users,
            stateKey: `product_last_user_id:${project.id}`,
            singleRenderer: (p, user) => renderNewUserAlert({ project: p, user }),
            batchRenderer: (p, users) => renderNewUsersBatchAlert({ project: p, users }),
            kindLabel: 'new-user',
          });
          sentEvents.push(...fresh.map((u) => ({ projectId: project.id, userId: u.id, type: 'user' })));
        }
      }

      if (project.notifyNewPayments && !this.stopping) {
        const payRes = await collectSafely(this.collectors.collectProductPayments, project);
        if (payRes.status === 'ok' && Array.isArray(payRes.payments)) {
          const fresh = await this._deliverProductEventBatch({
            project,
            items: payRes.payments,
            stateKey: `product_last_payment_id:${project.id}`,
            singleRenderer: (p, payment) => renderNewPaymentAlert({ project: p, payment }),
            batchRenderer: (p, payments) => renderNewPaymentsBatchAlert({ project: p, payments }),
            kindLabel: 'payment',
          });
          sentEvents.push(...fresh.map((x) => ({ projectId: project.id, paymentId: x.id, type: 'payment' })));
        }

        const unlockRes = await collectSafely(this.collectors.collectProductSheetUnlocks, project);
        if (unlockRes.status === 'ok' && Array.isArray(unlockRes.unlocks)) {
          const fresh = await this._deliverProductEventBatch({
            project,
            items: unlockRes.unlocks,
            stateKey: `product_last_sheet_unlock_id:${project.id}`,
            singleRenderer: (p, unlock) => renderNewSheetUnlockAlert({ project: p, unlock }),
            batchRenderer: (p, unlocks) => renderNewSheetUnlocksBatchAlert({ project: p, unlocks }),
            kindLabel: 'sheet-unlock',
          });
          sentEvents.push(...fresh.map((x) => ({ projectId: project.id, unlockId: x.id, type: 'sheet_unlock' })));
        }
      }
    }
    return sentEvents;
  }
}
