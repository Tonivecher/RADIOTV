import { loadConfig } from './config.mjs';
import { BotDatabase } from './db.mjs';
import { TelegramApi, TelegramError, setupBotProfile } from './telegram.mjs';
import { SeoBratBot } from './bot.mjs';
import { BotScheduler } from './scheduler.mjs';
import { pollTelegram } from './polling.mjs';

async function main() {
  let config;
  try {
    config = loadConfig(process.env, { requireToken: true });
  } catch (error) {
    const key = /^(OWNER_IDS|TELEGRAM_BOT_TOKEN|SITE_URL|RADIO_API_BASE|PROJECTS_CONFIG_PATH)\b/.exec(error.message)?.[1];
    console.error(key
      ? '[seobrat-bot] Invalid or missing ' + key
      : '[seobrat-bot] Invalid configuration');
    process.exitCode = 1;
    return;
  }
  const stop = new AbortController();
  let scheduler;
  const shutdown = () => {
    stop.abort();
    void scheduler?.stop();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  let db;
  try {
    db = new BotDatabase(config.botDbPath);
    const api = new TelegramApi(config.telegramBotToken);
    const me = await api.getMe({ signal: stop.signal });
    if (stop.signal.aborted) return;
    if (!Number.isSafeInteger(me?.id) || me.id <= 0 || !me?.username) {
      throw new Error('Invalid Telegram bot profile');
    }
    const bot = new SeoBratBot({ config, db, api, username: me.username });
    scheduler = new BotScheduler({
      config,
      db,
      api,
      sendDigestForChat: (...args) => bot.sendDigestForChat(...args),
    });
    const profileKey = `telegram-profile:${me.id}`;
    if (config.setupTelegramProfile && db.getState(profileKey) !== '1') {
      const results = await setupBotProfile(api, config.avatarPath, console, stop.signal, {
        projects: config.projects,
      });
      if (Object.values(results).every(Boolean)) db.setState(profileKey, '1');
    }
    if (stop.signal.aborted) return;
    console.log('[seobrat-bot] Started');
    scheduler.start();
    await pollTelegram({ api, botId: me.id, bot, db, signal: stop.signal });
  } catch (error) {
    if (stop.signal.aborted) return;
    const message = error instanceof TelegramError && error.code === 409
      ? 'Telegram polling conflict (409). Check for a second instance or webhook.'
      : 'Startup or runtime failed';
    console.error(`[seobrat-bot] ${message}`);
    process.exitCode = 1;
  } finally {
    await scheduler?.stop();
    db?.close();
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
  }
}

main().catch(() => {
  console.error('[seobrat-bot] Shutdown failed');
  process.exitCode = 1;
});
