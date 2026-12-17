import { escapeHtml } from './telegram.mjs';
import {
  MENU_LABELS,
  buildMainReplyKeyboard,
  buildSummaryKeyboard,
  buildRadioKeyboard,
  buildTrafficKeyboard,
  buildSeoKeyboard,
  buildUxKeyboard,
  buildSettingsKeyboard,
  buildSourcesKeyboard,
  buildApprovalKeyboard,
} from './keyboards.mjs';
import {
  renderWelcome,
  renderSummaryReport,
  renderRadioLiveReport,
  renderRadioChatReport,
  renderRadioMomentsReport,
  renderTrafficOverview,
  renderGa4FunnelReport,
  renderGa4ChannelsReport,
  renderMetrikaReport,
  renderSeoOverviewReport,
  renderSeoAuditReport,
  renderGscReport,
  renderSearchEnginesReport,
  renderIndexNowReport,
  renderClarityReport,
  renderPageSpeedReport,
  renderSettingsReport,
  renderSourcesReport,
} from './reports.mjs';
import { collectRadioStats } from './collectors/radio.mjs';
import { collectSeoHealth } from './collectors/seoHealth.mjs';
import { pingIndexNow } from './collectors/indexnow.mjs';
import {
  collectGa4Realtime,
  collectGa4Report,
  collectGscReport,
} from './collectors/google.mjs';
import {
  collectYandexMetrika,
  collectYandexWebmaster,
} from './collectors/yandex.mjs';
import { collectClarity } from './collectors/clarity.mjs';
import { collectBingWebmaster } from './collectors/bing.mjs';
import { collectPageSpeed } from './collectors/pagespeed.mjs';

const VALID_PERIODS = new Set(['1d', '7d', '30d']);
const ALLOWED_DIGEST_HOURS = new Set([8, 9, 11, 20]);

export class SeoBratBot {
  constructor({ config, db, api, collectors = {}, logger = console }) {
    this.config = config;
    this.db = db;
    this.api = api;
    this.logger = logger;
    this.collectors = {
      collectRadioStats: collectors.collectRadioStats || collectRadioStats,
      collectSeoHealth: collectors.collectSeoHealth || collectSeoHealth,
      pingIndexNow: collectors.pingIndexNow || pingIndexNow,
      collectGa4Realtime: collectors.collectGa4Realtime || collectGa4Realtime,
      collectGa4Report: collectors.collectGa4Report || collectGa4Report,
      collectGscReport: collectors.collectGscReport || collectGscReport,
      collectYandexMetrika: collectors.collectYandexMetrika || collectYandexMetrika,
      collectYandexWebmaster: collectors.collectYandexWebmaster || collectYandexWebmaster,
      collectClarity: collectors.collectClarity || collectClarity,
      collectBingWebmaster: collectors.collectBingWebmaster || collectBingWebmaster,
      collectPageSpeed: collectors.collectPageSpeed || collectPageSpeed,
    };
  }

  isOwner(userId) {
    return this.config.ownerIds.includes(Number(userId));
  }

  /**
   * Owner-only allowlist & pending/approve/block workflow.
   * Returns true if user is allowed to proceed, false if blocked/pending.
   */
  async checkAccess(fromUser, chatId) {
    if (!fromUser?.id) return false;
    const uid = Number(fromUser.id);

    // Owners always have full access and cannot lock themselves out.
    if (this.isOwner(uid)) {
      this.db.upsertUser({
        userId: uid,
        username: fromUser.username || '',
        firstName: fromUser.first_name || '',
        role: 'owner',
        notified: 1,
      });
      return true;
    }

    const existing = this.db.getUser(uid);
    if (existing?.role === 'approved') {
      return true;
    }
    if (existing?.role === 'blocked') {
      // Silently ignore blocked users
      return false;
    }

    // Record as pending on first contact, send ONE approval card to owners
    const userRow = this.db.upsertUser({
      userId: uid,
      username: fromUser.username || '',
      firstName: fromUser.first_name || '',
      role: 'pending',
      notified: existing?.notified ? 1 : 0,
    });

    if (!existing) {
      await this.api.sendMessage(
        chatId,
        '<b>Доступ ограничен</b>\n\nЭтот бот обслуживает аналитику ToniVecherRadio. Запрос на доступ уже отправлен владельцу — как только подтвердит, сразу откроется меню.'
      );
    }

    if (!userRow.notified) {
      this.db.markUserNotified(uid);
      const handle = fromUser.username ? `@${escapeHtml(fromUser.username)}` : 'без username';
      const name = escapeHtml(fromUser.first_name || 'Пользователь');
      const card = [
        '<b>🔐 Запрос доступа к @SEOBRATkabot</b>',
        '',
        `• Имя: <b>${name}</b> (${handle})`,
        `• ID: <code>${uid}</code>`,
        '',
        'Разрешить доступ к отчётам или заблокировать?',
      ].join('\n');

      for (const ownerId of this.config.ownerIds) {
        try {
          await this.api.sendMessage(ownerId, card, {
            reply_markup: buildApprovalKeyboard(uid),
          });
        } catch (err) {
          this.logger.warn?.(`[access] failed notifying owner ${ownerId}:`, err.message);
        }
      }
    }

    return false;
  }

  async handleApprovalCallback(callbackQuery, action, targetUserId) {
    const actorId = Number(callbackQuery.from?.id);
    if (!this.isOwner(actorId)) {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Управлять доступом может только владелец.',
        showAlert: true,
      });
      return;
    }

    const targetId = Number(targetUserId);
    if (this.isOwner(targetId) && action === 'block') {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Владельца нельзя заблокировать.',
        showAlert: true,
      });
      return;
    }

    const msg = callbackQuery.message;
    const targetUser = this.db.getUser(targetId);
    const label = targetUser?.username
      ? `@${escapeHtml(targetUser.username)} (<code>${targetId}</code>)`
      : `<code>${targetId}</code>`;

    if (action === 'approve') {
      this.db.setUserRole(targetId, 'approved');
      await this.api.answerCallbackQuery(callbackQuery.id, { text: 'Доступ разрешён' });
      if (msg) {
        await this.api.editMessageText(
          msg.chat.id,
          msg.message_id,
          `✅ <b>Доступ разрешён</b> для ${label}.`
        );
      }
      try {
        await this.api.sendMessage(
          targetId,
          '✅ <b>Доступ открыт!</b>\n\nДобро пожаловать в @SEOBRATkabot — выбирай нужный раздел внизу.',
          { reply_markup: buildMainReplyKeyboard() }
        );
      } catch {
        // User may have blocked the bot
      }
      return;
    }

    if (action === 'block') {
      this.db.setUserRole(targetId, 'blocked');
      await this.api.answerCallbackQuery(callbackQuery.id, { text: 'Пользователь заблокирован' });
      if (msg) {
        await this.api.editMessageText(
          msg.chat.id,
          msg.message_id,
          `🚫 <b>Пользователь заблокирован:</b> ${label}.`
        );
      }
    }
  }

  async buildScreen(route, chatId, { forceRefresh = false } = {}) {
    const settings = this.db.getSettings(chatId);
    const tone = settings.tone || 'live';

    // 1. Summary / Home
    if (route === 'home' || route.startsWith('summary:')) {
      const rawPeriod = route.split(':')[1] || '7d';
      const period = VALID_PERIODS.has(rawPeriod) ? rawPeriod : '7d';
      const [radio, seo, ga4, ga4Realtime, metrika, gsc, yandexWm] = await Promise.all([
        this.collectors.collectRadioStats(this.config),
        this.collectors.collectSeoHealth(this.config),
        this.collectors.collectGa4Report(this.config, period, { db: this.db, force: forceRefresh }),
        this.collectors.collectGa4Realtime(this.config),
        this.collectors.collectYandexMetrika(this.config, period, { db: this.db, force: forceRefresh }),
        this.collectors.collectGscReport(this.config, '28d', { db: this.db, force: forceRefresh }),
        this.collectors.collectYandexWebmaster(this.config, { db: this.db, force: forceRefresh }),
      ]);
      const rendered = renderSummaryReport({
        period,
        tone,
        radio,
        seo,
        ga4,
        ga4Realtime,
        metrika,
        gsc,
        yandexWm,
      });
      return {
        html: rendered.html,
        replyMarkup: buildSummaryKeyboard(this.config, {
          period,
          snapshotText: rendered.snapshotText,
        }),
      };
    }

    // 2. Radio live / chat / moments
    if (route === 'radio:live' || route === 'radio:chat' || route === 'radio:moments') {
      const tab = route.split(':')[1];
      const radio = await this.collectors.collectRadioStats(this.config);
      let html;
      if (tab === 'chat') html = renderRadioChatReport({ radio, tone });
      else if (tab === 'moments') html = renderRadioMomentsReport({ radio, tone });
      else html = renderRadioLiveReport({ radio, tone });

      return {
        html,
        replyMarkup: buildRadioKeyboard(this.config, { tab }),
      };
    }

    // 3. Traffic & Goals
    if (route.startsWith('traffic:')) {
      const parts = route.split(':');
      let tab = 'overview';
      let period = '7d';
      if (parts.length === 2) {
        period = VALID_PERIODS.has(parts[1]) ? parts[1] : '7d';
      } else if (parts.length >= 3) {
        tab = parts[1];
        period = VALID_PERIODS.has(parts[2]) ? parts[2] : '7d';
      }

      if (tab === 'ga4') {
        const ga4 = await this.collectors.collectGa4Report(this.config, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderGa4FunnelReport({ period, tone, ga4 }),
          replyMarkup: buildTrafficKeyboard(this.config, { period, tab: 'ga4' }),
        };
      }

      if (tab === 'channels') {
        const ga4 = await this.collectors.collectGa4Report(this.config, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderGa4ChannelsReport({ period, ga4 }),
          replyMarkup: buildTrafficKeyboard(this.config, { period, tab: 'channels' }),
        };
      }

      if (tab === 'metrika') {
        const metrika = await this.collectors.collectYandexMetrika(this.config, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderMetrikaReport({ period, metrika }),
          replyMarkup: buildTrafficKeyboard(this.config, { period, tab: 'metrika' }),
        };
      }

      const [ga4, ga4Realtime, metrika] = await Promise.all([
        this.collectors.collectGa4Report(this.config, period, { db: this.db, force: forceRefresh }),
        this.collectors.collectGa4Realtime(this.config),
        this.collectors.collectYandexMetrika(this.config, period, { db: this.db, force: forceRefresh }),
      ]);
      return {
        html: renderTrafficOverview({ period, tone, ga4, ga4Realtime, metrika }),
        replyMarkup: buildTrafficKeyboard(this.config, { period, tab: 'overview' }),
      };
    }

    // 4. SEO & Search engines
    if (route === 'seo:overview') {
      const [seo, gsc, yandexWm, bing] = await Promise.all([
        this.collectors.collectSeoHealth(this.config),
        this.collectors.collectGscReport(this.config, '28d', { db: this.db, force: forceRefresh }),
        this.collectors.collectYandexWebmaster(this.config, { db: this.db, force: forceRefresh }),
        this.collectors.collectBingWebmaster(this.config, { db: this.db, force: forceRefresh }),
      ]);
      const rendered = renderSeoOverviewReport({ seo, gsc, yandexWm, bing, tone });
      return {
        html: rendered.html,
        replyMarkup: buildSeoKeyboard(this.config, {
          tab: 'overview',
          snapshotText: rendered.snapshotText,
        }),
      };
    }

    if (route === 'seo:audit') {
      const seo = await this.collectors.collectSeoHealth(this.config);
      const rendered = renderSeoAuditReport({ seo, tone });
      return {
        html: rendered.html,
        replyMarkup: buildSeoKeyboard(this.config, {
          tab: 'audit',
          snapshotText: rendered.snapshotText,
        }),
      };
    }

    if (route === 'seo:gsc') {
      const gsc = await this.collectors.collectGscReport(this.config, '28d', {
        db: this.db,
        force: forceRefresh,
      });
      return {
        html: renderGscReport({ gsc }),
        replyMarkup: buildSeoKeyboard(this.config, { tab: 'gsc' }),
      };
    }

    if (route === 'seo:search_engines') {
      const [yandexWm, bing] = await Promise.all([
        this.collectors.collectYandexWebmaster(this.config, { db: this.db, force: forceRefresh }),
        this.collectors.collectBingWebmaster(this.config, { db: this.db, force: forceRefresh }),
      ]);
      return {
        html: renderSearchEnginesReport({ yandexWm, bing }),
        replyMarkup: buildSeoKeyboard(this.config, { tab: 'search_engines' }),
      };
    }

    if (route === 'seo:indexnow') {
      const result = await this.collectors.pingIndexNow(this.config);
      return {
        html: renderIndexNowReport({ result, tone }),
        replyMarkup: buildSeoKeyboard(this.config, { tab: 'overview' }),
      };
    }

    // 5. UX: Clarity & PageSpeed
    if (route === 'ux:clarity') {
      const clarity = await this.collectors.collectClarity(this.config, this.db, {
        force: forceRefresh,
      });
      return {
        html: renderClarityReport({ clarity, tone }),
        replyMarkup: buildUxKeyboard(this.config, { tab: 'clarity' }),
      };
    }

    if (route === 'ux:speed') {
      const psi = await this.collectors.collectPageSpeed(this.config, this.db, {
        force: forceRefresh,
      });
      return {
        html: renderPageSpeedReport({ psi, tone }),
        replyMarkup: buildUxKeyboard(this.config, { tab: 'speed' }),
      };
    }

    // 6. Settings & Sources
    if (route === 'settings:sources') {
      return {
        html: renderSourcesReport(this.config),
        replyMarkup: buildSourcesKeyboard(this.config),
      };
    }

    if (route === 'settings:main') {
      return {
        html: renderSettingsReport({ settings, tone }),
        replyMarkup: buildSettingsKeyboard(settings),
      };
    }

    // Default fallback to summary
    return this.buildScreen('summary:7d', chatId, { forceRefresh });
  }

  async sendDigestForChat(chatId, period = '1d', heading = 'Дайджест') {
    await this.api.sendChatAction(chatId, 'typing');
    const screen = await this.buildScreen(`summary:${period}`, chatId, { forceRefresh: true });
    const prefixed = `<b>🗞 ${escapeHtml(heading)} · ToniVecherRadio</b>\n\n${screen.html}`;
    return this.api.sendMessage(chatId, prefixed, { reply_markup: screen.replyMarkup });
  }

  async openRouteInNewMessage(chatId, route, { push = true, reset = false, forceRefresh = false } = {}) {
    await this.api.sendChatAction(chatId, 'typing');
    if (reset) this.db.resetNav(chatId, route);
    else if (push) this.db.pushNav(chatId, route);

    const screen = await this.buildScreen(route, chatId, { forceRefresh });
    return this.api.sendMessage(chatId, screen.html, { reply_markup: screen.replyMarkup });
  }

  async handleMessage(message) {
    if (!message || !message.chat || !message.from) return;
    const chatId = message.chat.id;
    const allowed = await this.checkAccess(message.from, chatId);
    if (!allowed) return;

    const rawText = String(message.text || '').trim();
    if (!rawText) return;

    // Subtle ⚡ reaction on user prompts/commands
    await this.api.setMessageReaction(chatId, message.message_id, '⚡');

    const cmd = rawText.split(/\s+/)[0].replace(/@[A-Za-z0-9_]+$/, '').toLowerCase();

    if (cmd === '/start') {
      const settings = this.db.getSettings(chatId);
      this.db.resetNav(chatId, 'summary:7d');
      await this.api.sendMessage(
        chatId,
        renderWelcome({ tone: settings.tone, firstName: message.from.first_name }),
        { reply_markup: buildMainReplyKeyboard() }
      );
      await this.openRouteInNewMessage(chatId, 'summary:7d', { reset: true });
      return;
    }

    if (cmd === '/report' || rawText === MENU_LABELS.SUMMARY) {
      await this.openRouteInNewMessage(chatId, 'summary:7d', { reset: true });
      return;
    }

    if (cmd === '/live' || rawText === MENU_LABELS.LIVE) {
      await this.openRouteInNewMessage(chatId, 'radio:live');
      return;
    }

    if (cmd === '/traffic' || rawText === MENU_LABELS.TRAFFIC) {
      await this.openRouteInNewMessage(chatId, 'traffic:7d');
      return;
    }

    if (cmd === '/seo' || rawText === MENU_LABELS.SEO) {
      await this.openRouteInNewMessage(chatId, 'seo:overview');
      return;
    }

    if (cmd === '/clarity' || rawText === MENU_LABELS.UX) {
      await this.openRouteInNewMessage(chatId, 'ux:clarity');
      return;
    }

    if (cmd === '/speed') {
      await this.openRouteInNewMessage(chatId, 'ux:speed');
      return;
    }

    if (cmd === '/digest') {
      await this.sendDigestForChat(chatId, '1d', 'Оперативный дайджест');
      return;
    }

    if (cmd === '/settings' || rawText === MENU_LABELS.SETTINGS) {
      await this.openRouteInNewMessage(chatId, 'settings:main');
      return;
    }

    // Friendly hint for free-form text
    await this.api.sendMessage(
      chatId,
      'Используй кнопки внизу или команды: /report, /live, /traffic, /seo, /clarity, /speed, /digest, /settings.',
      { reply_markup: buildMainReplyKeyboard() }
    );
  }

  async handleCallbackQuery(callbackQuery) {
    if (!callbackQuery || !callbackQuery.from) return;
    const data = String(callbackQuery.data || '');
    const msg = callbackQuery.message;
    const chatId = msg?.chat?.id || callbackQuery.from.id;

    // Owner approval callbacks handled before regular access check (still owner-verified)
    if (data.startsWith('approve:') || data.startsWith('block:')) {
      const [action, uid] = data.split(':');
      await this.handleApprovalCallback(callbackQuery, action, uid);
      return;
    }

    const allowed = await this.checkAccess(callbackQuery.from, chatId);
    if (!allowed) {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Доступ пока не подтверждён.',
      });
      return;
    }

    if (data === 'msg:hide') {
      await this.api.answerCallbackQuery(callbackQuery.id);
      if (msg) await this.api.deleteMessage(msg.chat.id, msg.message_id);
      return;
    }

    // Settings mutations
    if (data === 'settings:toggle_digest') {
      const cur = this.db.getSettings(chatId);
      this.db.updateSettings(chatId, { digest_enabled: cur.digest_enabled ? 0 : 1 });
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: cur.digest_enabled ? 'Утренний дайджест выключен' : 'Утренний дайджест включён',
      });
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data.startsWith('settings:digest_hour:')) {
      const hour = Number(data.split(':')[2]);
      if (ALLOWED_DIGEST_HOURS.has(hour)) {
        this.db.updateSettings(chatId, { digest_hour_msk: hour, digest_minute_msk: 30 });
        await this.api.answerCallbackQuery(callbackQuery.id, {
          text: `Время дайджеста: ${String(hour).padStart(2, '0')}:30 МСК`,
        });
      } else {
        await this.api.answerCallbackQuery(callbackQuery.id);
      }
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data === 'settings:toggle_weekly') {
      const cur = this.db.getSettings(chatId);
      this.db.updateSettings(chatId, { weekly_enabled: cur.weekly_enabled ? 0 : 1 });
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: cur.weekly_enabled ? 'Недельный дайджест выключен' : 'Недельный дайджест включён',
      });
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data === 'settings:toggle_alerts') {
      const cur = this.db.getSettings(chatId);
      this.db.updateSettings(chatId, { alerts_enabled: cur.alerts_enabled ? 0 : 1 });
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: cur.alerts_enabled ? 'Watchdog-алерты выключены' : 'Watchdog-алерты включены',
      });
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data === 'settings:toggle_tone') {
      const cur = this.db.getSettings(chatId);
      const nextTone = cur.tone === 'business' ? 'live' : 'business';
      this.db.updateSettings(chatId, { tone: nextTone });
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: nextTone === 'business' ? 'Включён деловой тон' : 'Включён живой тон',
      });
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data === 'settings:test_digest') {
      await this.api.answerCallbackQuery(callbackQuery.id, { text: 'Собираю тестовый дайджест…' });
      await this.sendDigestForChat(chatId, '1d', 'Тестовый дайджест');
      return;
    }

    // Navigation: back / home
    if (data === 'nav:back') {
      await this.api.answerCallbackQuery(callbackQuery.id);
      const prevRoute = this.db.popNav(chatId);
      await this._renderCallbackRoute(chatId, msg, prevRoute, { push: false });
      return;
    }

    if (data === 'menu:home' || data === 'home') {
      await this.api.answerCallbackQuery(callbackQuery.id);
      this.db.resetNav(chatId, 'summary:7d');
      await this._renderCallbackRoute(chatId, msg, 'summary:7d', { push: false });
      return;
    }

    // Live actions with informative toast
    if (data === 'seo:indexnow') {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Отправляю URL в Яндекс и IndexNow…',
      });
      await this._renderCallbackRoute(chatId, msg, 'seo:indexnow', { push: true });
      return;
    }

    if (data === 'ux:speed') {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Замеряю PageSpeed (Mobile + Desktop)…',
      });
      await this._renderCallbackRoute(chatId, msg, 'ux:speed', { push: true });
      return;
    }

    await this.api.answerCallbackQuery(callbackQuery.id);
    const currentStack = this.db.getNavStack(chatId);
    const isRefresh = currentStack[currentStack.length - 1] === data;
    await this._renderCallbackRoute(chatId, msg, data, {
      push: !isRefresh,
      forceRefresh: isRefresh,
    });
  }

  async _renderCallbackRoute(chatId, msg, route, { push = true, forceRefresh = false } = {}) {
    await this.api.sendChatAction(chatId, 'typing');
    if (push) this.db.pushNav(chatId, route);

    const screen = await this.buildScreen(route, chatId, { forceRefresh });
    if (msg?.message_id) {
      try {
        await this.api.editMessageText(msg.chat.id, msg.message_id, screen.html, {
          reply_markup: screen.replyMarkup,
        });
        return;
      } catch (err) {
        this.logger.warn?.('[bot] editMessageText fallback to sendMessage:', err.message);
      }
    }
    await this.api.sendMessage(chatId, screen.html, { reply_markup: screen.replyMarkup });
  }

  async handleUpdate(update) {
    if (!update || typeof update !== 'object') return;
    if (update.callback_query) {
      await this.handleCallbackQuery(update.callback_query);
    } else if (update.message) {
      await this.handleMessage(update.message);
    }
  }
}
