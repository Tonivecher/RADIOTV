import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MAX_NAV_STACK = 25;
const OFFSET_RESET_MS = 6 * 24 * 60 * 60 * 1000;

function userIdNumber(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid Telegram user ID');
  return id;
}

export class BotDatabase {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.closeSync(fs.openSync(dbPath, 'a', 0o600));
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS bot_users (
        user_id INTEGER PRIMARY KEY,
        username TEXT,
        first_name TEXT,
        role TEXT NOT NULL,
        notified INTEGER DEFAULT 0,
        created_at INTEGER,
        updated_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS bot_users_role ON bot_users(role, user_id);

      CREATE TABLE IF NOT EXISTS bot_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS telegram_poll (
        bot_id INTEGER PRIMARY KEY,
        next_offset INTEGER NOT NULL,
        received_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS telegram_inbox (
        bot_id INTEGER NOT NULL,
        update_id INTEGER NOT NULL,
        chat_id INTEGER NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (bot_id, update_id)
      );

      CREATE TABLE IF NOT EXISTS telegram_mutations (
        bot_id INTEGER NOT NULL,
        update_id INTEGER NOT NULL,
        result TEXT NOT NULL,
        PRIMARY KEY (bot_id, update_id),
        FOREIGN KEY (bot_id, update_id) REFERENCES telegram_inbox(bot_id, update_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS digest_delivery (
        chat_id INTEGER NOT NULL,
        slot TEXT NOT NULL,
        payload TEXT NOT NULL,
        next_part INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (chat_id, slot)
      );

      CREATE TABLE IF NOT EXISTS chat_settings (
        chat_id INTEGER PRIMARY KEY,
        tone TEXT DEFAULT 'live',
        digest_enabled INTEGER DEFAULT 1,
        digest_hour_msk INTEGER DEFAULT 9,
        digest_minute_msk INTEGER DEFAULT 30,
        weekly_enabled INTEGER DEFAULT 1,
        alerts_enabled INTEGER DEFAULT 1,
        last_digest_date TEXT DEFAULT '',
        last_weekly_key TEXT DEFAULT '',
        active_project TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS nav_stack (
        chat_id INTEGER PRIMARY KEY,
        stack_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS api_cache (
        cache_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        ttl_sec INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS watchdog_state (
        check_key TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        detail TEXT DEFAULT '',
        last_alert_at INTEGER DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);

    const cols = this.db.prepare('PRAGMA table_info(chat_settings)').all();
    if (!cols.some((c) => c.name === 'active_project')) {
      this.db.exec("ALTER TABLE chat_settings ADD COLUMN active_project TEXT DEFAULT ''");
    }
  }

  close() {
    this.db.close();
  }

  getState(key) {
    return this.db.prepare('SELECT value FROM bot_state WHERE key = ?').get(key)?.value ?? null;
  }

  setState(key, value) {
    this.db.prepare(`INSERT INTO bot_state (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, String(value));
  }

  claimCooldown(key, now, duration) {
    const { changes } = this.db.prepare(`INSERT INTO bot_state (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
      WHERE CAST(bot_state.value AS INTEGER) <= ?`).run(key, String(now + duration), now);
    return changes === 1;
  }

  getPollOffset(botId, now = Date.now()) {
    const row = this.db.prepare('SELECT * FROM telegram_poll WHERE bot_id = ?').get(botId);
    return row && now - row.received_at < OFFSET_RESET_MS ? row.next_offset : 0;
  }

  acceptUpdates(botId, updates, chatIdForUpdate, prepareUpdate, now = Date.now()) {
    if (!updates.length) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const currentOffset = this.getPollOffset(botId, now);
      let offset = currentOffset;
      const enqueue = this.db.prepare(`INSERT OR IGNORE INTO telegram_inbox
        (bot_id, update_id, chat_id, payload) VALUES (?, ?, ?, ?)`);
      for (const update of updates) {
        const id = update?.update_id;
        if (!Number.isSafeInteger(id) || id < 0 || id === Number.MAX_SAFE_INTEGER) {
          throw new Error('Invalid Telegram update ID');
        }
        if (id < currentOffset) continue;
        const chatId = chatIdForUpdate(update);
        if (chatId !== null) enqueue.run(botId, id, chatId, JSON.stringify(prepareUpdate(update)));
        offset = Math.max(offset, id + 1);
      }
      if (offset > currentOffset) {
        this.db.prepare(`INSERT INTO telegram_poll (bot_id, next_offset, received_at) VALUES (?, ?, ?)
          ON CONFLICT(bot_id) DO UPDATE SET next_offset = excluded.next_offset,
          received_at = excluded.received_at`).run(botId, offset, now);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  pendingUpdates(botId, limit) {
    return this.db.prepare(`SELECT update_id, chat_id, payload FROM telegram_inbox
      WHERE bot_id = ? ORDER BY update_id LIMIT ?`).all(botId, limit);
  }

  finishUpdate(botId, updateId) {
    this.db.prepare('DELETE FROM telegram_inbox WHERE bot_id = ? AND update_id = ?').run(botId, updateId);
  }

  applyQueuedMutation(ref, mutate) {
    if (!ref) return mutate();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT result FROM telegram_mutations WHERE bot_id = ? AND update_id = ?')
        .get(ref.botId, ref.updateId);
      const result = row ? JSON.parse(row.result) : mutate();
      if (!row) {
        this.db.prepare('INSERT INTO telegram_mutations VALUES (?, ?, ?)')
          .run(ref.botId, ref.updateId, JSON.stringify(result));
      }
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getDigestDelivery(chatId, slot) {
    const row = this.db.prepare(`SELECT payload, next_part FROM digest_delivery
      WHERE chat_id = ? AND slot = ?`).get(chatId, slot);
    return row ? { ...JSON.parse(row.payload), nextPart: row.next_part } : null;
  }

  saveDigestDelivery(chatId, slot, payload) {
    this.db.prepare(`INSERT OR IGNORE INTO digest_delivery (chat_id, slot, payload)
      VALUES (?, ?, ?)`).run(chatId, slot, JSON.stringify(payload));
  }

  advanceDigestDelivery(chatId, slot, nextPart) {
    this.db.prepare(`UPDATE digest_delivery SET next_part = ? WHERE chat_id = ? AND slot = ?`)
      .run(nextPart, chatId, slot);
  }

  pruneExpiredData(day, week, now = Date.now()) {
    this.db.prepare(`DELETE FROM api_cache WHERE fetched_at + 1000 * ttl_sec < ?`)
      .run(now - 7 * 86400_000);
    this.db.prepare('DELETE FROM digest_delivery WHERE slot NOT IN (?, ?)').run(day, week);
  }

  // --- Users & Approval Workflow ---

  getUser(userId) {
    return this.db
      .prepare('SELECT * FROM bot_users WHERE user_id = ?')
      .get(Number(userId)) || null;
  }

  listUsers() {
    return this.db
      .prepare('SELECT * FROM bot_users ORDER BY updated_at DESC, created_at DESC')
      .all();
  }

  listApprovedUserIds() {
    return this.db.prepare("SELECT user_id FROM bot_users WHERE role = 'approved'")
      .all().map(({ user_id }) => user_id);
  }

  upsertUser({ userId, username = '', firstName = '', role, notified = 0 }) {
    const now = Date.now();
    const uid = userIdNumber(userId);
    const existing = this.getUser(uid);
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO bot_users (user_id, username, first_name, role, notified, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(uid, username || '', firstName || '', role, notified ? 1 : 0, now, now);
    } else {
      this.db
        .prepare(
          `UPDATE bot_users
           SET username = ?, first_name = ?, role = ?, notified = ?, updated_at = ?
           WHERE user_id = ?`
        )
        .run(
          username || existing.username || '',
          firstName || existing.first_name || '',
          role || existing.role,
          notified ? 1 : 0,
          now,
          uid
        );
    }
    return this.getUser(uid);
  }

  setUserRole(userId, role) {
    const now = Date.now();
    const uid = userIdNumber(userId);
    const existing = this.getUser(uid);
    if (!existing) {
      return this.upsertUser({ userId: uid, role, notified: 1 });
    }
    this.db
      .prepare('UPDATE bot_users SET role = ?, updated_at = ? WHERE user_id = ?')
      .run(role, now, uid);
    return this.getUser(uid);
  }

  markUserNotified(userId) {
    this.db
      .prepare('UPDATE bot_users SET notified = 1, updated_at = ? WHERE user_id = ?')
      .run(Date.now(), Number(userId));
  }

  // --- Chat Settings ---

  getSettings(chatId) {
    const cid = Number(chatId);
    let row = this.db
      .prepare('SELECT * FROM chat_settings WHERE chat_id = ?')
      .get(cid);
    if (!row) {
      this.db
        .prepare('INSERT OR IGNORE INTO chat_settings (chat_id) VALUES (?)')
        .run(cid);
      row = this.db
        .prepare('SELECT * FROM chat_settings WHERE chat_id = ?')
        .get(cid);
    }
    return row;
  }

  updateSettings(chatId, patch) {
    const current = this.getSettings(chatId);
    const allowed = [
      'tone',
      'digest_enabled',
      'digest_hour_msk',
      'digest_minute_msk',
      'weekly_enabled',
      'alerts_enabled',
      'last_digest_date',
      'last_weekly_key',
      'active_project',
    ];
    const next = { ...current };
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        next[key] = patch[key];
      }
    }
    this.db
      .prepare(
        `UPDATE chat_settings
         SET tone = ?,
             digest_enabled = ?,
             digest_hour_msk = ?,
             digest_minute_msk = ?,
             weekly_enabled = ?,
             alerts_enabled = ?,
             last_digest_date = ?,
             last_weekly_key = ?,
             active_project = ?
         WHERE chat_id = ?`
      )
      .run(
        next.tone,
        next.digest_enabled ? 1 : 0,
        Number(next.digest_hour_msk),
        Number(next.digest_minute_msk),
        next.weekly_enabled ? 1 : 0,
        next.alerts_enabled ? 1 : 0,
        String(next.last_digest_date || ''),
        String(next.last_weekly_key || ''),
        String(next.active_project || ''),
        Number(chatId)
      );
    return this.getSettings(chatId);
  }

  listAllSettings() {
    return this.db.prepare('SELECT * FROM chat_settings').all();
  }

  // --- Navigation Stack ---

  getNavStack(chatId) {
    const row = this.db
      .prepare('SELECT stack_json FROM nav_stack WHERE chat_id = ?')
      .get(Number(chatId));
    if (!row) return [];
    try {
      const parsed = JSON.parse(row.stack_json);
      return Array.isArray(parsed) ? parsed.filter((route) => route !== 'seo:indexnow') : [];
    } catch {
      return [];
    }
  }

  _saveNavStack(chatId, stack) {
    const trimmed = stack.slice(-MAX_NAV_STACK);
    this.db
      .prepare(
        `INSERT INTO nav_stack (chat_id, stack_json) VALUES (?, ?)
         ON CONFLICT(chat_id) DO UPDATE SET stack_json = excluded.stack_json`
      )
      .run(Number(chatId), JSON.stringify(trimmed));
    return trimmed;
  }

  pushNav(chatId, route) {
    const stack = this.getNavStack(chatId);
    if (stack[stack.length - 1] !== route) {
      stack.push(route);
    }
    return this._saveNavStack(chatId, stack);
  }

  popNav(chatId) {
    const stack = this.getNavStack(chatId);
    if (stack.length > 0) {
      stack.pop();
    }
    const nextStack = this._saveNavStack(chatId, stack);
    return nextStack[nextStack.length - 1] || 'summary:7d';
  }

  resetNav(chatId, initialRoute = 'summary:7d') {
    return this._saveNavStack(chatId, initialRoute ? [initialRoute] : []);
  }

  // --- API Cache ---

  getCache(cacheKey, nowMs = Date.now()) {
    const row = this.db
      .prepare('SELECT payload_json, fetched_at, ttl_sec FROM api_cache WHERE cache_key = ?')
      .get(String(cacheKey));
    if (!row) return null;
    const ageSec = (nowMs - Number(row.fetched_at)) / 1000;
    if (ageSec > Number(row.ttl_sec)) {
      return null;
    }
    try {
      return {
        data: JSON.parse(row.payload_json),
        fetchedAt: Number(row.fetched_at),
        ageSec: Math.max(0, Math.round(ageSec)),
      };
    } catch {
      return null;
    }
  }

  getStaleCache(cacheKey) {
    const row = this.db
      .prepare('SELECT payload_json, fetched_at, ttl_sec FROM api_cache WHERE cache_key = ?')
      .get(String(cacheKey));
    if (!row) return null;
    try {
      return {
        data: JSON.parse(row.payload_json),
        fetchedAt: Number(row.fetched_at),
        stale: true,
      };
    } catch {
      return null;
    }
  }

  setCache(cacheKey, payload, ttlSec, nowMs = Date.now()) {
    this.db
      .prepare(
        `INSERT INTO api_cache (cache_key, payload_json, fetched_at, ttl_sec)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           fetched_at = excluded.fetched_at,
           ttl_sec = excluded.ttl_sec`
      )
      .run(String(cacheKey), JSON.stringify(payload), nowMs, Number(ttlSec));
  }

  deleteCacheByPrefix(prefix) {
    const escaped = String(prefix || '').replace(/[\\%_]/g, '\\$&');
    this.db
      .prepare("DELETE FROM api_cache WHERE cache_key LIKE ? ESCAPE '\\'")
      .run(`${escaped}%`);
  }

  // --- Watchdog State ---

  getWatchdogState(checkKey) {
    return (
      this.db
        .prepare('SELECT * FROM watchdog_state WHERE check_key = ?')
        .get(String(checkKey)) || null
    );
  }

  setWatchdogState({ checkKey, status, detail = '', lastAlertAt = 0, updatedAt = Date.now() }) {
    this.db
      .prepare(
        `INSERT INTO watchdog_state (check_key, status, detail, last_alert_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(check_key) DO UPDATE SET
           status = excluded.status,
           detail = excluded.detail,
           last_alert_at = excluded.last_alert_at,
           updated_at = excluded.updated_at`
      )
      .run(String(checkKey), String(status), String(detail), Number(lastAlertAt), Number(updatedAt));
    return this.getWatchdogState(checkKey);
  }
}
