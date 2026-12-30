import { setTimeout as sleep } from 'node:timers/promises';
import { TelegramError } from './telegram.mjs';

const MAX_PENDING = 200;
const MAX_ACTIVE_CHATS = 8;

export async function pollTelegram({ api, botId, bot, db, signal, logger = console, wait = sleep }) {
  const internalStop = new AbortController();
  const pollSignal = signal ? AbortSignal.any([signal, internalStop.signal]) : internalStop.signal;
  const active = new Map();
  let workerFailed = false;
  let backoffMs = 1000;

  function dispatch() {
    if (pollSignal.aborted || active.size >= MAX_ACTIVE_CHATS) return;
    for (const row of db.pendingUpdates(botId, MAX_PENDING)) {
      if (active.has(row.chat_id)) continue;
      const task = Promise.resolve().then(async () => {
        await bot.handleUpdate(JSON.parse(row.payload), { botId, updateId: row.update_id });
        db.finishUpdate(botId, row.update_id);
      }).catch(() => {
        workerFailed = true;
        internalStop.abort();
      }).finally(() => {
        active.delete(row.chat_id);
        try {
          dispatch();
        } catch {
          workerFailed = true;
          internalStop.abort();
        }
      });
      active.set(row.chat_id, task);
      if (active.size >= MAX_ACTIVE_CHATS) break;
    }
  }

  try {
    while (!pollSignal.aborted) {
      dispatch();
      const capacity = MAX_PENDING - db.pendingUpdates(botId, MAX_PENDING).length;
      if (capacity === 0) {
        await Promise.race(active.values());
        continue;
      }
      let updates;
      try {
        updates = await api.getUpdates({
          offset: db.getPollOffset(botId),
          timeout: 25,
          limit: Math.min(capacity, 100),
          signal: pollSignal,
        });
        backoffMs = 1000;
      } catch (error) {
        if (pollSignal.aborted) break;
        if (error instanceof TelegramError && [401, 403, 409].includes(error.code)) throw error;
        const retryAfter = error instanceof TelegramError ? error.retryAfterMs : 0;
        const codeSuffix = error instanceof TelegramError && error.causeCode ? `/${error.causeCode}` : '';
        const reason = error instanceof TelegramError ? `${error.kind}/${error.code}${codeSuffix}` : 'unexpected';
        logger.warn?.(`[seobrat-bot] Polling failed (${reason}), retry scheduled`);
        await wait(Math.max(backoffMs, retryAfter), undefined, { signal: pollSignal }).catch(() => {});
        backoffMs = Math.min(backoffMs * 2, 30_000);
        continue;
      }
      // The next getUpdates confirms the offset only after the inbox and offset commit together.
      db.acceptUpdates(
        botId, updates, (update) => bot.getUpdateChatId(update), (update) => bot.prepareUpdate(update)
      );
    }
  } finally {
    internalStop.abort();
    await Promise.all(active.values());
  }
  if (workerFailed) throw new Error('Telegram inbox worker failed');
}
