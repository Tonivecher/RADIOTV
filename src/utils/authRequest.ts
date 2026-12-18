import type { UserSession } from '../types/radio';

export async function authRequest(
  url: string,
  init: RequestInit = {},
  timeoutMs = 12000
): Promise<{ response: Response; data: Record<string, unknown> & { error?: string } }> {
  const operation = new AbortController();
  const cancel = () => operation.abort(init.signal?.reason);
  if (init.signal?.aborted) cancel();
  init.signal?.addEventListener('abort', cancel, { once: true });
  const timer = window.setTimeout(
    () => operation.abort(new DOMException('Request timed out', 'TimeoutError')),
    timeoutMs
  );
  try {
    operation.signal.throwIfAborted();
    const response = await fetch(url, { ...init, signal: operation.signal });
    const parsed: unknown = await response.json().catch((error) => {
      operation.signal.throwIfAborted();
      if (response.ok) throw error;
      return null;
    });
    operation.signal.throwIfAborted();
    const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : {};
    return { response, data: { ...data, error: typeof data.error === 'string' ? data.error : undefined } };
  } finally {
    init.signal?.removeEventListener('abort', cancel);
    window.clearTimeout(timer);
  }
}

export function isUserSession(value: unknown): value is UserSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<UserSession>;
  return (typeof session.id === 'string' || typeof session.id === 'number') &&
    typeof session.callsign === 'string' && typeof session.avatarColor === 'string' &&
    typeof session.token === 'string' && session.token.length > 0 &&
    typeof session.powVerified === 'boolean';
}
