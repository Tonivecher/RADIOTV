import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const INVISIBLE_UNICODE_RE = /[\u200B-\u200C\u200E-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const ALLOWED_BUTTON_STYLES = new Set(['primary', 'success', 'danger']);

export function stripInvisibleUnicode(value) {
  return String(value ?? '').toWellFormed().replace(INVISIBLE_UNICODE_RE, '');
}

export function escapeHtml(value) {
  return stripInvisibleUnicode(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const HTML_TOKENS = /<\/?[a-z][\w-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>|&(?:#[0-9]+|#x[0-9a-f]+|[a-z]+);|[^<&]+|[<&]/giu;

function* htmlTokens(html, maxLen) {
  for (const [run] of html.matchAll(HTML_TOKENS)) {
    if (run.startsWith('<') || run.startsWith('&')) {
      yield run;
    } else {
      for (const { segment } of graphemes.segment(run)) {
        if (segment.length <= maxLen) yield segment;
        else yield* segment;
      }
    }
  }
}

function htmlParts(html, maxLen, truncate = false) {
  if (!Number.isSafeInteger(maxLen) || maxLen < 1) throw new RangeError('Invalid Telegram HTML limit');
  const input = stripInvisibleUnicode(html);
  if (input.length <= maxLen) return [input];
  const parts = [];
  const open = [];
  let part = '';
  let hasText = false;
  const closing = () => open.map(({ end }) => end).reverse().join('');
  for (const token of htmlTokens(input, maxLen)) {
    const [, slash, name] = /^<(\/?)([a-z][\w-]*)/i.exec(token) ?? [];
    const end = name ? `</${name.toLowerCase()}>` : '';
    const delta = name ? (slash ? -end.length : end.length) : 0;
    if (part.length + token.length + closing().length + delta > maxLen - Number(truncate)) {
      if (truncate) return [part.trimEnd() + '…' + closing()];
      if (!hasText) throw new Error('Telegram HTML formatting exceeds message limit');
      parts.push(part + closing());
      part = open.map(({ start }) => start).join('');
      hasText = false;
      if (part.length + token.length + closing().length + delta > maxLen) {
        throw new Error('Telegram HTML token exceeds message limit');
      }
    }
    if (!name) hasText = true;
    else if (!slash) open.push({ start: token, end });
    else if (open.at(-1)?.end === end) open.pop();
    part += token;
  }
  if (hasText || !parts.length) parts.push(part);
  return parts;
}

export function truncateHtmlSafe(html, maxLen = 4000) {
  return htmlParts(html, maxLen, true)[0];
}

export function splitTelegramHtml(html, maxLen = 4000) {
  return htmlParts(html, maxLen);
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
  return `${clean.slice(0, Math.max(0, maxLen - 1)).replace(/[\uD800-\uDBFF]$/, '').trimEnd()}…`;
}

function stripStylesFromMarkup(markup) {
  if (!markup) return null;
  let changed = false;
  const clean = { ...markup };
  for (const key of ['inline_keyboard', 'keyboard']) {
    if (!Array.isArray(markup[key])) continue;
    clean[key] = markup[key].map((row) => row.map(({ style, ...button }) => {
      if (style !== undefined) changed = true;
      return button;
    }));
  }
  return changed ? clean : null;
}

function safeNetworkCode(err) {
  const raw = err?.cause?.code || err?.code || '';
  return /^[A-Z0-9_]{2,32}$/i.test(String(raw)) ? String(raw) : '';
}

export class TelegramError extends Error {
  constructor(kind, code = 0, retryAfterMs = 0, causeCode = '') {
    super(`Telegram request failed (${kind}${code ? ` / ${code}` : ''})`);
    this.kind = kind;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    this.causeCode = causeCode;
  }
}

export class TelegramApi {
  constructor(token, { fetchImpl = globalThis.fetch, apiBase = 'https://api.telegram.org', wait = sleep } = {}) {
    this.token = token;
    this.fetch = fetchImpl;
    this.apiBase = apiBase.replace(/\/+$/, '');
    this.wait = wait;
    this.retryAt = 0;
  }

  _url(method) {
    return `${this.apiBase}/bot${this.token}/${method}`;
  }

  async call(method, payload = {}, { timeoutMs = 20_000, multipart = false, signal } = {}) {
    let strippedStyles = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal?.aborted) throw new TelegramError('cancelled');
      const cooldown = Math.max(0, this.retryAt - Date.now());
      if (cooldown > 3000) throw new TelegramError('rate_limit', 429, cooldown);
      if (cooldown) await this.wait(cooldown, undefined, { signal });
      const timeout = AbortSignal.timeout(timeoutMs);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      let res;
      let data;
      let causeCode = '';
      try {
        res = await this.fetch(this._url(method), {
          method: 'POST',
          redirect: 'error',
          signal: requestSignal,
          ...(multipart
            ? { body: payload }
            : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
        });
        data = await res.json().catch(() => null);
      } catch (err) {
        if (signal?.aborted) throw new TelegramError('cancelled');
        causeCode = safeNetworkCode(err);
      }
      if (signal?.aborted) throw new TelegramError('cancelled');
      if (res?.ok && data?.ok === true) return data.result;

      const code = Number.isInteger(data?.error_code) && data.error_code >= 400 && data.error_code < 600
        ? data.error_code : (res?.status || 0);
      if (code === 429) {
        const seconds = Number(data?.parameters?.retry_after);
        const delay = Number.isSafeInteger(seconds) && seconds > 0
          ? Math.min(seconds * 1000, 2_147_483_647) : 1000;
        this.retryAt = Math.max(this.retryAt, Date.now() + delay);
        if (attempt < 2 && delay <= 3000) continue;
        throw new TelegramError('rate_limit', 429, delay);
      }

      const desc = typeof data?.description === 'string' ? data.description : '';
      if (code === 400 && method === 'editMessageText' && /message is not modified/i.test(desc)) return null;
      if (code === 400 && !multipart && !strippedStyles && attempt < 2 &&
          /style|can't parse reply keyboard/i.test(desc)) {
        const markup = stripStylesFromMarkup(payload.reply_markup);
        if (markup) {
          strippedStyles = true;
          payload = { ...payload, reply_markup: markup };
          continue;
        }
      }
      if (method === 'getMe' && attempt < 2 && (!res || code >= 500 || (res.ok && code < 400))) {
        await this.wait(500 * (attempt + 1), undefined, { signal });
        continue;
      }
      throw new TelegramError(
        code === 409 ? 'conflict' : timeout.aborted ? 'timeout' : !res ? 'network' : 'api',
        code,
        0,
        !res ? causeCode : ''
      );
    }
  }

  getMe({ signal } = {}) {
    return this.call('getMe', {}, { signal });
  }

  async getUpdates({ offset = 0, timeout = 30, limit = 100, signal } = {}) {
    const updates = await this.call(
      'getUpdates',
      { offset, timeout, limit, allowed_updates: ['message', 'callback_query'] },
      { timeoutMs: (timeout + 15) * 1000, signal }
    );
    if (!Array.isArray(updates)) throw new TelegramError('invalid_response');
    return updates;
  }

  async sendMessagePart(chatId, text, extra = {}) {
    const result = await this.call('sendMessage', {
      ...extra,
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
    if (!Number.isSafeInteger(result?.message_id) || result.message_id <= 0) {
      throw new TelegramError('invalid_response');
    }
    return result;
  }

  async sendMessage(chatId, text, extra = {}) {
    const { reply_markup, ...options } = extra;
    const parts = splitTelegramHtml(text);
    let result;
    for (const [i, part] of parts.entries()) {
      result = await this.sendMessagePart(chatId, part, {
        ...options,
        ...(i === parts.length - 1 && reply_markup ? { reply_markup } : {}),
      });
    }
    return result;
  }

  editMessageText(chatId, messageId, text, extra = {}) {
    return this.call('editMessageText', {
      ...extra,
      chat_id: chatId,
      message_id: messageId,
      text: truncateHtmlSafe(text),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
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
      if (text) payload.text = stripInvisibleUnicode(text).slice(0, 190).replace(/[\uD800-\uDBFF]$/, '');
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

  setMyCommands(commands, signal) {
    return this.call('setMyCommands', { commands }, { signal });
  }

  setChatMenuButton(menuButton = { type: 'commands' }, signal) {
    return this.call('setChatMenuButton', { menu_button: menuButton }, { signal });
  }

  setMyDescription(description, signal) {
    return this.call('setMyDescription', { description }, { signal });
  }

  setMyShortDescription(shortDescription, signal) {
    return this.call('setMyShortDescription', { short_description: shortDescription });
  }

  async setMyProfilePhoto(pngFilePath, signal) {
    const buffer = fs.readFileSync(pngFilePath);
    const form = new FormData();
    form.append('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
    form.append('avatar', new Blob([buffer], { type: 'image/png' }), 'avatar.png');
    return this.call('setMyProfilePhoto', form, { multipart: true, timeoutMs: 30_000, signal });
  }
}

export const BOT_COMMANDS = [
  { command: 'start', description: 'Главное меню и пульт управления' },
  { command: 'project', description: 'Выбрать активный проект' },
  { command: 'report', description: 'Главная сводка по проекту и SEO' },
  { command: 'live', description: 'Живой эфир / статус студии' },
  { command: 'studio', description: 'Статус студии, очередь и A/B-тест' },
  { command: 'traffic', description: 'Трафик, цели GA4, Метрики и Директа' },
  { command: 'direct', description: 'Яндекс Директ: баланс, кампании, CPA' },
  { command: 'campaigns', description: 'Управление кампаниями Директа' },
  { command: 'seo', description: 'Технический SEO-аудит и поиск' },
  { command: 'clarity', description: 'Поведение пользователей (Clarity)' },
  { command: 'speed', description: 'Скорость сайта (PageSpeed)' },
  { command: 'digest', description: 'Сформировать дайджест сейчас' },
  { command: 'settings', description: 'Расписание, тон и источники' },
];

export async function setupBotProfile(api, avatarPath, logger = console, signal, { projects = [] } = {}) {
  const results = {
    commands: false,
    menuButton: false,
    description: false,
    shortDescription: false,
    avatar: false,
  };

  const projectNames = projects.map((p) => p?.name).filter(Boolean);
  const projectList = projectNames.length > 0 ? projectNames.join(', ') : 'подключённых проектов';

  try {
    await api.setMyCommands(BOT_COMMANDS, signal);
    results.commands = true;
  } catch {
    logger.warn?.('[setup] setMyCommands failed:');
  }

  try {
    await api.setChatMenuButton({ type: 'commands' }, signal);
    results.menuButton = true;
  } catch {
    logger.warn?.('[setup] setChatMenuButton failed:');
  }

  try {
    await api.setMyDescription(
      `Командный центр SEO и аналитики для ${projectList}. ` +
        'Трафик из GA4 и Яндекс Метрики, поиск Google/Яндекс/Bing, Clarity, скорость PageSpeed, ' +
        'автодайджесты и круглосуточный мониторинг сайтов.', signal
    );
    results.description = true;
  } catch {
    logger.warn?.('[setup] setMyDescription failed:');
  }

  try {
    await api.setMyShortDescription(
      'SEO, аналитика и мониторинг проектов 24/7', signal
    );
    results.shortDescription = true;
  } catch {
    logger.warn?.('[setup] setMyShortDescription failed:');
  }

  if (avatarPath && fs.existsSync(avatarPath)) {
    try {
      await api.setMyProfilePhoto(avatarPath, signal);
      results.avatar = true;
    } catch {
      logger.warn?.('[setup] setMyProfilePhoto skipped:');
    }
  }

  return results;
}
