import { randomBytes } from 'node:crypto';
import { BOT_COMMANDS, escapeHtml, inlineButton, splitTelegramHtml, TelegramError } from './telegram.mjs';
import { collectSafely, privateChatId } from './reliability.mjs';
import {
  MENU_LABELS,
  buildMainReplyKeyboard,
  buildSummaryKeyboard,
  buildRadioKeyboard,
  buildProductKeyboard,
  buildTrafficKeyboard,
  buildSeoKeyboard,
  buildUxKeyboard,
  buildSettingsKeyboard,
  buildSourcesKeyboard,
  buildProjectsKeyboard,
  buildApprovalKeyboard,
  buildDirectManageKeyboard,
  buildDirectCampaignKeyboard,
  buildDirectBudgetKeyboard,
  buildDirectConfirmKeyboard,
  buildDirectSearchQueriesKeyboard,
} from './keyboards.mjs';
import {
  renderWelcome,
  renderProjectsReport,
  renderSummaryReport,
  renderRadioLiveReport,
  renderRadioChatReport,
  renderRadioMomentsReport,
  renderProductStatusReport,
  renderProductAbReport,
  renderTrafficOverview,
  renderGa4FunnelReport,
  renderGa4ChannelsReport,
  renderMetrikaReport,
  renderDirectReport,
  renderDirectManageReport,
  renderDirectCampaignReport,
  renderDirectSearchQueriesReport,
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
import { collectProductStats } from './collectors/product.mjs';
import { collectSeoHealth } from './collectors/seoHealth.mjs';
import { getIndexNowPayload, pingIndexNow } from './collectors/indexnow.mjs';
import {
  collectGa4Realtime,
  collectGa4Report,
  collectGscReport,
} from './collectors/google.mjs';
import {
  collectYandexMetrika,
  collectYandexWebmaster,
} from './collectors/yandex.mjs';
import {
  collectYandexDirect,
  collectDirectSearchQueries,
  setDirectCampaignAction,
  updateDirectCampaignWeeklyBudget,
} from './collectors/direct.mjs';
import { collectClarity } from './collectors/clarity.mjs';
import { collectBingWebmaster } from './collectors/bing.mjs';
import { collectPageSpeed } from './collectors/pagespeed.mjs';

const MESSAGE_COMMANDS = new Set(BOT_COMMANDS.map(({ command }) => '/' + command));
const MENU_TEXTS = new Set(Object.values(MENU_LABELS));
const VALID_PERIODS = new Set(['1d', '7d', '30d']);
const INDEX_NOW_COOLDOWN_MS = 60 * 60_000;
const ALLOWED_DIGEST_HOURS = new Set([8, 9, 11, 20]);

export class SeoBratBot {
  constructor({ config, db, api, username = '', collectors = {}, logger = console }) {
    this.config = config;
    this.db = db;
    this.api = api;
    this.logger = logger;
    this.username = username.toLowerCase();
    this.botHandle = username ? `@${username}` : 'SEOBRAT';
    this.indexNowConfirmations = new Map();
    this.directConfirmations = new Map();
    const sources = {
      collectRadioStats,
      collectProductStats,
      collectSeoHealth,
      pingIndexNow,
      collectGa4Realtime,
      collectGa4Report,
      collectGscReport,
      collectYandexMetrika,
      collectYandexWebmaster,
      collectYandexDirect,
      collectDirectSearchQueries,
      setDirectCampaignAction,
      updateDirectCampaignWeeklyBudget,
      collectClarity,
      collectBingWebmaster,
      collectPageSpeed,
    };
    this.collectors = Object.fromEntries(Object.entries(sources).map(([name, collector]) => [
      name, (...args) => collectSafely(collectors[name] || collector, ...args),
    ]));
  }

  getProjects() {
    return Array.isArray(this.config.projects) && this.config.projects.length > 0
      ? this.config.projects
      : [this.config];
  }

  getActiveProject(chatId) {
    const settings = this.db.getSettings(chatId);
    const activeId = settings?.active_project || '';
    const projects = this.getProjects();
    return projects.find((item) => item.id === activeId) || projects[0];
  }

  hasAccess(id) {
    return this.isOwner(id) || this.db.getUser(id)?.role === 'approved';
  }

  getUpdateChatId(update) {
    const callback = update?.callback_query;
    return callback ? privateChatId(callback.message, callback.from) : privateChatId(update?.message);
  }

  prepareUpdate(update) {
    const callback = update.callback_query;
    if (callback) {
      return {
        update_id: update.update_id,
        callback_query: {
          id: callback.id,
          data: typeof callback.data === 'string' && Buffer.byteLength(callback.data) <= 64 ? callback.data : '',
          from: { id: callback.from.id },
          message: { chat: { id: callback.message.chat.id, type: 'private' }, message_id: callback.message.message_id },
        },
      };
    }
    const message = update.message;
    const text = typeof message.text === 'string' ? message.text.trim() : '';
    const word = text.split(/\s+/)[0].toLowerCase();
    const [command, recipient] = word.split('@');
    let routedText = text ? '?' : '';
    if (command.startsWith('/') && recipient !== undefined && recipient !== this.username) routedText = '';
    else if (MENU_TEXTS.has(text)) routedText = text;
    else if (MESSAGE_COMMANDS.has(command)) routedText = command;
    // Keep only the input used for routing. Free-form DMs do not belong in the durable inbox.
    return {
      update_id: update.update_id,
      message: {
        chat: { id: message.chat.id, type: 'private' },
        from: { id: message.from.id, username: message.from.username, first_name: message.from.first_name },
        message_id: message.message_id,
        text: routedText,
      },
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
    const uid = fromUser?.id;
    if (!Number.isSafeInteger(uid) || uid <= 0 || uid !== chatId) return false;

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
      notified: existing?.role === 'pending' && existing.notified ? 1 : 0,
    });

    if (existing?.role !== 'pending') {
      const projectNames = this.getProjects().map((p) => p.name).filter(Boolean).join(', ');
      try {
        await this.api.sendMessage(
          chatId,
          `<b>Доступ ограничен</b>\n\nЭтот бот обслуживает аналитику ${escapeHtml(projectNames || 'проектов')}. Запрос на доступ уже отправлен владельцу — как только подтвердит, сразу откроется меню.`
        );
      } catch {
        this.logger.warn?.('[access] Could not acknowledge approval request');
      }
    }

    if (!userRow.notified) {
      const handle = fromUser.username ? `@${escapeHtml(fromUser.username)}` : 'без username';
      const name = escapeHtml(fromUser.first_name || 'Пользователь');
      const card = [
        `<b>🔐 Запрос доступа к ${escapeHtml(this.botHandle)}</b>`,
        '',
        `• Имя: <b>${name}</b> (${handle})`,
        `• ID: <code>${uid}</code>`,
        '',
        'Разрешить доступ к отчётам или заблокировать?',
      ].join('\n');

      let delivered = false;
      for (const ownerId of this.config.ownerIds) {
        try {
          await this.api.sendMessage(ownerId, card, {
            reply_markup: buildApprovalKeyboard(uid),
          });
          delivered = true;
        } catch {
          this.logger.warn?.('[access] Could not deliver approval request');
        }
      }
      if (delivered) this.db.markUserNotified(uid);
    }

    return false;
  }

  async handleApprovalCallback(callbackQuery, action, targetUserId) {
    const actorId = privateChatId(callbackQuery.message, callbackQuery.from);
    if (actorId === null) return;
    if (!this.isOwner(actorId)) {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Управлять доступом может только владелец.',
        showAlert: true,
      });
      return;
    }

    const targetId = Number(targetUserId);
    if (!/^[1-9]\d*$/.test(targetUserId ?? '') || !Number.isSafeInteger(targetId)) {
      await this.api.answerCallbackQuery(callbackQuery.id);
      return;
    }
    if (this.isOwner(targetId)) {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Владельца нельзя заблокировать.',
        showAlert: true,
      });
      return;
    }

    const msg = callbackQuery.message;
    const targetUser = this.db.getUser(targetId);
    if (!targetUser || targetUser.role === (action === 'approve' ? 'approved' : 'blocked')) {
      await this.api.answerCallbackQuery(callbackQuery.id);
      return;
    }
    const label = targetUser.username
      ? `@${escapeHtml(targetUser.username)} (<code>${targetId}</code>)`
      : `<code>${targetId}</code>`;

    if (action === 'approve') {
      this.db.setUserRole(targetId, 'approved');
      await this.api.answerCallbackQuery(callbackQuery.id, { text: 'Доступ разрешён' });
      try {
        await this.api.editMessageText(
          msg.chat.id,
          msg.message_id,
          `✅ <b>Доступ разрешён</b> для ${label}.`
        );
      } catch {
        this.logger.warn?.('[access] Could not edit approval card');
      }
      try {
        await this.api.sendMessage(
          targetId,
          `✅ <b>Доступ открыт!</b>\n\nДобро пожаловать в ${escapeHtml(this.botHandle)} — выбирай нужный раздел внизу.`,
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

  collectSummary(project, period, forceRefresh) {
    return Promise.all([
      project.hasRadio
        ? this.collectors.collectRadioStats(project)
        : Promise.resolve({ status: 'not_configured' }),
      project.hasProduct
        ? this.collectors.collectProductStats(project)
        : Promise.resolve({ status: 'not_configured' }),
      project.hasDirect
        ? this.collectors.collectYandexDirect(project, period, { db: this.db, force: forceRefresh })
        : Promise.resolve({ status: 'not_configured' }),
      this.collectors.collectSeoHealth(project),
      this.collectors.collectGa4Report(project, period, { db: this.db, force: forceRefresh }),
      this.collectors.collectGa4Realtime(project),
      this.collectors.collectYandexMetrika(project, period, { db: this.db, force: forceRefresh }),
      this.collectors.collectGscReport(project, '28d', { db: this.db, force: forceRefresh }),
      this.collectors.collectYandexWebmaster(project, { db: this.db, force: forceRefresh }),
    ]);
  }

  async handleIndexNow(callback, chatId, data) {
    if (!this.isOwner(chatId)) {
      await this.api.answerCallbackQuery(callback.id, {
        text: 'Отправлять URL может только владелец.', showAlert: true,
      });
      return;
    }
    const project = this.getActiveProject(chatId);
    const payload = getIndexNowPayload(project);
    if (!payload) {
      await this.api.answerCallbackQuery(callback.id, {
        text: 'IndexNow не настроен для этого проекта.', showAlert: true,
      });
      return;
    }
    if (data === 'seo:indexnow') {
      const nonce = randomBytes(12).toString('hex');
      this.indexNowConfirmations.set(chatId, { nonce, projectId: project.id, deadline: Date.now() + 60_000 });
      await this.api.answerCallbackQuery(callback.id);
      await this.api.sendMessage(
        chatId,
        `Отправить ${payload.urlList.length} URL проекта <b>${escapeHtml(project.name)}</b> в IndexNow?`,
        {
          reply_markup: { inline_keyboard: [[inlineButton('Подтвердить отправку', {
            callbackData: `seo:indexnow:${nonce}`,
          })]] },
        }
      );
      return;
    }
    const confirm = this.indexNowConfirmations.get(chatId);
    if (!confirm || Date.now() >= confirm.deadline || data !== `seo:indexnow:${confirm.nonce}`) {
      await this.api.answerCallbackQuery(callback.id, {
        text: 'Подтверждение устарело. Открой IndexNow снова.', showAlert: true,
      });
      return;
    }
    this.indexNowConfirmations.delete(chatId);
    const targetProject = this.getProjects().find((p) => p.id === confirm.projectId) || project;
    const cooldownKey = `indexnow:${targetProject.id}`;
    if (!this.db.claimCooldown(cooldownKey, Date.now(), INDEX_NOW_COOLDOWN_MS)) {
      await this.api.answerCallbackQuery(callback.id, {
        text: 'Повторная отправка доступна через час.', showAlert: true,
      });
      return;
    }
    await this.api.answerCallbackQuery(callback.id, { text: 'Отправляю URL в Яндекс и IndexNow…' });
    const result = await this.collectors.pingIndexNow(targetProject);
    await this.api.sendMessage(
      chatId,
      renderIndexNowReport({ project: targetProject, result, tone: this.db.getSettings(chatId).tone }),
      {
        reply_markup: buildSeoKeyboard(targetProject, { tab: 'overview', projects: this.getProjects() }),
      }
    );
  }

  async handleDirectControl(callback, chatId, data, msg) {
    if (!this.isOwner(chatId)) {
      await this.api.answerCallbackQuery(callback.id, {
        text: 'Управлять кампаниями может только владелец.',
        showAlert: true,
      });
      return;
    }
    const project = this.getActiveProject(chatId);
    const directProject = project.hasDirect ? project : (this.getProjects().find((p) => p.hasDirect) || project);
    if (!directProject?.hasDirect) {
      await this.api.answerCallbackQuery(callback.id, {
        text: 'Яндекс Директ не подключён.',
        showAlert: true,
      });
      return;
    }

    const actionMap = { s: 'suspend', r: 'resume', m: 'moderate' };
    const actionLabels = {
      suspend: 'поставить на паузу',
      resume: 'запустить показы',
      moderate: 'отправить черновик на модерацию',
    };

    const actionMatch = /^dm:p:(\d+):([srm])$/.exec(data);
    if (actionMatch) {
      const campaignId = Number(actionMatch[1]);
      const action = actionMap[actionMatch[2]];
      const direct = await this.collectors.collectYandexDirect(directProject, '7d', { db: this.db });
      const campaign = direct.campaigns?.find((c) => c.id === campaignId);
      if (!campaign) {
        await this.api.answerCallbackQuery(callback.id, { text: 'Кампания не найдена.', showAlert: true });
        return;
      }
      const nonce = randomBytes(12).toString('hex');
      this.directConfirmations.set(chatId, {
        nonce,
        projectId: directProject.id,
        campaignId,
        campaignName: campaign.name,
        type: 'action',
        action,
        deadline: Date.now() + 60_000,
      });
      await this.api.answerCallbackQuery(callback.id);
      const confirmText = [
        `<b>Подтверждение действия · Директ</b>`,
        '',
        `Кампания: <b>${escapeHtml(campaign.name)}</b> (<code>#${campaignId}</code>)`,
        `Текущий статус: <code>${escapeHtml(campaign.state)}/${escapeHtml(campaign.status)}</code>`,
        `Действие: <b>${escapeHtml(actionLabels[action])}</b>`,
      ].join('\n');
      await this.api.editMessageText(msg.chat.id, msg.message_id, confirmText, {
        reply_markup: buildDirectConfirmKeyboard(nonce, campaignId, action !== 'resume'),
      });
      return;
    }

    const budgetMenuMatch = /^dm:b:(\d+)$/.exec(data);
    if (budgetMenuMatch) {
      const campaignId = Number(budgetMenuMatch[1]);
      const direct = await this.collectors.collectYandexDirect(directProject, '7d', { db: this.db });
      const campaign = direct.campaigns?.find((c) => c.id === campaignId);
      if (!campaign) {
        await this.api.answerCallbackQuery(callback.id, { text: 'Кампания не найдена.', showAlert: true });
        return;
      }
      await this.api.answerCallbackQuery(callback.id);
      const text = [
        `<b>💵 Недельный бюджет · #${campaign.id}</b>`,
        `<b>${escapeHtml(campaign.name)}</b>`,
        `Сейчас: <b>${campaign.weeklyBudgetRub ? `${campaign.weeklyBudgetRub} ₽/нед` : '—'}</b>`,
        '',
        'Выбери новый недельный бюджет:',
      ].join('\n');
      await this.api.editMessageText(msg.chat.id, msg.message_id, text, {
        reply_markup: buildDirectBudgetKeyboard(campaign),
      });
      return;
    }

    const setBudgetMatch = /^dm:sb:(\d+):(\d+)$/.exec(data);
    if (setBudgetMatch) {
      const campaignId = Number(setBudgetMatch[1]);
      const amount = Number(setBudgetMatch[2]);
      const direct = await this.collectors.collectYandexDirect(directProject, '7d', { db: this.db });
      const campaign = direct.campaigns?.find((c) => c.id === campaignId);
      if (!campaign || amount < 300 || amount > 100_000) {
        await this.api.answerCallbackQuery(callback.id, { text: 'Некорректные параметры бюджета.', showAlert: true });
        return;
      }
      const nonce = randomBytes(12).toString('hex');
      this.directConfirmations.set(chatId, {
        nonce,
        projectId: directProject.id,
        campaignId,
        campaignName: campaign.name,
        type: 'budget',
        amount,
        deadline: Date.now() + 60_000,
      });
      await this.api.answerCallbackQuery(callback.id);
      const text = [
        `<b>Подтверждение бюджета · Директ</b>`,
        '',
        `Кампания: <b>${escapeHtml(campaign.name)}</b> (<code>#${campaignId}</code>)`,
        `Было: <b>${campaign.weeklyBudgetRub ? `${campaign.weeklyBudgetRub} ₽/нед` : '—'}</b>`,
        `Станет: <b>${amount} ₽/нед</b>`,
      ].join('\n');
      await this.api.editMessageText(msg.chat.id, msg.message_id, text, {
        reply_markup: buildDirectConfirmKeyboard(nonce, campaignId, true),
      });
      return;
    }

    const confirmMatch = /^dm:ok:([0-9a-f]{24})$/.exec(data);
    if (confirmMatch) {
      const pending = this.directConfirmations.get(chatId);
      if (!pending || Date.now() >= pending.deadline || pending.nonce !== confirmMatch[1]) {
        await this.api.answerCallbackQuery(callback.id, {
          text: 'Подтверждение устарело. Повтори действие.',
          showAlert: true,
        });
        return;
      }
      this.directConfirmations.delete(chatId);
      const targetProject = this.getProjects().find((p) => p.id === pending.projectId) || directProject;
      await this.api.answerCallbackQuery(callback.id, { text: 'Выполняю запрос в Яндекс Директ…' });

      const result = pending.type === 'budget'
        ? await this.collectors.updateDirectCampaignWeeklyBudget(targetProject, pending.campaignId, pending.amount)
        : await this.collectors.setDirectCampaignAction(targetProject, pending.campaignId, pending.action);

      this.db.deleteCacheByPrefix('ydirect:');
      const safeErr = result.ok
        ? ''
        : ` err="${String((result.errors || []).join('; ')).replace(/[\r\n"]/g, ' ').slice(0, 120)}"`;
      this.logger.log?.(
        `[direct-admin] actor=${chatId} project=${targetProject.id} campaign=${pending.campaignId} ` +
        `action=${pending.type === 'budget' ? `budget:${pending.amount}` : pending.action} ok=${Boolean(result.ok)}${safeErr}`
      );

      if (result.ok) {
        const refreshed = await this.collectors.collectYandexDirect(targetProject, '7d', { db: this.db, force: true });
        const updatedCamp = refreshed.campaigns?.find((c) => c.id === pending.campaignId);
        const modNote = result.moderatedAds ? ` (отправлено объявлений: ${result.moderatedAds})` : '';
        const warnLine = result.warnings?.length
          ? `\nПредупреждения: <i>${escapeHtml(result.warnings.join('; '))}</i>`
          : '';
        const body = updatedCamp
          ? `✅ <b>Выполнено${escapeHtml(modNote)}</b>${warnLine}\n\n${renderDirectCampaignReport({ project: targetProject, campaign: updatedCamp, account: refreshed.account })}`
          : `✅ <b>Выполнено${escapeHtml(modNote)}</b> для кампании <code>#${pending.campaignId}</code>.${warnLine}`;
        await this.api.editMessageText(msg.chat.id, msg.message_id, body, {
          reply_markup: updatedCamp
            ? buildDirectCampaignKeyboard(updatedCamp)
            : buildDirectManageKeyboard(targetProject, refreshed.campaigns || []),
        });
      } else {
        const errText = (result.errors || ['Неизвестная ошибка']).join('; ');
        await this.api.editMessageText(
          msg.chat.id,
          msg.message_id,
          `🔴 <b>Не удалось выполнить действие</b> для <code>#${pending.campaignId}</code>:\n<code>${escapeHtml(errText)}</code>`,
          { reply_markup: buildDirectManageKeyboard(targetProject, []) }
        );
      }
      return;
    }

    await this.api.answerCallbackQuery(callback.id);
  }

  async buildScreen(route, chatId, { forceRefresh = false, summaryCache, project: explicitProject = null } = {}) {
    const settings = this.db.getSettings(chatId);
    const tone = settings.tone || 'live';
    const projects = this.getProjects();
    const project = explicitProject || this.getActiveProject(chatId);

    // 0. Project picker
    if (route === 'projects:list') {
      return {
        html: renderProjectsReport({ projects, activeProjectId: project.id }),
        replyMarkup: buildProjectsKeyboard(projects, project.id),
      };
    }

    // 1. Summary / Home
    if (route === 'home' || route.startsWith('summary:')) {
      const rawPeriod = route.split(':')[1] || '7d';
      const period = VALID_PERIODS.has(rawPeriod) ? rawPeriod : '7d';
      const cacheKey = `${project.id}:${period}`;
      if (summaryCache && !summaryCache.has(cacheKey)) {
        summaryCache.set(cacheKey, this.collectSummary(project, period, forceRefresh));
      }
      const [radio, product, direct, seo, ga4, ga4Realtime, metrika, gsc, yandexWm] =
        await (summaryCache?.get(cacheKey) ?? this.collectSummary(project, period, forceRefresh));
      const rendered = renderSummaryReport({
        project,
        period,
        tone,
        radio,
        product,
        direct,
        seo,
        ga4,
        ga4Realtime,
        metrika,
        gsc,
        yandexWm,
      });
      return {
        html: rendered.html,
        replyMarkup: buildSummaryKeyboard(project, {
          period,
          snapshotText: rendered.snapshotText,
          projects,
        }),
      };
    }

    // 2. Radio live / chat / moments
    if (route === 'radio:live' || route === 'radio:chat' || route === 'radio:moments') {
      const tab = route.split(':')[1];
      const radioProject = project.hasRadio ? project : (projects.find((p) => p.hasRadio) || project);
      const radio = await this.collectors.collectRadioStats(radioProject);
      let html;
      if (tab === 'chat') html = renderRadioChatReport({ project: radioProject, radio, tone });
      else if (tab === 'moments') html = renderRadioMomentsReport({ project: radioProject, radio, tone });
      else html = renderRadioLiveReport({ project: radioProject, radio, tone });

      return {
        html,
        replyMarkup: buildRadioKeyboard(radioProject, { tab }),
      };
    }

    // 2b. Product studio / A/B test
    if (route === 'product:status' || route === 'product:ab') {
      const tab = route.split(':')[1];
      const productProject = project.hasProduct ? project : (projects.find((p) => p.hasProduct) || project);
      const product = await this.collectors.collectProductStats(productProject);
      const html = tab === 'ab'
        ? renderProductAbReport({ project: productProject, product, tone })
        : renderProductStatusReport({ project: productProject, product, tone });
      return {
        html,
        replyMarkup: buildProductKeyboard(productProject, { tab, projects }),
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
        const ga4 = await this.collectors.collectGa4Report(project, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderGa4FunnelReport({ project, period, tone, ga4 }),
          replyMarkup: buildTrafficKeyboard(project, { period, tab: 'ga4', projects }),
        };
      }

      if (tab === 'channels') {
        const ga4 = await this.collectors.collectGa4Report(project, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderGa4ChannelsReport({ project, period, ga4 }),
          replyMarkup: buildTrafficKeyboard(project, { period, tab: 'channels', projects }),
        };
      }

      if (tab === 'metrika') {
        const metrika = await this.collectors.collectYandexMetrika(project, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderMetrikaReport({ project, period, metrika }),
          replyMarkup: buildTrafficKeyboard(project, { period, tab: 'metrika', projects }),
        };
      }

      if (tab === 'direct') {
        const direct = await this.collectors.collectYandexDirect(project, period, {
          db: this.db,
          force: forceRefresh,
        });
        return {
          html: renderDirectReport({ project, period, direct, tone }),
          replyMarkup: buildTrafficKeyboard(project, {
            period,
            tab: 'direct',
            projects,
            isOwner: this.isOwner(chatId),
          }),
        };
      }

      const [ga4, ga4Realtime, metrika] = await Promise.all([
        this.collectors.collectGa4Report(project, period, { db: this.db, force: forceRefresh }),
        this.collectors.collectGa4Realtime(project),
        this.collectors.collectYandexMetrika(project, period, { db: this.db, force: forceRefresh }),
      ]);
      return {
        html: renderTrafficOverview({ project, period, tone, ga4, ga4Realtime, metrika }),
        replyMarkup: buildTrafficKeyboard(project, { period, tab: 'overview', projects }),
      };
    }

    // 3b. Yandex Direct campaign management (owner-only)
    if (route === 'direct:manage' || route.startsWith('direct:c:') || route.startsWith('direct:sq:')) {
      if (!this.isOwner(chatId)) {
        return {
          html: '<b>Доступ ограничен</b>\nУправлять кампаниями может только владелец.',
          replyMarkup: buildTrafficKeyboard(project, { period: '7d', tab: 'direct', projects, isOwner: false }),
        };
      }
      const directProject = project.hasDirect ? project : (projects.find((p) => p.hasDirect) || project);
      if (route.startsWith('direct:sq:')) {
        const parts = route.split(':');
        const campaignId = Number(parts[2]);
        const sqRefresh = forceRefresh || parts[3] === 'refresh';
        const data = await this.collectors.collectDirectSearchQueries(directProject, campaignId, '7d', {
          db: this.db,
          force: sqRefresh,
        });
        return {
          html: renderDirectSearchQueriesReport({ project: directProject, campaignId, period: '7d', data }),
          replyMarkup: buildDirectSearchQueriesKeyboard(campaignId),
        };
      }
      const direct = await this.collectors.collectYandexDirect(directProject, '7d', {
        db: this.db,
        force: forceRefresh,
      });
      if (route.startsWith('direct:c:')) {
        const campaignId = Number(route.slice('direct:c:'.length));
        const campaign = direct.campaigns?.find((c) => c.id === campaignId);
        if (campaign) {
          return {
            html: renderDirectCampaignReport({ project: directProject, campaign, account: direct.account }),
            replyMarkup: buildDirectCampaignKeyboard(campaign),
          };
        }
      }
      return {
        html: renderDirectManageReport({ project: directProject, direct }),
        replyMarkup: buildDirectManageKeyboard(directProject, direct.campaigns || []),
      };
    }

    // 4. SEO & Search engines
    if (route === 'seo:overview') {
      const [seo, gsc, yandexWm, bing] = await Promise.all([
        this.collectors.collectSeoHealth(project),
        this.collectors.collectGscReport(project, '28d', { db: this.db, force: forceRefresh }),
        this.collectors.collectYandexWebmaster(project, { db: this.db, force: forceRefresh }),
        this.collectors.collectBingWebmaster(project, { db: this.db, force: forceRefresh }),
      ]);
      const rendered = renderSeoOverviewReport({ project, seo, gsc, yandexWm, bing, tone });
      return {
        html: rendered.html,
        replyMarkup: buildSeoKeyboard(project, {
          tab: 'overview',
          snapshotText: rendered.snapshotText,
          projects,
        }),
      };
    }

    if (route === 'seo:audit') {
      const seo = await this.collectors.collectSeoHealth(project);
      const rendered = renderSeoAuditReport({ project, seo, tone });
      return {
        html: rendered.html,
        replyMarkup: buildSeoKeyboard(project, {
          tab: 'audit',
          snapshotText: rendered.snapshotText,
          projects,
        }),
      };
    }

    if (route === 'seo:gsc') {
      const gsc = await this.collectors.collectGscReport(project, '28d', {
        db: this.db,
        force: forceRefresh,
      });
      return {
        html: renderGscReport({ project, gsc }),
        replyMarkup: buildSeoKeyboard(project, { tab: 'gsc', projects }),
      };
    }

    if (route === 'seo:search_engines') {
      const [yandexWm, bing] = await Promise.all([
        this.collectors.collectYandexWebmaster(project, { db: this.db, force: forceRefresh }),
        this.collectors.collectBingWebmaster(project, { db: this.db, force: forceRefresh }),
      ]);
      return {
        html: renderSearchEnginesReport({ project, yandexWm, bing }),
        replyMarkup: buildSeoKeyboard(project, { tab: 'search_engines', projects }),
      };
    }

    if (route === 'seo:indexnow') return this.buildScreen('seo:overview', chatId);

    // 5. UX: Clarity & PageSpeed
    if (route === 'ux:clarity') {
      const clarity = await this.collectors.collectClarity(project, this.db, {
        force: forceRefresh,
      });
      return {
        html: renderClarityReport({ project, clarity, tone }),
        replyMarkup: buildUxKeyboard(project, { tab: 'clarity', projects }),
      };
    }

    if (route === 'ux:speed') {
      const psi = await this.collectors.collectPageSpeed(project, this.db, {
        force: forceRefresh,
      });
      return {
        html: renderPageSpeedReport({ project, psi, tone }),
        replyMarkup: buildUxKeyboard(project, { tab: 'speed', projects }),
      };
    }

    // 6. Settings & Sources
    if (route === 'settings:sources') {
      return {
        html: renderSourcesReport(project),
        replyMarkup: buildSourcesKeyboard(project, { projects }),
      };
    }

    if (route === 'settings:main') {
      return {
        html: renderSettingsReport({ project, settings, tone }),
        replyMarkup: buildSettingsKeyboard(settings, { projects, activeProjectId: project.id }),
      };
    }

    // Default fallback to summary
    return this.buildScreen('summary:7d', chatId, { forceRefresh });
  }

  async sendDigestForChat(chatId, period = '1d', heading = 'Дайджест', { slot, summaryCache } = {}) {
    if (!this.hasAccess(chatId)) return false;
    let delivery = slot ? this.db.getDigestDelivery(chatId, slot) : null;
    if (!delivery) {
      await this.api.sendChatAction(chatId, 'typing');
      const projects = this.getProjects();
      const blocks = [];
      let lastMarkup = null;
      for (const project of projects) {
        const screen = await this.buildScreen(`summary:${period}`, chatId, { summaryCache, project });
        if (!this.hasAccess(chatId)) return false;
        blocks.push(`<b>🗞 ${escapeHtml(heading)} · ${escapeHtml(project.name)}</b>\n\n${screen.html}`);
        lastMarkup = screen.replyMarkup;
      }
      const text = blocks.join('\n\n──────────\n\n');
      if (!slot) return this.api.sendMessage(chatId, text, { reply_markup: lastMarkup });
      this.db.saveDigestDelivery(chatId, slot, {
        parts: splitTelegramHtml(text), markup: lastMarkup,
      });
      delivery = this.db.getDigestDelivery(chatId, slot);
    }
    for (let i = delivery.nextPart; i < delivery.parts.length; i++) {
      if (!this.hasAccess(chatId)) return false;
      const extra = i === delivery.parts.length - 1 ? { reply_markup: delivery.markup } : {};
      await this.api.sendMessagePart(chatId, delivery.parts[i], extra);
      this.db.advanceDigestDelivery(chatId, slot, i + 1);
    }
    return true;
  }

  async openRouteInNewMessage(chatId, route, { push = true, reset = false, forceRefresh = false } = {}) {
    await this.api.sendChatAction(chatId, 'typing');
    if (reset) this.db.resetNav(chatId, route);
    else if (push) this.db.pushNav(chatId, route);

    const screen = await this.buildScreen(route, chatId, { forceRefresh });
    if (this.hasAccess(chatId)) return this.api.sendMessage(chatId, screen.html, { reply_markup: screen.replyMarkup });
  }

  async handleMessage(message) {
    const chatId = privateChatId(message);
    const rawText = typeof message?.text === 'string' ? message.text.trim() : '';
    if (chatId === null || !rawText) return;
    const [command, recipient] = rawText.split(/\s+/)[0].toLowerCase().split('@');
    if (command.startsWith('/') && recipient !== undefined && (!this.username || recipient !== this.username)) return;
    const allowed = await this.checkAccess(message.from, chatId);
    if (!allowed) return;

    await this.api.setMessageReaction(chatId, message.message_id, '⚡');
    if (!this.hasAccess(chatId)) return;
    const cmd = command;

    if (cmd === '/start') {
      const settings = this.db.getSettings(chatId);
      const projects = this.getProjects();
      const project = this.getActiveProject(chatId);
      this.db.resetNav(chatId, 'summary:7d');
      await this.api.sendMessage(
        chatId,
        renderWelcome({
          tone: settings.tone,
          firstName: message.from.first_name,
          botHandle: this.botHandle,
          project,
          projects,
        }),
        { reply_markup: buildMainReplyKeyboard() }
      );
      await this.openRouteInNewMessage(chatId, 'summary:7d', { reset: true });
      return;
    }

    if (cmd === '/project') {
      await this.openRouteInNewMessage(chatId, 'projects:list');
      return;
    }

    if (cmd === '/report' || rawText === MENU_LABELS.SUMMARY) {
      await this.openRouteInNewMessage(chatId, 'summary:7d', { reset: true });
      return;
    }

    if (cmd === '/live' || rawText === MENU_LABELS.LIVE) {
      const active = this.getActiveProject(chatId);
      const targetRoute = !active.hasRadio && active.hasProduct ? 'product:status' : 'radio:live';
      await this.openRouteInNewMessage(chatId, targetRoute);
      return;
    }

    if (cmd === '/studio') {
      await this.openRouteInNewMessage(chatId, 'product:status');
      return;
    }

    if (cmd === '/direct') {
      await this.openRouteInNewMessage(chatId, 'traffic:direct:7d');
      return;
    }

    if (cmd === '/campaigns') {
      if (!this.isOwner(chatId)) {
        await this.api.sendMessage(chatId, 'Управлять кампаниями может только владелец.');
        return;
      }
      await this.openRouteInNewMessage(chatId, 'direct:manage');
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
      'Используй кнопки внизу или команды: /project, /report, /live, /studio, /traffic, /direct, /campaigns, /seo, /clarity, /speed, /digest, /settings.',
      { reply_markup: buildMainReplyKeyboard() }
    );
  }

  toggleChatSetting(chatId, key, updateRef) {
    return this.db.applyQueuedMutation(updateRef, () => {
      const { [key]: previous } = this.db.getSettings(chatId);
      this.db.updateSettings(chatId, { [key]: previous ? 0 : 1 });
      return previous;
    });
  }

  async handleCallbackQuery(callbackQuery, updateRef) {
    const msg = callbackQuery?.message;
    const chatId = privateChatId(msg, callbackQuery?.from);
    if (chatId === null) return;
    const data = String(callbackQuery.data || '');
    const approval = /^(approve|block):([1-9]\d*)$/.exec(data);
    if (approval) {
      await this.handleApprovalCallback(callbackQuery, approval[1], approval[2]);
      return;
    }
    if (data.startsWith('approve:') || data.startsWith('block:')) {
      await this.api.answerCallbackQuery(callbackQuery.id);
      return;
    }
    if (!this.hasAccess(chatId)) {
      await this.api.answerCallbackQuery(callbackQuery.id, { text: 'Доступ пока не подтверждён.' });
      return;
    }

    if (data === 'msg:hide') {
      await this.api.answerCallbackQuery(callbackQuery.id);
      if (msg) await this.api.deleteMessage(msg.chat.id, msg.message_id);
      return;
    }

    // Project switcher
    if (data.startsWith('project:set:')) {
      const targetId = data.slice('project:set:'.length);
      const target = this.getProjects().find((p) => p.id === targetId);
      if (!target) {
        await this.api.answerCallbackQuery(callbackQuery.id, { text: 'Проект не найден.' });
        return;
      }
      this.db.updateSettings(chatId, { active_project: target.id });
      await this.api.answerCallbackQuery(callbackQuery.id, { text: `Проект: ${target.name}` });
      const stack = this.db.getNavStack(chatId);
      const current = stack[stack.length - 1] || 'summary:7d';
      let nextRoute = current === 'projects:list' ? 'summary:7d' : current;
      if (!target.hasRadio && nextRoute.startsWith('radio:')) {
        nextRoute = target.hasProduct ? 'product:status' : 'summary:7d';
      }
      if (!target.hasProduct && nextRoute.startsWith('product:')) {
        nextRoute = target.hasRadio ? 'radio:live' : 'summary:7d';
      }
      if (!target.yandexMetrikaId && nextRoute.startsWith('traffic:metrika:')) nextRoute = 'traffic:7d';
      if (!target.hasDirect && (nextRoute.startsWith('traffic:direct:') || nextRoute.startsWith('direct:'))) {
        nextRoute = 'traffic:7d';
      }
      await this._renderCallbackRoute(chatId, msg, nextRoute, { push: false });
      return;
    }

    // Settings mutations
    if (data === 'settings:toggle_digest') {
      const wasEnabled = this.toggleChatSetting(chatId, 'digest_enabled', updateRef);
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: wasEnabled ? 'Утренний дайджест выключен' : 'Утренний дайджест включён',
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
      const wasEnabled = this.toggleChatSetting(chatId, 'weekly_enabled', updateRef);
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: wasEnabled ? 'Недельный дайджест выключен' : 'Недельный дайджест включён',
      });
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data === 'settings:toggle_alerts') {
      if (!this.isOwner(chatId)) {
        await this.api.answerCallbackQuery(callbackQuery.id, {
          text: 'Управлять Watchdog может только владелец.', showAlert: true,
        });
        return;
      }
      const wasEnabled = this.toggleChatSetting(chatId, 'alerts_enabled', updateRef);
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: wasEnabled ? 'Watchdog-алерты выключены' : 'Watchdog-алерты включены',
      });
      await this._renderCallbackRoute(chatId, msg, 'settings:main', { push: false });
      return;
    }

    if (data === 'settings:toggle_tone') {
      const nextTone = this.db.applyQueuedMutation(updateRef, () => {
        const tone = this.db.getSettings(chatId).tone === 'business' ? 'live' : 'business';
        this.db.updateSettings(chatId, { tone });
        return tone;
      });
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
      const prevRoute = this.db.applyQueuedMutation(updateRef, () => this.db.popNav(chatId));
      await this._renderCallbackRoute(chatId, msg, prevRoute, { push: false });
      return;
    }

    if (data === 'menu:home' || data === 'home') {
      await this.api.answerCallbackQuery(callbackQuery.id);
      this.db.resetNav(chatId, 'summary:7d');
      await this._renderCallbackRoute(chatId, msg, 'summary:7d', { push: false });
      return;
    }

    if (data === 'seo:indexnow' || data.startsWith('seo:indexnow:')) {
      await this.handleIndexNow(callbackQuery, chatId, data);
      return;
    }

    if (data.startsWith('dm:')) {
      await this.handleDirectControl(callbackQuery, chatId, data, msg);
      return;
    }

    if (data.startsWith('direct:sq:')) {
      const sqRefresh = data.endsWith(':refresh');
      const sqRoute = sqRefresh ? data.slice(0, -':refresh'.length) : data;
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: sqRefresh ? 'Обновляю поисковые запросы…' : 'Загружаю поисковые запросы…',
      });
      await this._renderCallbackRoute(chatId, msg, sqRoute, {
        push: !sqRefresh,
        forceRefresh: sqRefresh,
      });
      return;
    }

    if (data === 'ux:speed' || data === 'ux:speed:refresh') {
      await this.api.answerCallbackQuery(callbackQuery.id, {
        text: 'Замеряю PageSpeed (Mobile + Desktop)…',
      });
      await this._renderCallbackRoute(chatId, msg, 'ux:speed', {
        forceRefresh: data === 'ux:speed:refresh',
      });
      return;
    }

    await this.api.answerCallbackQuery(callbackQuery.id);
    const currentStack = this.db.getNavStack(chatId);
    const isRefresh = currentStack[currentStack.length - 1] === data;
    await this._renderCallbackRoute(chatId, msg, data, {
      push: !isRefresh,
      forceRefresh: isRefresh && data !== 'ux:clarity',
    });
  }

  async _renderCallbackRoute(chatId, msg, route, { push = true, forceRefresh = false } = {}) {
    await this.api.sendChatAction(chatId, 'typing');
    if (push) this.db.pushNav(chatId, route);

    const screen = await this.buildScreen(route, chatId, { forceRefresh });
    if (!this.hasAccess(chatId)) return;
    if (msg?.message_id && splitTelegramHtml(screen.html).length === 1) {
      try {
        await this.api.editMessageText(msg.chat.id, msg.message_id, screen.html, {
          reply_markup: screen.replyMarkup,
        });
        return;
      } catch (error) {
        if (!(error instanceof TelegramError) || error.kind !== 'api' || error.code !== 400) throw error;
      }
    }
    await this.api.sendMessage(chatId, screen.html, { reply_markup: screen.replyMarkup });
  }

  async handleUpdate(update, updateRef) {
    const chatId = this.getUpdateChatId(update);
    if (chatId === null) return;
    if (update.message) {
      await this.handleMessage(update.message);
    } else if (update.callback_query) {
      await this.handleCallbackQuery(update.callback_query, updateRef);
    }
  }
}
