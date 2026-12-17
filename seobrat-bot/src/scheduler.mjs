import { collectSeoHealth } from './collectors/seoHealth.mjs';
import { collectRadioStats } from './collectors/radio.mjs';
import {
  renderWatchdogAlert,
  renderWatchdogRecovery,
} from './reports.mjs';
import { buildWatchdogAlertKeyboard } from './keyboards.mjs';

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

/**
 * Pure state-machine evaluator for 24/7 Watchdog checks:
 * - ok -> fail: immediate alert
 * - fail -> fail: suppress repeats for 6 hours (ALERT_COOLDOWN_MS)
 * - fail -> ok: recovery notification
 */
export function evaluateWatchdogTransitions(db, checks, nowMs = Date.now()) {
  const events = [];

  for (const chk of checks) {
    const prev = db.getWatchdogState(chk.key);
    const prevStatus = prev?.status || 'ok';
    const nextStatus = chk.ok ? 'ok' : 'fail';

    if (nextStatus === 'fail') {
      const lastAlertAt = Number(prev?.last_alert_at || 0);
      const shouldAlert =
        prevStatus !== 'fail' || nowMs - lastAlertAt >= ALERT_COOLDOWN_MS;

      db.setWatchdogState({
        checkKey: chk.key,
        status: 'fail',
        detail: chk.detail,
        lastAlertAt: shouldAlert ? nowMs : lastAlertAt,
        updatedAt: nowMs,
      });

      if (shouldAlert) {
        events.push({
          type: 'alert',
          key: chk.key,
          label: chk.label,
          detail: chk.detail,
        });
      }
    } else {
      db.setWatchdogState({
        checkKey: chk.key,
        status: 'ok',
        detail: chk.detail,
        lastAlertAt: 0,
        updatedAt: nowMs,
      });

      if (prevStatus === 'fail') {
        events.push({
          type: 'recovery',
          key: chk.key,
          label: chk.label,
          detail: chk.detail,
        });
      }
    }
  }

  return events;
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
    };
    this.logger = logger;
    this._digestTimer = null;
    this._watchdogTimer = null;
    this._runningDigest = false;
    this._runningWatchdog = false;
  }

  start() {
    if (!this._digestTimer) {
      this._digestTimer = setInterval(() => {
        this.tickDigest().catch((err) => this.logger.error?.('[scheduler] digest error:', err.message));
      }, 60_000);
    }

    if (!this._watchdogTimer) {
      this._watchdogTimer = setInterval(() => {
        this.runWatchdog().catch((err) => this.logger.error?.('[scheduler] watchdog error:', err.message));
      }, 10 * 60_000);
    }
  }

  stop() {
    if (this._digestTimer) {
      clearInterval(this._digestTimer);
      this._digestTimer = null;
    }
    if (this._watchdogTimer) {
      clearInterval(this._watchdogTimer);
      this._watchdogTimer = null;
    }
  }

  _targetChatIds() {
    const ids = new Set(this.config.ownerIds);
    for (const user of this.db.listUsers()) {
      if (user.role === 'approved') ids.add(Number(user.user_id));
    }
    return Array.from(ids);
  }

  async tickDigest(nowMs = Date.now()) {
    if (this._runningDigest) return;
    this._runningDigest = true;
    try {
      const msk = getMoscowClock(nowMs);
      for (const chatId of this._targetChatIds()) {
        const settings = this.db.getSettings(chatId);

        // Daily digest
        if (
          settings.digest_enabled &&
          msk.hour === Number(settings.digest_hour_msk) &&
          msk.minute === Number(settings.digest_minute_msk) &&
          settings.last_digest_date !== msk.dateKey
        ) {
          this.db.updateSettings(chatId, { last_digest_date: msk.dateKey });
          try {
            await this.sendDigestForChat(chatId, '1d', 'Утренний дайджест');
          } catch (err) {
            this.logger.warn?.(`[scheduler] daily digest send failed (${chatId}):`, err.message);
          }
        }

        // Weekly deep digest: Monday 10:00 MSK
        if (
          settings.weekly_enabled &&
          msk.weekday === 'Mon' &&
          msk.hour === 10 &&
          msk.minute === 0 &&
          settings.last_weekly_key !== msk.weekKey
        ) {
          this.db.updateSettings(chatId, { last_weekly_key: msk.weekKey });
          try {
            await this.sendDigestForChat(chatId, '7d', 'Еженедельный разбор');
          } catch (err) {
            this.logger.warn?.(`[scheduler] weekly digest send failed (${chatId}):`, err.message);
          }
        }
      }
    } finally {
      this._runningDigest = false;
    }
  }

  async runWatchdog(nowMs = Date.now()) {
    if (this._runningWatchdog) return [];
    this._runningWatchdog = true;
    try {
      const [seo, radio] = await Promise.all([
        this.collectors.collectSeoHealth(this.config),
        this.collectors.collectRadioStats(this.config),
      ]);

      const findSeoCheck = (key) => (seo?.checks || []).find((c) => c.key === key);
      const homeCheck = findSeoCheck('home_en');
      const analyticsCheck = findSeoCheck('analytics_tags');
      const tlsCheck = findSeoCheck('tls_cert');

      const checks = [
        {
          key: 'site_home',
          label: 'Доступность radio.tonivecher.online',
          ok: homeCheck ? homeCheck.status !== 'fail' : false,
          detail: homeCheck?.detail || 'Сайт не ответил',
        },
        {
          key: 'radio_api',
          label: 'Локальный API радио (127.0.0.1:4321/api/health)',
          ok: radio?.status === 'ok',
          detail: radio?.status === 'ok'
            ? `HTTP 200 · ${radio.api.ttfbMs} мс`
            : radio?.api?.error || 'API недоступен',
        },
        {
          key: 'tls_cert',
          label: 'SSL / TLS сертификат',
          ok: tlsCheck ? tlsCheck.status !== 'fail' : true,
          detail: tlsCheck?.detail || 'Нет данных',
        },
        {
          key: 'analytics_tags',
          label: 'Теги аналитики (GTM / Метрика / Clarity)',
          ok: analyticsCheck ? analyticsCheck.status !== 'fail' : false,
          detail: analyticsCheck?.detail || 'Теги не найдены',
        },
      ];

      const events = evaluateWatchdogTransitions(this.db, checks, nowMs);
      if (events.length === 0) return events;

      const recipients = this.config.ownerIds.filter((ownerId) => {
        const settings = this.db.getSettings(ownerId);
        return Boolean(settings.alerts_enabled);
      });

      for (const ev of events) {
        for (const chatId of recipients) {
          const settings = this.db.getSettings(chatId);
          const text =
            ev.type === 'alert'
              ? renderWatchdogAlert({ checkLabel: ev.label, detail: ev.detail, tone: settings.tone })
              : renderWatchdogRecovery({ checkLabel: ev.label, detail: ev.detail });
          try {
            await this.api.sendMessage(chatId, text, {
              reply_markup: buildWatchdogAlertKeyboard(),
            });
          } catch (err) {
            this.logger.warn?.(`[watchdog] notify failed (${chatId}):`, err.message);
          }
        }
      }

      return events;
    } finally {
      this._runningWatchdog = false;
    }
  }
}
