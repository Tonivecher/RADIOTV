#!/usr/bin/env node

const INDEXNOW_ENDPOINTS = [
  'https://api.indexnow.org/indexnow',
  'https://yandex.com/indexnow',
];

const PAYLOAD = {
  host: 'radio.tonivecher.online',
  key: 'e84f9b2c71a04d6f8b3e5c1a9d7f204b',
  keyLocation: 'https://radio.tonivecher.online/e84f9b2c71a04d6f8b3e5c1a9d7f204b.txt',
  urlList: [
    'https://radio.tonivecher.online/',
    'https://radio.tonivecher.online/?lang=ru',
  ],
};

async function pingEndpoint(endpoint) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(PAYLOAD),
    });
    const text = (await response.text()).trim();
    console.log(`[IndexNow] ${endpoint} -> HTTP ${response.status}${text ? ` | ${text}` : ''}`);
    return response.ok;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[IndexNow] ${endpoint} -> ERROR | ${message}`);
    return false;
  }
}

async function main() {
  const results = await Promise.all(INDEXNOW_ENDPOINTS.map(pingEndpoint));
  if (results.some((ok) => !ok)) {
    process.exitCode = 1;
  }
}

main();
