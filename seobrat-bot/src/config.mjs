import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BOT_ROOT = path.resolve(__dirname, '..');

/**
 * Lightweight zero-dependency .env loader.
 * Does not override keys already present in targetEnv.
 */
export function loadDotEnv(envPath = path.join(BOT_ROOT, '.env'), targetEnv = process.env) {
  if (!fs.existsSync(envPath)) return;
  let content;
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {
    return;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIndex = normalized.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = normalized.slice(0, eqIndex).trim();
    if (!key || Object.prototype.hasOwnProperty.call(targetEnv, key)) continue;

    let value = normalized.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    targetEnv[key] = value;
  }
}

function parseOwnerIds(raw) {
  const values = String(raw ?? '').split(',').map((part) => part.trim());
  const ids = values.map(Number);
  if (!values.every((value, i) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(ids[i]))) {
    throw new Error('OWNER_IDS must contain explicit positive Telegram user IDs');
  }
  return [...new Set(ids)];
}

function parseCsvList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function serviceUrl(value, envKey) {
  try {
    const url = new URL(String(value).trim());
    if (['http:', 'https:'].includes(url.protocol) && !url.username &&
        !url.password && !url.search && !url.hash) {
      return (url.origin + url.pathname).replace(/\/+$/, '');
    }
  } catch {
    // Report the variable name without its contents.
  }
  throw new Error(envKey + ' must contain an HTTP(S) URL without credentials, query or fragment');
}

export function loadConfig(env = process.env, options = {}) {
  if (options.loadEnvFile !== false) {
    loadDotEnv(options.envPath || path.join(BOT_ROOT, '.env'), env);
  }

  const siteUrl = serviceUrl(env.SITE_URL || 'https://radio.tonivecher.online', 'SITE_URL');
  const defaultBotDb = fs.existsSync('/var/lib/seobrat-bot')
    ? '/var/lib/seobrat-bot/seobrat.sqlite'
    : path.join(BOT_ROOT, 'data', 'seobrat.sqlite');

  const config = {
    telegramBotToken: String(env.TELEGRAM_BOT_TOKEN || '').trim(),
    ownerIds: parseOwnerIds(env.OWNER_IDS),

    siteUrl,
    radioApiBase: serviceUrl(env.RADIO_API_BASE || 'http://127.0.0.1:4321', 'RADIO_API_BASE'),
    radioDbPath: String(env.RADIO_DB_PATH || '').trim(),
    botDbPath: String(env.BOT_DB_PATH || defaultBotDb).trim(),

    ga4PropertyId: String(env.GA4_PROPERTY_ID || '').trim(),
    gscSiteUrl: String(env.GSC_SITE_URL || `${siteUrl}/`).trim(),
    googleSaJsonPath: String(env.GOOGLE_SA_JSON_PATH || '').trim(),

    yandexMetrikaId: String(env.YANDEX_METRIKA_ID || '').trim(),
    yandexOauthToken: String(env.YANDEX_OAUTH_TOKEN || '').trim(),
    yandexWebmasterHost: String(
      env.YANDEX_WEBMASTER_HOST || ''
    ).trim(),

    clarityProjectId: String(env.CLARITY_PROJECT_ID || '').trim(),
    clarityApiToken: String(env.CLARITY_API_TOKEN || '').trim(),

    bingApiKey: String(env.BING_API_KEY || '').trim(),
    psiApiKey: String(env.PSI_API_KEY || '').trim(),
    indexNowKey: String(env.INDEXNOW_KEY || '').trim(),

    gtmId: String(env.GTM_ID || '').trim(),
    gaMeasurementId: String(env.GA_MEASUREMENT_ID || '').trim(),

    expectedGoogleVerification: String(
      env.EXPECTED_GOOGLE_VERIFICATION || ''
    ).trim(),
    expectedYandexVerifications: parseCsvList(
      env.EXPECTED_YANDEX_VERIFICATIONS || ''
    ),
    expectedBingVerification: String(
      env.EXPECTED_BING_VERIFICATION || ''
    ).trim(),

    setupTelegramProfile: env.TELEGRAM_SETUP_PROFILE === '1',
    avatarPath: path.join(BOT_ROOT, 'assets', 'avatar.png'),
  };

  if (options.requireToken && !config.telegramBotToken) {
    throw new Error('TELEGRAM_BOT_TOKEN is required');
  }

  return config;
}
