import { loadConfig } from './config.mjs';
import { BotDatabase } from './db.mjs';
import { TelegramApi, setupBotProfile } from './telegram.mjs';
import { SeoBratBot } from './bot.mjs';
import { BotScheduler } from './scheduler.mjs';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const config = loadConfig(process.env, { requireToken: true });
  const db = new BotDatabase(config.botDbPath);
  const api = new TelegramApi(config.telegramBotToken);
  const bot = new SeoBratBot({ config, db, api });
  const scheduler = new BotScheduler({
    config,
    db,
    api,
    sendDigestForChat: (chatId, period, heading) =>
      bot.sendDigestForChat(chatId, period, heading),
  });

  const me = await api.getMe();
  console.log(`[seobrat-bot] Started as @${me.username} (id=${me.id})`);

  const profileStatus = await setupBotProfile(api, config.avatarPath);
  console.log('[seobrat-bot] Native profile setup:', JSON.stringify(profileStatus));

  scheduler.start();

  let running = true;
  let offset = 0;
  let backoffMs = 1000;

  const shutdown = (signal) => {
    if (!running) return;
    running = false;
    console.log(`[seobrat-bot] Shutting down (${signal})…`);
    scheduler.stop();
    try {
      db.close();
    } catch {
      // ignore
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  while (running) {
    try {
      const updates = await api.getUpdates({ offset, timeout: 25 });
      backoffMs = 1000;

      for (const update of updates) {
        offset = Math.max(offset, Number(update.update_id) + 1);
        try {
          await bot.handleUpdate(update);
        } catch (err) {
          console.error('[seobrat-bot] Update handler error:', err);
        }
      }
    } catch (err) {
      if (!running) break;
      console.error(`[seobrat-bot] Polling error: ${err.message} (retry in ${backoffMs}ms)`);
      await sleep(backoffMs);
      backoffMs = Math.min(backoffMs * 2, 30_000);
    }
  }
}

main().catch((err) => {
  console.error('[seobrat-bot] Fatal startup error:', err);
  process.exit(1);
});
