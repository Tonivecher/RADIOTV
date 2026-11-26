# RADIOTV: Архитектурная спецификация (Этап G0)

Документ фиксирует целевую архитектуру `RADIOTV` при переходе от однопространственного веб-радио к аудио-станции из 3 пространств (`Эфир`, `Фокус & Сон`, `Детям`) с промышленной базой `core.sqlite`, серверной матрицей прав и разделённым аудио-графом. Правки кода начинаются только после согласования этого документа (переход `G0 -> G1`).

---

## 1. Аудит текущего состояния репозитория

Аудит проведён по фактическим файлам `/Users/hozain/RADIOTV` на базе Node `v26.5.0` и встроенного `node:sqlite` (SQLite `3.54.1`, поддержка `STRICT`, `VACUUM INTO`, `RETURNING`).

| Слой | Текущие файлы | Фактическое состояние и ограничения |
| :--- | :--- | :--- |
| База данных | `server/db.mjs`, `server/radiotv.sqlite` | `PRAGMA synchronous = NORMAL`, нет `busy_timeout`, нет readback-проверки PRAGMA, нет `schema_migrations`, таблицы не `STRICT`. Локально в базе 45 сетов (в проде 290), 11 пользователей, 412 моментов, 8 сообщений чата. Каналы (`ch-main`, `ch-deep`, `ch-afterglow`) захардкожены объектом `CHANNELS`. |
| HTTP / SSE / Auth | `server/index.mjs`, `server/security.mjs` | Stateless HMAC-токен (`signToken`), PoW-челлендж, `scryptSync` для PIN. Нет таблицы сессий устройств (`device_sessions`), нет прав доступа на сервере, нет режима изоляции Kids Mode. Все 3 канала отдаются в одном payload `/api/radio/state`. |
| Медиа и Edge | `server/media.mjs`, `server/mediaEdge.mjs` | Очередь перекодирования (`pendingJobs`, `encodeQueue`) живёт в памяти процесса. AAC-LC 160k + `loudnorm` + `+faststart` с зачисткой метаданных (zero track-id leak). В проде редирект `302` на подписанные `secure_link` URL Nginx (`fi` / `pl`). |
| Аудио клиента | `src/hooks/useAudioTransport.ts`, `src/audio/dspEngine.ts`, `src/hooks/useMediaSession.ts` | Два элемента `<audio>`: чистый нативный (`audioRef`, никогда не подключается к `AudioContext` ради iOS Lock Screen) и foreground-элемент (`dspAudioRef`) с авто-переключением обратно на `direct` при `visibilitychange -> hidden`. Нет процедурных шумов, on-demand плеера и таймера сна. |
| UI и 3 вкладки | `src/App.tsx`, `src/components/*` | Верхние 3 кнопки в `.island-channels` переключают 3 музыкальных жанра. Темы `dusk`, `deep`, `afterglow` и визуальные инварианты проверяются в `tests/browser.mjs` (запрет чисто белого текста, `alpha <= 0.06` на стеклянных панелях, отрыв `.island-header-wrap` от верха экрана). |
| Тесты | `tests/run.mjs`, `tests/regression.mjs`, `tests/browser.mjs` | Изолированный запуск сервера на 3 синтетических сетах, проверка PoW, чата, моментов, SSE, HTTP 206 Range, переноса файлов, скрытия `u-seed-*` и Playwright-сценариев. Нет тестов на миграции, идемпотентность, права доступа и Kids-изоляцию. |

---

## 2. Целевая схема взаимодействий

```text
+-----------------------------------------------------------------------------------+
|                                CLIENT (React 19 + PWA)                            |
|                                                                                   |
|  [AmbientHeader / floating-glass-island: 3 Spaces]                                |
|    1) music  ("Эфир")         -> Hero + Genre Strip + DSP Console + Lounge + Chat |
|    2) focus  ("Фокус & Сон")  -> Focus Hero + Sleep Timer + Layer Mixer + Catalog |
|    3) kids   ("Детям")        -> Kids Hero + Stories/Lullabies + Simple Mix       |
|                                  (NO chat, NO adult channels, NO 10-band DSP)     |
|                                                                                   |
|  [Client Audio Graph: src/audio/]                                                 |
|    LiveEtherSource (direct <audio> | dsp <audio>) ----+                           |
|    OnDemandSource  (native <audio> + PWA Cache API) --+--> MasterSleepFader       |
|    ProceduralNoiseEngine (Web Audio: noise/rain/fire) +    (Sleep Timer fade-out) |
|    * Clean native <audio> stays detached from AudioContext when DSP=OFF & Mix=0   |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS / JSON / SSE / Range
                                          v
+-----------------------------------------------------------------------------------+
|                         NODE SERVER (server/index.mjs)                            |
|                                                                                   |
|  [Auth & Policy Guard (server/authz.mjs)]                                         |
|    - Resolves device_session + principal + current_entitlements                   |
|    - Enforces Kids Mode isolation (403 on chat, moments, music SSE/stream/state)  |
|    - Enforces Free / Pro / Family matrix + Idempotency-Key (command_receipts)     |
|                                                                                   |
|  [API Routers]                       [Webhook Ingress (/api/webhooks/:source)]    |
|    /api/spaces/*                       -> HMAC/signature verify                   |
|    /api/radio/* (compat + guard)       -> inbox_events / inbox_conflicts          |
|    /api/media/:id/stream               (TX commit only, no external I/O in TX)    |
|    /api/mixer/presets                                                             |
|    /api/session/kids/{enter,exit}                                                 |
+-------------------+---------------------------------------------+-----------------+
                    | Single Writer (BEGIN IMMEDIATE)             | 302 Signed URL
                    v                                             v
+---------------------------------------+         +---------------------------------+
|         core.sqlite (WAL/FULL)        |         | Media Delivery (Nginx Edges)    |
|  - schema_migrations (SHA-256)        |         |  - fi / pl secure_link edges    |
|  - spaces, channels, collections,     |         |  - Origin Range fallback        |
|    media_items, mixer_presets         |         |  - Zero track-id leak (.m4a)    |
|  - principals, device_sessions        |         +---------------------------------+
|  - plan_versions, payment_records,    |
|    entitlement_grants (append-only)   |         +---------------------------------+
|  - current_entitlements (projection)  |         | Out-of-TX Worker (server/jobs)  |
|  - inbox_events, inbox_conflicts,     |<------->|  - lease_token + generation     |
|    command_receipts, audit_events     |         |  - FFmpeg bake / waveform       |
|  - jobs, outbox_events,               |         |  - Edge manifest sync           |
|    outbox_deliveries                  |         |  - Telegram / TONIVPN outbox    |
+-------------------+-------------------+         +---------------------------------+
                    |
                    v
+---------------------------------------+
| Online Backup (server/backup.mjs)     |
|  - VACUUM INTO snapshot.sqlite        |
|  - manifest.json (SHA-256, counts)    |
|  - Restore check: integrity + FK      |
+---------------------------------------+
```

---

## 3. Промышленная схема `core.sqlite`

### 3.1. Открытие соединения и дисциплина транзакций

При каждом открытии `core.sqlite` (`server/dbCore.mjs`) выполняются обязательные PRAGMA с readback-проверкой. Если любой параметр не подтверждён чтением обратно, процесс завершается с ошибкой при старте.

```sql
PRAGMA journal_mode = WAL;     -- readback === 'wal'
PRAGMA busy_timeout = 5000;    -- readback === 5000
PRAGMA synchronous = FULL;     -- readback === 2
PRAGMA foreign_keys = ON;      -- readback === 1
```

Инварианты записи:
- Единственный writer-модуль (`withWriteTx(db, fn)`), открывающий короткую транзакцию `BEGIN IMMEDIATE ... COMMIT` с автоматическим `ROLLBACK` при исключении.
- Внутри `BEGIN IMMEDIATE` запрещены любые сетевые запросы, вызовы `ffmpeg`/`ffprobe`, чтение крупных медиафайлов и длительные вычисления.
- Денежные суммы хранятся исключительно в целых минорных единицах (`amount_minor INTEGER`) в паре с кодом валюты (`currency TEXT`: `'RUB'`, `'XTR'`, `'USD'`).
- Все временные метки хранятся в `INTEGER` (UTC Unix milliseconds, суффикс `*_at_ms`).
- Все таблицы создаются с модификатором `STRICT`.

### 3.2. Полная `STRICT`-схема (миграция `0001_core_schema.sql`)

#### Метаданные миграций

```sql
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  script_checksum TEXT NOT NULL CHECK (length(script_checksum) = 64),
  applied_at_ms INTEGER NOT NULL CHECK (applied_at_ms > 0)
) STRICT;
```

#### Пространства, каналы, коллекции, медиа и пресеты

```sql
CREATE TABLE spaces (
  id TEXT PRIMARY KEY CHECK (id IN ('music', 'focus', 'kids')),
  slug TEXT NOT NULL UNIQUE,
  title_ru TEXT NOT NULL,
  title_en TEXT NOT NULL,
  theme_key TEXT NOT NULL CHECK (theme_key IN ('dusk', 'deep', 'afterglow')),
  chat_enabled INTEGER NOT NULL CHECK (chat_enabled IN (0, 1)),
  dsp_enabled INTEGER NOT NULL CHECK (dsp_enabled IN (0, 1)),
  sort_order INTEGER NOT NULL CHECK (sort_order >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  slug TEXT NOT NULL UNIQUE,
  name_ru TEXT NOT NULL,
  name_en TEXT NOT NULL,
  title_ru TEXT NOT NULL,
  title_en TEXT NOT NULL,
  subtitle_ru TEXT NOT NULL DEFAULT '',
  subtitle_en TEXT NOT NULL DEFAULT '',
  accent_hex TEXT NOT NULL CHECK (accent_hex GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
  theme_key TEXT NOT NULL CHECK (theme_key IN ('dusk', 'deep', 'afterglow')),
  epoch_offset_sec INTEGER NOT NULL DEFAULT 0 CHECK (epoch_offset_sec >= 0),
  access_tier TEXT NOT NULL DEFAULT 'free' CHECK (access_tier IN ('free', 'pro', 'family')),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  UNIQUE (id, space_id)
) STRICT;

CREATE INDEX idx_channels_space_sort ON channels(space_id, is_active, sort_order);

CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  slug TEXT NOT NULL UNIQUE,
  title_ru TEXT NOT NULL,
  title_en TEXT NOT NULL,
  description_ru TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  age_group TEXT NOT NULL DEFAULT 'all' CHECK (age_group IN ('all', '2-4', '5-8', 'lullaby')),
  access_tier TEXT NOT NULL DEFAULT 'free' CHECK (access_tier IN ('free', 'pro', 'family')),
  cover_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  UNIQUE (id, space_id)
) STRICT;

CREATE INDEX idx_collections_space_age ON collections(space_id, age_group, sort_order);

CREATE TABLE media_items (
  id TEXT PRIMARY KEY,
  seq_num INTEGER UNIQUE CHECK (seq_num IS NULL OR seq_num > 0),
  code TEXT UNIQUE,
  short_code TEXT NOT NULL DEFAULT '',
  space_id TEXT NOT NULL REFERENCES spaces(id),
  channel_id TEXT,
  collection_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('live_set', 'story', 'lullaby', 'meditation', 'breathing', 'ambient_loop')),
  title_ru TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL DEFAULT '',
  access_tier TEXT NOT NULL DEFAULT 'free' CHECK (access_tier IN ('free', 'pro', 'family')),
  age_group TEXT NOT NULL DEFAULT 'all' CHECK (age_group IN ('all', '2-4', '5-8', 'lullaby')),
  rights_tier TEXT NOT NULL DEFAULT 'internal_ether' CHECK (rights_tier IN ('internal_ether', 'owned_ip', 'cc0', 'licensed_b2b')),
  filepath TEXT NOT NULL,
  original_name TEXT NOT NULL,
  dedup_key TEXT NOT NULL UNIQUE,
  content_hash TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL CHECK (file_size >= 0),
  mime_type TEXT NOT NULL,
  ext TEXT NOT NULL,
  duration_sec INTEGER NOT NULL CHECK (duration_sec > 0),
  waveform_json TEXT,
  waveform_refined INTEGER NOT NULL DEFAULT 0 CHECK (waveform_refined IN (0, 1)),
  cover_url TEXT NOT NULL DEFAULT '',
  offline_cacheable INTEGER NOT NULL DEFAULT 0 CHECK (offline_cacheable IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  FOREIGN KEY (channel_id, space_id) REFERENCES channels(id, space_id),
  FOREIGN KEY (collection_id, space_id) REFERENCES collections(id, space_id)
) STRICT;

CREATE INDEX idx_media_space_kind ON media_items(space_id, kind, is_active);
CREATE INDEX idx_media_channel_seq ON media_items(channel_id, seq_num);
CREATE INDEX idx_media_collection ON media_items(collection_id, age_group, is_active);
CREATE INDEX idx_media_content_hash ON media_items(content_hash) WHERE content_hash <> '';
```

Составные внешние ключи `(channel_id, space_id) -> channels(id, space_id)` и `(collection_id, space_id) -> collections(id, space_id)` на уровне СУБД запрещают привязку взрослого сета к детскому пространству и наоборот.

#### Идентификация, сессии устройств, тарифы и права доступа

```sql
CREATE TABLE principals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('guest', 'callsign', 'telegram', 'service')),
  callsign TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pin_hash TEXT NOT NULL DEFAULT '',
  pin_salt TEXT NOT NULL DEFAULT '',
  telegram_user_id INTEGER UNIQUE,
  tonivpn_account_id TEXT UNIQUE,
  avatar_color TEXT NOT NULL CHECK (avatar_color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
  is_seed INTEGER NOT NULL DEFAULT 0 CHECK (is_seed IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at_ms INTEGER NOT NULL,
  last_seen_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE device_sessions (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES principals(id),
  token_hash TEXT NOT NULL UNIQUE,
  device_fingerprint TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'standard' CHECK (mode IN ('standard', 'kids')),
  kids_age_group TEXT CHECK (kids_age_group IS NULL OR kids_age_group IN ('2-4', '5-8', 'lullaby')),
  kids_locked_at_ms INTEGER,
  user_agent TEXT NOT NULL DEFAULT '',
  ip_addr TEXT NOT NULL DEFAULT '',
  expires_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER,
  created_at_ms INTEGER NOT NULL,
  last_used_at_ms INTEGER NOT NULL,
  CHECK (mode = 'standard' OR kids_locked_at_ms IS NOT NULL)
) STRICT;

CREATE INDEX idx_device_sessions_principal_active
  ON device_sessions(principal_id, revoked_at_ms, expires_at_ms);

CREATE TABLE mixer_presets (
  id TEXT PRIMARY KEY,
  share_slug TEXT NOT NULL UNIQUE,
  owner_principal_id TEXT REFERENCES principals(id),
  space_id TEXT NOT NULL CHECK (space_id IN ('focus', 'kids')),
  title TEXT NOT NULL,
  layers_json TEXT NOT NULL,
  ether_channel_id TEXT,
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1)),
  created_at_ms INTEGER NOT NULL
) STRICT;

-- Append-only: версии тарифов никогда не перезаписываются задним числом
CREATE TABLE plan_versions (
  id TEXT PRIMARY KEY,
  plan_code TEXT NOT NULL CHECK (plan_code IN (
    'free', 'pro_month', 'pro_year', 'family_month', 'family_year', 'lifetime_early', 'tonivpn_bundle'
  )),
  version INTEGER NOT NULL CHECK (version > 0),
  tier TEXT NOT NULL CHECK (tier IN ('free', 'pro', 'family')),
  billing_period_days INTEGER CHECK (billing_period_days IS NULL OR billing_period_days > 0),
  max_devices INTEGER NOT NULL CHECK (max_devices >= 1 AND max_devices <= 10),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL CHECK (currency IN ('RUB', 'XTR', 'USD')),
  features_json TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  UNIQUE (plan_code, version)
) STRICT;

-- Append-only: журнал платежей
CREATE TABLE payment_records (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES principals(id),
  plan_version_id TEXT NOT NULL REFERENCES plan_versions(id),
  provider TEXT NOT NULL CHECK (provider IN ('telegram_stars', 'yookassa', 'robokassa', 'tribute', 'tonivpn', 'manual')),
  external_payment_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL CHECK (currency IN ('RUB', 'XTR', 'USD')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded', 'disputed')),
  occurred_at_ms INTEGER NOT NULL,
  received_at_ms INTEGER NOT NULL,
  UNIQUE (provider, external_payment_id)
) STRICT;

CREATE INDEX idx_payment_records_principal ON payment_records(principal_id, occurred_at_ms DESC);

-- Append-only: история выдачи, продления и отзыва прав
CREATE TABLE entitlement_grants (
  id TEXT PRIMARY KEY,
  principal_id TEXT NOT NULL REFERENCES principals(id),
  plan_version_id TEXT NOT NULL REFERENCES plan_versions(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('payment', 'tonivpn_bundle', 'promo', 'admin_grant', 'refund_revoke')),
  source_ref_id TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('free', 'pro', 'family')),
  max_devices INTEGER NOT NULL CHECK (max_devices >= 1 AND max_devices <= 10),
  action TEXT NOT NULL CHECK (action IN ('grant', 'extend', 'revoke')),
  starts_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER,
  occurred_at_ms INTEGER NOT NULL,
  recorded_at_ms INTEGER NOT NULL,
  UNIQUE (source_type, source_ref_id, action)
) STRICT;

CREATE INDEX idx_entitlement_grants_principal ON entitlement_grants(principal_id, recorded_at_ms DESC);

-- Текущая проекция прав: обновляется строго в одном COMMIT с entitlement_grants
CREATE TABLE current_entitlements (
  principal_id TEXT PRIMARY KEY REFERENCES principals(id),
  tier TEXT NOT NULL CHECK (tier IN ('free', 'pro', 'family')),
  max_devices INTEGER NOT NULL CHECK (max_devices >= 1 AND max_devices <= 10),
  active_plan_version_id TEXT REFERENCES plan_versions(id),
  last_grant_id TEXT NOT NULL REFERENCES entitlement_grants(id),
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'revoked')),
  expires_at_ms INTEGER,
  updated_at_ms INTEGER NOT NULL
) STRICT;
```

#### Социальный слой (перенос существующих таблиц в `STRICT`)

```sql
CREATE TABLE waveform_moments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_item_id TEXT NOT NULL REFERENCES media_items(id),
  principal_id TEXT NOT NULL REFERENCES principals(id),
  callsign TEXT NOT NULL,
  avatar_color TEXT NOT NULL,
  timestamp_sec INTEGER NOT NULL CHECK (timestamp_sec >= 0),
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('fire', 'hypnotic', 'subbass', 'goosebumps', 'acid', 'heart')),
  comment TEXT NOT NULL DEFAULT '',
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  created_at_ms INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_moments_media_ts ON waveform_moments(media_item_id, timestamp_sec, id);

CREATE TABLE moment_likes (
  moment_id INTEGER NOT NULL REFERENCES waveform_moments(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (moment_id, principal_id)
) STRICT;

CREATE TABLE chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id TEXT NOT NULL REFERENCES channels(id),
  principal_id TEXT NOT NULL REFERENCES principals(id),
  callsign TEXT NOT NULL,
  avatar_color TEXT NOT NULL,
  text TEXT NOT NULL CHECK (length(text) > 0),
  media_item_id TEXT NOT NULL,
  set_code TEXT NOT NULL,
  set_timestamp_sec INTEGER NOT NULL CHECK (set_timestamp_sec >= 0),
  created_at_ms INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_chat_channel_id_desc ON chat_messages(channel_id, id DESC);
CREATE INDEX idx_chat_created_desc ON chat_messages(created_at_ms DESC);

CREATE TABLE chat_reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('fire', 'hypnotic', 'subbass', 'goosebumps', 'acid', 'heart')),
  created_at_ms INTEGER NOT NULL,
  UNIQUE (message_id, principal_id, reaction_type)
) STRICT;

CREATE INDEX idx_chat_reactions_msg ON chat_reactions(message_id);
```

#### Идемпотентность, вебхуки, очереди и аудит

```sql
CREATE TABLE inbox_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL CHECK (source_id IN ('telegram', 'yookassa', 'robokassa', 'tribute', 'tonivpn')),
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  occurred_at_ms INTEGER NOT NULL,
  received_at_ms INTEGER NOT NULL,
  processed_at_ms INTEGER,
  error_message TEXT,
  UNIQUE (source_id, external_event_id)
) STRICT;

CREATE INDEX idx_inbox_status_received ON inbox_events(status, received_at_ms);

CREATE TABLE inbox_conflicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  existing_payload_hash TEXT NOT NULL CHECK (length(existing_payload_hash) = 64),
  incoming_payload_hash TEXT NOT NULL CHECK (length(incoming_payload_hash) = 64),
  incoming_payload_json TEXT NOT NULL,
  received_at_ms INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_inbox_conflicts_lookup ON inbox_conflicts(source_id, external_event_id, received_at_ms DESC);

CREATE TABLE command_receipts (
  idempotency_key TEXT PRIMARY KEY,
  command_name TEXT NOT NULL,
  principal_id TEXT,
  input_hash TEXT NOT NULL CHECK (length(input_hash) = 64),
  status_code INTEGER NOT NULL CHECK (status_code >= 100 AND status_code <= 599),
  response_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_command_receipts_exp ON command_receipts(expires_at_ms);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_type TEXT NOT NULL CHECK (job_type IN ('media_bake', 'waveform_extract', 'edge_sync', 'outbox_dispatch', 'backup_verify')),
  dedup_key TEXT UNIQUE,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'leased', 'succeeded', 'retry_wait', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  available_at_ms INTEGER NOT NULL,
  lease_token TEXT,
  lease_generation INTEGER NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_expires_at_ms INTEGER,
  last_error TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  finished_at_ms INTEGER
) STRICT;

CREATE INDEX idx_jobs_poll ON jobs(status, available_at_ms);
CREATE INDEX idx_jobs_lease ON jobs(status, lease_expires_at_ms) WHERE status = 'leased';

CREATE TABLE outbox_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  occurred_at_ms INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE outbox_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  outbox_event_id INTEGER NOT NULL REFERENCES outbox_events(id),
  target_id TEXT NOT NULL CHECK (target_id IN ('telegram_bot', 'tonivpn_sync', 'webhook_ha')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'leased', 'delivered', 'retry_wait', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 8 CHECK (max_attempts > 0),
  next_attempt_at_ms INTEGER NOT NULL,
  lease_token TEXT,
  lease_generation INTEGER NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_expires_at_ms INTEGER,
  last_http_status INTEGER,
  last_error TEXT,
  delivered_at_ms INTEGER,
  updated_at_ms INTEGER NOT NULL,
  UNIQUE (outbox_event_id, target_id)
) STRICT;

CREATE INDEX idx_outbox_deliveries_poll ON outbox_deliveries(status, next_attempt_at_ms);

-- Append-only: журнал безопасности и административных действий
CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_principal_id TEXT,
  session_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('allow', 'deny', 'error')),
  details_json TEXT NOT NULL DEFAULT '{}',
  ip_addr TEXT NOT NULL DEFAULT '',
  occurred_at_ms INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_audit_time ON audit_events(occurred_at_ms DESC);
CREATE INDEX idx_audit_actor ON audit_events(actor_principal_id, occurred_at_ms DESC);
```

### 3.3. Стратегия миграции `radiotv.sqlite -> core.sqlite` без потерь

Цель: перенести все 290 продовых сетов, 100% пользователей, моментов, лайков, сообщений чата и реакций без изменения публичных идентификаторов (`s-001`, `ch-main`, integer IDs сообщений и моментов).

1. **Pre-flight backup:** если в `RADIOTV_DATA_DIR` есть `radiotv.sqlite` и ещё нет `core.sqlite`, создаётся копия через `VACUUM INTO 'radiotv.pre-g1.<ts>.sqlite'` и записывается SHA-256. Исходный `radiotv.sqlite` не удаляется и не модифицируется.
2. **Инициализация `core.sqlite`:** открытие соединения, readback-проверка 4 PRAGMA, прогон версионированных SQL-файлов из `server/migrations/` с записью SHA-256 `script_checksum` в `schema_migrations`. При повторном старте проверяется совпадение checksum уже применённых миграций; расхождение checksum блокирует запуск.
3. **Seed справочников (`0002_seed_catalog.sql`):**
   - `spaces`: `music`, `focus`, `kids`.
   - `channels`: `ch-main`, `ch-deep`, `ch-afterglow` (все в `space_id = 'music'`, `access_tier = 'free'`, с точными `epoch_offset_sec` `0 / 19420 / 41890`, чтобы сетка эфира не сдвинулась ни на секунду).
   - `plan_versions`: `free:v1` (`0 RUB`), `pro_month:v1` (`29900 RUB`), `pro_year:v1` (`249000 RUB`), `family_month:v1` (`49000 RUB`), `family_year:v1` (`399000 RUB`), `lifetime_early:v1` (`690000 RUB`), `tonivpn_bundle:v1` (`19000 RUB`).
4. **Атомарный перенос данных (`server/migrateLegacy.mjs`):**
   - Внутри одной `BEGIN IMMEDIATE` транзакции выполняется `ATTACH DATABASE 'radiotv.sqlite' AS legacy`.
   - `legacy.users` -> `principals` (`kind = CASE WHEN is_guest = 1 THEN 'guest' ELSE 'callsign' END`, `is_seed = CASE WHEN id GLOB 'u-seed-*' THEN 1 ELSE 0 END`).
   - `legacy.sets` -> `media_items` (`space_id = 'music'`, `kind = 'live_set'`, `access_tier = 'free'`, `age_group = 'all'`, `rights_tier = 'internal_ether'`, сохраняются `id`, `seq_num`, `code`, `short_code`, `filepath`, `dedup_key`, `waveform_json`, `waveform_refined`).
   - `legacy.waveform_moments` -> `waveform_moments` (с сохранением `id`; при наличии осиротевших `set_id` или `user_id` они логируются и пропускаются без падения FK).
   - `legacy.moment_likes` -> `moment_likes`, `legacy.chat_messages` -> `chat_messages` (если `channel_id = 'all'`, мапится в `'ch-main'`), `legacy.chat_reactions` -> `chat_reactions`.
   - `DETACH DATABASE legacy`.
5. **Пост-миграционная верификация:**
   - `PRAGMA integrity_check` === `'ok'`.
   - `PRAGMA foreign_key_check` возвращает 0 строк.
   - Сверка счётчиков: `COUNT(media_items WHERE kind='live_set') === COUNT(legacy.sets)`, а также сверка `principals`, `chat_messages`, `waveform_moments`. При расхождении `core.sqlite` удаляется и запуск останавливается с ошибкой.

---

## 4. Переходы состояний (State Machines)

### 4.1. Очередь задач `jobs` (fencing по `lease_token` и `lease_generation`)

```text
queued ──(claim: +1 lease_generation, set lease_token & lease_expires_at_ms)──> leased
leased ──(complete WHERE lease_token=? AND lease_generation=?)────────────────> succeeded
leased ──(error & attempts < max_attempts)────────────────────────────────────> retry_wait
retry_wait ──(now >= available_at_ms)─────────────────────────────────────────> leased
leased ──(error & attempts >= max_attempts)───────────────────────────────────> dead_letter
leased ──(lease_expires_at_ms < now: reaper increments lease_generation)──────> retry_wait
```

Инвариант fencing: если зависший воркер проснулся после истечения lease, его `UPDATE ... WHERE id = ? AND lease_token = ? AND lease_generation = ?` затронет 0 строк и не перезапишет результат нового воркера. Тот же механизм применяется к `outbox_deliveries`.

### 4.2. Подписки и права `entitlement_grants` -> `current_entitlements`

```text
(нет записи -> effective tier = 'free')
  ├── grant (payment / promo / tonivpn_bundle) ──> active (pro | family, expires_at_ms)
  ├── extend (active) ───────────────────────────> active (expires_at_ms = MAX(curr, now) + period)
  ├── now >= expires_at_ms (lazy check on read) ─> effective tier = 'free' (status = 'expired')
  └── revoke (refund_revoke / admin) ────────────> revoked (effective tier = 'free')
```

Каждое изменение состояния вставляет неизменяемую запись в `entitlement_grants`, обновляет `current_entitlements` и пишет `audit_events` в одном `BEGIN IMMEDIATE` коммите.

### 4.3. Входящие вебхуки `inbox_events` + `inbox_conflicts`

```text
Incoming webhook (source_id, external_event_id, payload)
  │
  ├─ Signature invalid ────────────────────────────> 401 + audit_events(deny)
  ├─ No row with (source_id, external_event_id) ───> INSERT inbox_events(status='received') -> process -> status='processed' (200)
  ├─ Row exists & payload_hash == incoming_hash ───> Idempotent no-op (200, duplicate=true)
  └─ Row exists & payload_hash != incoming_hash ───> INSERT inbox_conflicts + audit_events(deny) -> 409 Conflict
```

### 4.4. Сессия Kids Mode (`device_sessions.mode`)

```text
standard ──(POST /api/session/kids/enter)──> kids (kids_locked_at_ms = now, fresh Kids token)
kids     ──(POST /api/session/kids/exit)───> standard (requires explicit exit call; optional parent PIN)
kids     ──(any adult endpoint / chat / SSE music)──> 403 { code: 'KIDS_ISOLATED' } + audit_events(deny)
```

---

## 5. Контракты API и серверная матрица прав

### 5.1. Серверная матрица прав доступа

Проверка выполняется в `server/authz.mjs` на каждый запрос (клиентские флаги используются только для отображения UI, но не для допуска к данным и потокам).

| Ресурс / Действие | Аноним / Free (`standard`) | Pro (`standard`) | Family (`standard`) | Kids-сессия (`mode='kids'`) |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/spaces` | 200 (все 3 space, capabilities) | 200 | 200 | 200 (только `kids` активен) |
| `GET /api/radio/state`, `/channels`, `/events`, `/stream/:ch` | 200 для `access_tier='free'`, 403 для `pro` | 200 для всех каналов | 200 (до 5 активных сессий) | 403 `KIDS_ISOLATED` |
| `POST /api/radio/chat`, `/moments`, `/*/react` | 200/201 (с auth) | 200/201 | 200/201 | 403 `KIDS_ISOLATED` |
| `GET /api/spaces/focus/catalog` | 200 (`locked: true` на `pro` позициях) | 200 (`locked: false`) | 200 (`locked: false`) | 403 `KIDS_ISOLATED` |
| `GET /api/spaces/kids/catalog` | 200 (`locked: true` на `pro` сказках) | 200 | 200 | 200 (фильтр по `age_group`) |
| `GET /api/media/:itemId/stream` | 200/206/302 если `free`; 403 `ENTITLEMENT_REQUIRED` если `pro` | 200/206/302 | 200/206/302 | 200/206/302 только если `space_id='kids'`, иначе 403 `KIDS_ISOLATED` |
| `POST /api/mixer/presets` (сохранение/шаринг) | 403 `ENTITLEMENT_REQUIRED` (в G1 для Free доступен базовый шум, сохранение пресетов только в Pro) | 201 (идемпотентно) | 201 (идемпотентно) | 403 `KIDS_ISOLATED` |
| `GET /api/mixer/presets/:shareSlug` | 200 (публичный пресет) | 200 | 200 | 200 только если `space_id='kids'`, иначе 403 |
| `POST /api/session/kids/enter` / `exit` | 200 (создаёт/переключает `device_sessions`) | 200 | 200 | `exit` -> 200 (`standard`) |

### 5.2. Основные эндпоинты (G1)

- **Совместимость:** все существующие `/api/health`, `/api/auth/*`, `/api/radio/*` сохраняют формат ответа (с добавлением `spaceId` и проверкой `authz`). `sanitizeSetRow` и `sanitizeMediaItemRow` гарантируют отсутствие `filepath`, `original_name`, `dedup_key` в любом JSON и HTTP-заголовке.
- **`GET /api/spaces`**:
  ```json
  {
    "ok": true,
    "serverTime": 1795518000000,
    "sessionMode": "standard",
    "entitlement": { "tier": "free", "maxDevices": 1, "expiresAtMs": null },
    "spaces": [
      { "id": "music", "title": "Эфир", "chatEnabled": true, "dspEnabled": true, "channelsCount": 3 },
      { "id": "focus", "title": "Фокус & Сон", "chatEnabled": false, "dspEnabled": false, "itemsCount": 0 },
      { "id": "kids", "title": "Детям", "chatEnabled": false, "dspEnabled": false, "itemsCount": 0 }
    ]
  }
  ```
- **`GET /api/spaces/:spaceId/catalog?ageGroup=&kind=`**:
  Возвращает `channels` (для `music`) или `collections` + `items` (для `focus` и `kids`). Каждый `item` содержит `id`, `kind`, `title`, `ageGroup`, `durationSec`, `durationFormatted`, `accessTier`, `locked`, `offlineCacheable`, `coverUrl`, `streamUrl` (`null`, если `locked === true`).
- **`GET /api/media/:itemId/stream`**:
  Полная поддержка `HEAD`, `Range` (`206` / `416`), `If-Range`, `ETag`, `Cache-Control` и `302` на подписанный Nginx edge (если файл запечён). Для `offline_cacheable = 1` заголовок `Cache-Control: private, max-age=604800` позволяет PWA безопасно кэшировать файл локально.
- **`POST /api/session/kids/enter` и `POST /api/session/kids/exit`**:
  - `enter`: принимает `{ ageGroup?: '2-4' | '5-8' | 'lullaby' }`, создаёт гостевую сессию при отсутствии токена, переводит `device_sessions.mode = 'kids'`, возвращает обновлённый `token` (содержащий `sid` и `mode: 'kids'`) и `sessionMode: 'kids'`.
  - `exit`: требует `{ confirmHoldMs >= 1500 }` (и `pin`, если у аккаунта задан родительский PIN), переводит `device_sessions.mode = 'standard'`, возвращает новый `token` с `mode: 'standard'`.
- **`POST /api/mixer/presets`** (с поддержкой заголовка `Idempotency-Key` через `command_receipts`):
  Сохраняет набор слоёв (`white`, `pink`, `brown`, `rain`, `campfire`, `binaural`, `etherGain`, `etherChannelId`) и возвращает `shareSlug` (`/focus?mix=<shareSlug>`). При повторном запросе с тем же `Idempotency-Key` и тем же `input_hash` возвращает сохранённый ответ; при другом `input_hash` возвращает `409 Conflict`.
- **`POST /api/webhooks/:sourceId`**:
  Принимает события `telegram`, `yookassa`, `robokassa`, `tribute`, `tonivpn`, проверяет подпись провайдера, записывает `inbox_events` (или `inbox_conflicts` при конфликте `payload_hash`), ставит задачу обработки в `jobs`.

---

## 6. Архитектура клиента: 3 Пространства и Аудио-граф

### 6.1. Переделка 3 верхних вкладок (без смены визуального стиля)

Сохраняются `AmbientHeader`, `floating-glass-island`, `layoutId="header-channel-pill"`, `ChannelTransitionPortal`, фейдеры `DspEqualizerConsole`, `FloatingMiniDock` и визуальные токены (`alpha <= 0.06`, отсутствие чисто белого текста).

| Вкладка в `.island-channels` | `spaceId` | Секция 1 (Hero) | Секция 2 (Console / Catalog) | Секция 3 (Lounge / Controls) | Изоляция |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1. Эфир (`Ether`) | `music` | `HeroTransportStage` + компактная полоса жанров (`Основной`, `Deep`, `DeepTech`, масштабируется на N каналов) | `#dsp-stage`: текущий 10-полосный `DspEqualizerConsole` + кнопка-мостик «Подмешать шум» (открывает быстрый оверлей/переход в микшер поверх эфира) | `#lounge-stage`: `ChannelLoungeSection` + `LiveEtherChat` | Обычный режим |
| 2. Фокус & Сон (`Focus & Sleep`) | `focus` | База `HeroTransportStage`: мастер-плеер, Sleep Timer (`15 / 30 / 45 / 60 мин` + fade-out), быстрые режимы (`Фокус`, `Сон`, `Медитация`, `Помодоро`) | База фейдеров `DspEqualizerConsole`: микшер слоёв (белый, розовый, коричневый шум, дождь, костёр, бинауральные ритмы + слой текущего Эфира) + сохранение и шаринг пресета ссылкой | База `ChannelLoungeSection`: каталог медитаций и дыхательных сессий | Без `LiveEtherChat` |
| 3. Детям (`Kids`) | `kids` | Упрощённый крупный плеер сказки/колыбельной + таймер сна + фильтры (`2-4 года`, `5-8 лет`, `Колыбельные и шум`) | Каталог сказок и колыбельных с индикатором оффлайн-кэша PWA (`Cache API`) | Простой детский микс (колыбельная + мягкий шум) + выход из Kids Mode по долгому нажатию (2.5 с) | Жёсткая: в DOM нет `LiveEtherChat`, взрослых каналов, 10-полосного DSP и внешних ссылок; серверная сессия в `mode='kids'` |

При переключении верхней вкладки в `Детям` клиент вызывает `POST /api/session/kids/enter`, отключает музыкальный SSE-канал и блокирует переключение обратно на `Эфир` / `Фокус & Сон` из шапки, пока родитель не удержит кнопку выхода 2.5 секунды (`POST /api/session/kids/exit`).

### 6.2. Разделённый аудио-граф (`src/audio/`)

```text
[1. Clean Native Path — iOS Lock Screen & Media Session safe]
  LiveEtherSource (direct <audio>)  ──(когда DSP=bypass & Noise=0%)──> OS Audio Output
  OnDemandSource  (native <audio>)  ──(сказка/медитация без микса)───> OS Audio Output

[2. Web Audio Composite Path — включается только при DSP=ON или Noise > 0%]
  LiveEtherSource (dsp <audio>) ──> RadioDspEngine (10-band EQ + macros) ──┐
  OnDemandSource  (media node)  ──> onDemandGain ──────────────────────────┼──> MasterSleepFader ──> ctx.destination
  ProceduralNoiseEngine:                                                   │     (Sleep Timer ramp)
    ├─ whiteNoise   (looped 4s buffer) ──> gain ───────────────────────────┤
    ├─ pinkNoise    (Paul Kellet 7-pole) ─> gain ──────────────────────────┤
    ├─ brownNoise   (leaky integrator) ──> gain ───────────────────────────┤
    ├─ rainSynth    (bandpass + droplet LFO) -> gain ──────────────────────┤
    ├─ campfireSynth(low rumble + crackle)  -> gain ───────────────────────┤
    └─ binauralBeats(L/R sine oscillators, 200Hz / 206Hz delta-theta) ─────┘
```

Ключевые аудио-инварианты:
1. **Защита iOS Lock Screen:** пока DSP в bypass и все слои `ProceduralNoiseEngine` на `0`, ни `LiveEtherSource`, ни `OnDemandSource` не привязываются к `AudioContext`. Работает текущий проверенный паттерн из `useAudioTransport.ts` с чистым `<audio>` и `Media Session API`.
2. **Сворачивание на iOS при активном миксе:** при `visibilitychange -> hidden` если активен только DSP поверх эфира, происходит существующий handoff на `direct <audio>`. Если активны слои шума, `ProceduralNoiseEngine` удерживает `navigator.audioSession.type = 'playback'` и при возврате в foreground восстанавливает `AudioContext`.
3. **Sleep Timer (`MasterSleepFader`):** последние 30 секунд таймера плавно уводят громкость в 0 и ставят все активные источники на паузу. При активном `AudioContext` используется `AudioParam.linearRampToValueAtTime`. На чистом `<audio>` плавное затухание выполняется через `<audio>.volume` на десктопе/Android; на iOS Safari (где `HTMLAudioElement.volume` read-only и управляется аппаратными кнопками) таймер гарантированно останавливает воспроизведение в ноль по истечении времени.
4. **Оффлайн-кэш (PWA Cache API):** для `media_items` с `offline_cacheable = 1` клиент сохраняет поток в именованный кэш `radiotv-offline-media-v1` и перед воспроизведением проверяет локальное наличие, отображая статус в карточке.

---

## 7. Эксплуатация и бэкапы

Модуль `server/backup.mjs` (запускается по cron или вручную `node server/backup.mjs`):
1. Открывает `core.sqlite` и выполняет онлайн-снапшот `VACUUM INTO '<backupDir>/core-<timestamp>.sqlite'` (не блокирует читателей и не требует остановки сервера).
2. Вычисляет SHA-256 файла снапшота и записывает `core-<timestamp>.manifest.json` (версия схемы из `schema_migrations`, размер, SHA-256, счётчики ключевых таблиц).
3. Открывает созданный снапшот в режиме `readOnly: true` и выполняет `PRAGMA integrity_check` (`ok`) + `PRAGMA foreign_key_check` (0 ошибок). При любой ошибке бэкап помечается невалидным и возвращает ненулевой exit code.

---

## 8. Матрица приёмки по гейтам (`G0 -> G1 -> G2 -> G3`)

Этап не считается завершённым без зелёного прогона всех проверок гейта.

| Гейт | Область | Обязательные критерии приёмки | Команды проверки |
| :--- | :--- | :--- | :--- |
| G0 | Архитектура и спека | Создан и согласован `/Users/hozain/RADIOTV/DESIGN.md`; пройдена текстовая проверка `sanitize.py` + `slopcheck.py`; код не затронут. | `slopcheck.py DESIGN.md`, апрув владельца |
| G1 | Ядро `core.sqlite` + API 3 Spaces + UI 3 Spaces + Аудио-движок | 1) `core.sqlite` с readback PRAGMA, `schema_migrations` и `STRICT`-таблицами; миграция с `radiotv.sqlite` без потери сетов/чата/моментов.<br>2) Онлайн-бэкап `VACUUM INTO` + manifest SHA-256 + restore check.<br>3) Каталог 3 Spaces без хардкода `CHANNELS` в JS; серверная матрица прав и `command_receipts` / `inbox_events` / `jobs`.<br>4) Негативные API-тесты: чужая сессия (`401`/`403`), Kids-изоляция (`403 KIDS_ISOLATED` на чат/моменты/взрослый эфир), дубль вебхука (`200` idempotent), подмена `payload_hash` (`409` + запись в `inbox_conflicts`), rollback транзакции.<br>5) Верхние 3 вкладки (`Эфир`, `Фокус & Сон`, `Детям`), `ProceduralNoiseEngine`, микшер слоёв, Sleep Timer, Kids long-press exit, сохранённый чистый `<audio>` для iOS.<br>6) Все регрессионные и Playwright-тесты зелёные, визуальные токены (`alpha <= 0.06`, no pure white) не сломаны. | `npm run typecheck`<br>`npm run build`<br>`node server/backup.mjs --verify`<br>`node tests/run.mjs --with-browser` |
| G2 | Контент, платежи и PWA | 1) Стартовая пачка контента в `focus` (10-15 медитаций/дыхательных сессий) и `kids` (15-20 сказок/колыбельных) с `rights_tier='owned_ip'`.<br>2) Telegram Mini App auth + оплата (Telegram Stars / провайдер РФ) + бандл с `TONIVPN` через `inbox_events` / `outbox_deliveries`.<br>3) Оффлайн-кэш сказок/медитаций в PWA (`Cache API`) с проверкой работы при `setOffline(true)` в Playwright.<br>4) Докрутка Edge/Nginx синка для новых медиафайлов. | E2E тесты оплаты (sandbox/mock webhook), PWA offline test в Playwright, проверка `outbox_deliveries` |
| G3 | Продакшен-выкатка и интеграции | 1) Выкатка на `tonivecher-new` с pre-deploy `VACUUM INTO` бэкапом 290 сетов и проверкой миграции.<br>2) Публичный HTTPS, healthcheck, SSE, Media Session на реальном iOS Safari, cron-бэкапы.<br>3) Внешние интеграции (Home Assistant / Siri Shortcuts webhook, навык Яндекс Алисы). | Проверка unit/логов/HTTPS на `tonivecher-new`, restore-drill бэкапа |

---

## 9. Открытые решения (не блокируют G1, фиксируются к G2)

1. Расширение списка музыкальных жанров в `Эфире` сверх текущих 3 (`Основной`, `Deep`, `DeepTech`): схема `channels` уже поддерживает любое число жанров без правки кода.
2. Платёжный провайдер для РФ на этапе G2 (Telegram Stars + ЮKassa / Robokassa / Tribute): таблицы `payment_records` и `inbox_events` готовы ко всем вариантам.
3. Пайплайн озвучки стартовой пачки сказок и медитаций на G2 (Gemini TTS с ручной режиссурой или диктор).
