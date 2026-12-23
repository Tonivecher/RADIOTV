import { useCallback, useEffect, useRef, useState } from 'react';
import { UI_STRINGS, getCurrentLocale, translateApiError } from '../i18n/translations';
import { UserSession } from '../types/radio';
import { authRequest, isUserSession } from '../utils/authRequest';
import { safeStorage } from '../utils/storage';

const SESSION_STORAGE_KEY = 'radiotv_session';

function loadStoredSession(): UserSession | null {
  try {
    const raw = safeStorage.getItem(SESSION_STORAGE_KEY);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return isUserSession(value) ? value : null;
  } catch {
    return null;
  }
}

export function useRadioSession() {
  const [session, setSession] = useState<UserSession | null>(loadStoredSession);
  const sessionRef = useRef(session);
  const validatedTokenRef = useRef<string | null>(null);
  const sessionOperationRef = useRef<AbortController | null>(null);
  const lifetimeRef = useRef<AbortController | null>(null);
  const sessionInFlight = useRef<Promise<UserSession> | null>(null);
  const actionsInFlight = useRef(new Set<string>());
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const controller = new AbortController();
    lifetimeRef.current = controller;
    return () => {
      controller.abort();
      sessionOperationRef.current?.abort();
    };
  }, []);

  const clearSession = useCallback(() => {
    sessionOperationRef.current?.abort();
    sessionInFlight.current = null;
    validatedTokenRef.current = null;
    sessionRef.current = null;
    setSession(null);
    safeStorage.removeItem(SESSION_STORAGE_KEY);
    setAuthModalOpen(true);
  }, []);

  const handleAuthenticated = useCallback((newSession: UserSession) => {
    if (!isUserSession(newSession)) return;
    sessionOperationRef.current?.abort();
    sessionInFlight.current = null;
    validatedTokenRef.current = newSession.token;
    sessionRef.current = newSession;
    setSession(newSession);
    safeStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(newSession));
  }, []);

  const ensureSession = useCallback(async (): Promise<UserSession> => {
    if (sessionInFlight.current) {
      return sessionInFlight.current;
    }

    const saved = sessionRef.current;
    if (saved && validatedTokenRef.current === saved.token) return saved;
    const controller = new AbortController();
    sessionOperationRef.current = controller;
    const { signal } = controller;

    const job = (async () => {
      const errCopy = UI_STRINGS[getCurrentLocale()].errors;
      if (saved) {
        const { response } = await authRequest('/api/auth/me', {
          headers: { Authorization: `Bearer ${saved.token}` }, signal,
        });
        if (response.status === 401) {
          if (sessionRef.current?.token === saved.token) clearSession();
          throw new Error(errCopy.sessionExpired);
        }
        if (!response.ok) throw new Error(errCopy.sessionCheckFailed);
        if (sessionRef.current?.token !== saved.token) throw new DOMException('Session changed', 'AbortError');
        validatedTokenRef.current = saved.token;
        return saved;
      }

      const { response: challengeRes, data: challenge } = await authRequest('/api/auth/challenge', { signal });
      if (!challengeRes.ok || typeof challenge.prefix !== 'string' || typeof challenge.challengeId !== 'string') {
        throw new Error(errCopy.guestStartFailed);
      }
      const difficulty = typeof challenge.difficulty === 'number' ? challenge.difficulty : 3;
      const { solvePowChallenge } = await import('../utils/pow');
      signal.throwIfAborted();
      const solved = await solvePowChallenge(challenge.prefix, difficulty, signal);
      const { response, data } = await authRequest('/api/auth/guest', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: challenge.challengeId, nonce: solved.nonce }),
      });
      if (!response.ok || !isUserSession(data.session)) {
        throw new Error(translateApiError(data.error) || errCopy.signInFailed);
      }

      signal.throwIfAborted();
      handleAuthenticated(data.session);
      return data.session;
    })();

    sessionInFlight.current = job;
    try {
      return await job;
    } catch (error) {
      // A newer manual login supersedes an unfinished guest request.
      const current = sessionRef.current;
      if (signal.aborted && current && current.token !== saved?.token) return current;
      throw error;
    } finally {
      if (sessionInFlight.current === job) sessionInFlight.current = null;
      if (sessionOperationRef.current === controller) sessionOperationRef.current = null;
    }
  }, [clearSession, handleAuthenticated]);

  const postAction = useCallback(
    async <T = Record<string, unknown>>(key: string, url: string, body: object): Promise<T> => {
      const errCopy = UI_STRINGS[getCurrentLocale()].errors;
      if (actionsInFlight.current.has(key)) {
        throw new Error(errCopy.actionInFlight);
      }
      actionsInFlight.current.add(key);
      try {
        const activeUser = await ensureSession();
        const { response: res, data } = await authRequest(url, {
          signal: lifetimeRef.current?.signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeUser.token}`,
          },
          body: JSON.stringify(body),
        });
        if (res.status === 401 && sessionRef.current?.token === activeUser.token) {
          clearSession();
        }
        if (!res.ok || data.ok !== true) {
          throw new Error(translateApiError(data.error) || errCopy.actionFailed);
        }
        return data as T;
      } catch (error) {
        if (error instanceof TypeError || (error as Error)?.name === 'TimeoutError') {
          throw new Error(errCopy.connectionLost);
        }
        throw error;
      } finally {
        actionsInFlight.current.delete(key);
      }
    },
    [clearSession, ensureSession]
  );

  return {
    session,
    sessionRef,
    authModalOpen,
    setAuthModalOpen,
    clearSession,
    ensureSession,
    postAction,
    handleAuthenticated,
  };
}
