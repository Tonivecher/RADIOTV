export async function solvePowChallenge(
  prefix: string, difficulty = 3, signal?: AbortSignal
): Promise<{ nonce: string; hash: string; elapsedMs: number }> {
  if (typeof prefix !== 'string' || !prefix || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 4) {
    throw new Error('Invalid proof-of-work challenge');
  }
  const encoder = new TextEncoder();
  const subtle = globalThis.crypto?.subtle;
  let fallbackSha256: ((bytes: Uint8Array) => string) | null = null;
  if (!subtle) {
    ({ sha256: fallbackSha256 } = await import('./sha256'));
    signal?.throwIfAborted();
  }
  const start = performance.now();
  const targetPrefix = '0'.repeat(difficulty);

  for (let counter = 0; counter < 250000; counter++) {
    signal?.throwIfAborted();
    const nonce = counter.toString(36);
    const bytes = encoder.encode(prefix + nonce);
    const hash = subtle
      ? Array.from(new Uint8Array(await subtle.digest('SHA-256', bytes)),
          (value) => value.toString(16).padStart(2, '0')).join('')
      : fallbackSha256!(bytes);
    signal?.throwIfAborted();
    if (hash.startsWith(targetPrefix)) return { nonce, hash, elapsedMs: Math.round(performance.now() - start) };
    if (!subtle && counter % 256 === 255) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('Proof-of-work search exhausted');
}

export function formatTimecode(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}
