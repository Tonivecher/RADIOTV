import fs from 'node:fs';

const INVISIBLE_UNICODE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const ALLOWED_BUTTON_STYLES = new Set(['primary', 'success', 'danger']);

export function stripInvisibleUnicode(value) {
  return String(value ?? '').replace(INVISIBLE_UNICODE_RE, '');
}

export function escapeHtml(value) {
  return stripInvisibleUnicode(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Truncates Telegram HTML safely without leaving dangling tags or broken entities.
 */
export function truncateHtmlSafe(html, maxLen = 4000) {
  const input = stripInvisibleUnicode(html);
  if (input.length <= maxLen) return input;

  const limit = Math.max(32, maxLen - 24);
  const openTags = [];
  let out = '';
  let i = 0;

  while (i < input.length && out.length < limit) {
    const ch = input[i];
    if (ch === '<') {
      const endIdx = input.indexOf('>', i);
      if (endIdx === -1) break;
      const tagToken = input.slice(i, endIdx + 1);
      if (out.length + tagToken.length > limit) break;

      const match = /^<(\/?)([a-z0-9]+)\b[^>]*>$/i.exec(tagToken);
      if (match) {
        const isClosing = match[1] === '/';
        const tagName = match[2].toLowerCase();
        if (!isClosing && !tagToken.endsWith('/>')) {
          openTags.push(tagName);
        } else if (isClosing) {
          const idx = openTags.lastIndexOf(tagName);
          if (idx !== -1) openTags.splice(idx, 1);
        }
      }
      out += tagToken;
      i = endIdx + 1;
      continue;
    }

    if (ch === '&') {
      const semi = input.indexOf(';', i);
      if (semi !== -1 && semi - i <= 10) {
        const entity = input.slice(i, semi + 1);
        if (out.length + entity.length > limit) break;
        out += entity;
        i = semi + 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  out = out.trimEnd() + '…';
  while (openTags.length > 0) {
    out += `</${openTags.pop()}>`;
  }
  return out;
}

/**
 * Builds an inline button with optional Telegram Bot API 9.4 colored style.
 * Omit style (or pass null/undefined) for neutral dark button.
 */
export function inlineButton(text, { callbackData, url, copyText, style } = {}) {
  const btn = { text: String(text) };
  if (callbackData) btn.callback_data = String(callbackData);
  if (url) btn.url = String(url);
  if (copyText) btn.copy_text = { text: String(copyText) };
  if (style && ALLOWED_BUTTON_STYLES.has(style)) {
    btn.style = style;
  }
  return btn;
}

/**
 * Builds a persistent ReplyKeyboardButton with optional Bot API 9.4 colored style.
 */
export function replyButton(text, style = null) {
  const btn = { text: String(text) };
  if (style && ALLOWED_BUTTON_STYLES.has(style)) {
    btn.style = style;
  }
  return btn;
}

/**
 * Enforces Telegram CopyTextButton invariant: 0 < text.length <= 256.
 * Returns null if text is empty or exceeds 256 characters.
 */
export function copyTextButton(label, text, style = null) {
  const clean = stripInvisibleUnicode(text).trim();
  if (clean.length === 0 || clean.length > 256) {
    return null;
  }
  return inlineButton(label, { copyText: clean, style });
}

/**
 * Safely trims text to fit Telegram CopyTextButton 256-char limit.
 */
export function makeCopyableSnapshot(text, maxLen = 256) {
  const clean = stripInvisibleUnicode(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function stripStylesFromMarkup(replyMarkup) {
  if (!replyMarkup || typeof replyMarkup !== 'object') return replyMarkup;
  const clone = JSON.parse(JSON.stringify(replyMarkup));
  const cleanRows = (rows) =>
    rows
      .map((row) =>
        row.map((btn) => {
          const next = { ...btn };
          delete next.style;
          return next;
        })
      )
      .filter((row) => row.length > 0);

  if (Array.isArray(clone.inline_keyboard)) {
    clone.inline_keyboard = cleanRows(clone.inline_keyboard);
  }
  if (Array.isArray(clone.keyboard)) {
    clone.keyboard = cleanRows(clone.keyboard);
  }
  return clone;
}

export class TelegramApi {
  constructor(token, { fetchImpl = globalThis.fetch, apiBase = 'https://api.telegram.org' } = {}) {
    this.token = token;
    this.fetch = fetchImpl;
    this.apiBase = apiBase.replace(/\/+$/, '');
  }

  _url(method) {
    return `${this.apiBase}/bot${this.token}/${method}`;
  }

  async call(method, payload = {}, { timeoutMs = 20_000, multipart = false } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const options = {
        method: 'POST',
        signal: controller.signal,
      };
      if (multipart) {
        options.body = payload;
      } else {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(payload);
      }

      const res = await this.fetch(this._url(method), options);
      const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));

      if (!data.ok) {
        const desc = String(data.description || `HTTP ${res.status}`);
        // Graceful fallback if Telegram rejects optional style field
        if (
          !multipart &&
          payload?.reply_markup &&
          /style|BUTTON_STYLE|can't parse reply keyboard/i.test(desc)
        ) {
          const fallbackPayload = {
            ...payload,
            reply_markup: stripStylesFromMarkup(payload.reply_markup),
          };
          return await this.call(method, fallbackPayload, { timeoutMs, multipart: false });
        }

        const err = new Error(`Telegram API ${method} failed: ${desc}`);
        err.code = data.error_code || res.status;
        err.description = desc;
        throw err;
      }
      return data.result;
    } finally {
      clearTimeout(timer);
    }
  }

  getMe() {
    return this.call('getMe', {});
  }

  getUpdates({ offset = 0, timeout = 30, allowedUpdates = ['message', 'callback_query'] } = {}) {
    return this.call(
      'getUpdates',
      { offset, timeout, allowed_updates: allowedUpdates },
      { timeoutMs: (timeout + 15) * 1000 }
    );
  }

  sendMessage(chatId, text, extra = {}) {
    const safeText = truncateHtmlSafe(text, 4000);
    return this.call('sendMessage', {
      chat_id: chatId,
      text: safeText,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...extra,
    });
  }

  async editMessageText(chatId, messageId, text, extra = {}) {
    const safeText = truncateHtmlSafe(text, 4000);
    try {
      return await this.call('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: safeText,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...extra,
      });
    } catch (err) {
      if (/message is not modified/i.test(String(err.description || err.message))) {
        return null;
      }
      throw err;
    }
  }

  async deleteMessage(chatId, messageId) {
    try {
      return await this.call('deleteMessage', {
        chat_id: chatId,
        message_id: messageId,
      });
    } catch {
      return false;
    }
  }

  async answerCallbackQuery(callbackQueryId, { text, showAlert = false } = {}) {
    try {
      const payload = { callback_query_id: callbackQueryId };
      if (text) payload.text = String(text).slice(0, 190);
      if (showAlert) payload.show_alert = true;
      return await this.call('answerCallbackQuery', payload);
    } catch {
      return false;
    }
  }

  async sendChatAction(chatId, action = 'typing') {
    try {
      return await this.call('sendChatAction', { chat_id: chatId, action }, { timeoutMs: 8000 });
    } catch {
      return false;
    }
  }

  async setMessageReaction(chatId, messageId, emoji = '⚡') {
    if (!chatId || !messageId) return false;
    try {
      return await this.call(
        'setMessageReaction',
        {
          chat_id: chatId,
          message_id: messageId,
          reaction: [{ type: 'emoji', emoji }],
          is_big: false,
        },
        { timeoutMs: 8000 }
      );
    } catch {
      return false;
    }
  }

  setMyCommands(commands) {
    return this.call('setMyCommands', { commands });
  }

  setChatMenuButton(menuButton = { type: 'commands' }) {
    return this.call('setChatMenuButton', { menu_button: menuButton });
  }

  setMyDescription(description) {
    return this.call('setMyDescription', { description });
  }

  setMyShortDescription(shortDescription) {
    return this.call('setMyShortDescription', { short_description: shortDescription });
  }

  async setMyProfilePhoto(pngFilePath) {
    const buffer = fs.readFileSync(pngFilePath);
    const form = new FormData();
    form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
    form.append('avatar', new Blob([buffer], { type: 'image/png' }), 'avatar.png');
    return this.call('setMyProfilePhoto', form, { multipart: true, timeoutMs: 30_000 });
  }
}

export const BOT_COMMANDS = [
  { command: 'start', description: 'Главное меню и пульт управления' },
  { command: 'report', description: 'Главная сводка по радио и SEO' },
  { command: 'live', description: 'Живой эфир, каналы, чат и моменты' },
  { command: 'traffic', description: 'Трафик, цели GA4 и Метрики' },
  { command: 'seo', description: 'Технический SEO-аудит и поиск' },
  { command: 'clarity', description: 'Поведение слушателей (Clarity)' },
  { command: 'speed', description: 'Скорость сайта (PageSpeed)' },
  { command: 'digest', description: 'Сформировать дайджест сейчас' },
  { command: 'settings', description: 'Расписание, тон и источники' },
];

export async function setupBotProfile(api, avatarPath, logger = console) {
  const results = {
    commands: false,
    menuButton: false,
    description: false,
    shortDescription: false,
    avatar: false,
  };

  try {
    await api.setMyCommands(BOT_COMMANDS);
    results.commands = true;
  } catch (err) {
    logger.warn?.('[setup] setMyCommands failed:', err.message);
  }

  try {
    await api.setChatMenuButton({ type: 'commands' });
    results.menuButton = true;
  } catch (err) {
    logger.warn?.('[setup] setChatMenuButton failed:', err.message);
  }

  try {
    await api.setMyDescription(
      'Командный центр SEO и аналитики для ToniVecherRadio (radio.tonivecher.online). ' +
        'Живой эфир, трафик из GA4 и Яндекс Метрики, поиск Google/Яндекс/Bing, Clarity, скорость PageSpeed, ' +
        'автодайджесты и круглосуточный мониторинг сайта.'
    );
    results.description = true;
  } catch (err) {
    logger.warn?.('[setup] setMyDescription failed:', err.message);
  }

  try {
    await api.setMyShortDescription(
      'SEO, аналитика и мониторинг ToniVecherRadio 24/7'
    );
    results.shortDescription = true;
  } catch (err) {
    logger.warn?.('[setup] setMyShortDescription failed:', err.message);
  }

  if (avatarPath && fs.existsSync(avatarPath)) {
    try {
      await api.setMyProfilePhoto(avatarPath);
      results.avatar = true;
    } catch (err) {
      logger.warn?.('[setup] setMyProfilePhoto skipped:', err.message);
    }
  }

  return results;
}
