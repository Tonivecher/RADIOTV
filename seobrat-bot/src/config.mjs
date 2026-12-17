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
  const source = String(raw || '6651163513');
  const ids = source
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((num) => Number.isSafeInteger(num) && num > 0);
  return ids.length > 0 ? Array.from(new Set(ids)) : [6651163513];
}

function parseCsvList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function trimTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

export function loadConfig(env = process.env, options = {}) {
  if (options.loadEnvFile !== false) {
    loadDotEnv(options.envPath || path.join(BOT_ROOT, '.env'), env);
  }

  const siteUrl = trimTrailingSlash(env.SITE_URL || 'https://radio.tonivecher.online');
  const defaultBotDb = fs.existsSync('/var/lib/seobrat-bot')
    ? '/var/lib/seobrat-bot/seobrat.sqlite'
    : path.join(BOT_ROOT, 'data', 'seobrat.sqlite');

  const config = {
    telegramBotToken: String(env.TELEGRAM_BOT_TOKEN || '').trim(),
    ownerIds: parseOwnerIds(env.OWNER_IDS),

    siteUrl,
    radioApiBase: trimTrailingSlash(env.RADIO_API_BASE || 'http://127.0.0.1:4321'),
    radioDbPath: String(env.RADIO_DB_PATH || '/opt/radiotv/server/radiotv.sqlite').trim(),
    botDbPath: String(env.BOT_DB_PATH || defaultBotDb).trim(),

    ga4PropertyId: String(env.GA4_PROPERTY_ID || '570796553').trim(),
    gscSiteUrl: String(env.GSC_SITE_URL || `${siteUrl}/`).trim(),
    googleSaJsonPath: String(env.GOOGLE_SA_JSON_PATH || '').trim(),

    yandexMetrikaId: String(env.YANDEX_METRIKA_ID || '115163349').trim(),
    yandexOauthToken: String(env.YANDEX_OAUTH_TOKEN || '').trim(),
    yandexWebmasterHost: String(
      env.YANDEX_WEBMASTER_HOST || 'https:radio.tonivecher.online:443'
    ).trim(),

    clarityProjectId: String(env.CLARITY_PROJECT_ID || 'zug0cjpv78').trim(),
    clarityApiToken: String(env.CLARITY_API_TOKEN || '').trim(),

    bingApiKey: String(env.BING_API_KEY || '').trim(),
    psiApiKey: String(env.PSI_API_KEY || '').trim(),
    indexNowKey: String(env.INDEXNOW_KEY || 'e84f9b2c71a04d6f8b3e5c1a9d7f204b').trim(),

    gtmId: String(env.GTM_ID || 'GTM-NW59WQ63').trim(),
    gaMeasurementId: String(env.GA_MEASUREMENT_ID || 'G-1T54JLWCZF').trim(),

    expectedGoogleVerification: String(
      env.EXPECTED_GOOGLE_VERIFICATION || '4IMjHpH5QoTZRp7WW3NoE8t0Mpn_621MCCEPfHXl2Bc'
    ).trim(),
    expectedYandexVerifications: parseCsvList(
      env.EXPECTED_YANDEX_VERIFICATIONS || 'ab1e1d55f4db0d5b,0e66ae678e5f18d4'
    ),
    expectedBingVerification: String(
      env.EXPECTED_BING_VERIFICATION || 'F01084DCC04BE874829D5CF0E6C83431'
    ).trim(),

    avatarPath: path.join(BOT_ROOT, 'assets', 'avatar.png'),
  };

  if (options.requireToken && !config.telegramBotToken) {
    throw new Error('TELEGRAM_BOT_TOKEN is required');
  }

  return config;
}
