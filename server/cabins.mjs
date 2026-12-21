import { readFileSync, statSync } from 'node:fs';

const file = process.env.RADIOTV_AFFILIATE_LINKS || new URL('./affiliate-links.json', import.meta.url);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
let cached;

// Publish a complete snapshot. A partial write must never produce a redirect.
export function readAffiliateLinks() {
  const { mtimeMs, size, ino } = statSync(file);
  if (cached && cached.mtimeMs === mtimeMs && cached.size === size && cached.ino === ino) return cached;
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const links = new Map();
  const promos = Object.create(null);
  for (const [slug, entry] of Object.entries(config)) {
    if (!slugPattern.test(slug) || typeof entry?.url !== 'string' || !URL.canParse(entry.url)) continue;
    const url = new URL(entry.url);
    if (url.protocol !== 'https:' || url.username || url.password) continue;
    links.set(slug, url.href);
    const code = typeof entry.promoCode === 'string' ? entry.promoCode.trim() : '';
    if (code) promos[slug] = code;
  }
  cached = { mtimeMs, size, ino, links, promos };
  return cached;
}

export function clickParams(params) {
  const cabin = params.get('cabin');
  const step = params.get('step');
  const locale = params.get('locale');
  if (['cabin', 'step', 'locale'].some(key => params.getAll(key).length > 1)) return null;
  if (cabin !== null && !/^[1-7]$/.test(cabin)) return null;
  if (step !== null && (!cabin || cabin === '7' || !/^[1-4]$/.test(step))) return null;
  if (step === '4' && (cabin === '3' || cabin === '5')) return null;
  if (locale !== null && locale !== 'ru' && locale !== 'en') return null;
  return { cabin: cabin === null ? null : Number(cabin), step, locale };
}
