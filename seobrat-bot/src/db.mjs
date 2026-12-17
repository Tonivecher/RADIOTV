import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MAX_NAV_STACK = 25;

export class BotDatabase {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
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

      CREATE TABLE IF NOT EXISTS chat_settings (
        chat_id INTEGER PRIMARY KEY,
        tone TEXT DEFAULT 'live',
        digest_enabled INTEGER DEFAULT 1,
        digest_hour_msk INTEGER DEFAULT 9,
        digest_minute_msk INTEGER DEFAULT 30,
        weekly_enabled INTEGER DEFAULT 1,
        alerts_enabled INTEGER DEFAULT 1,
        last_digest_date TEXT DEFAULT '',
        last_weekly_key TEXT DEFAULT ''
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
  }

  close() {
    this.db.close();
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

  upsertUser({ userId, username = '', firstName = '', role, notified = 0 }) {
    const now = Date.now();
    const uid = Number(userId);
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
    const uid = Number(userId);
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
             last_weekly_key = ?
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
      return Array.isArray(parsed) ? parsed : [];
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
