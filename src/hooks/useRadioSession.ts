import { useCallback, useRef, useState } from 'react';
import { UI_STRINGS, getCurrentLocale, translateApiError } from '../i18n/translations';
import { UserSession } from '../types/radio';
import { solvePowChallenge } from '../utils/pow';
import { safeStorage } from '../utils/storage';

const SESSION_STORAGE_KEY = 'radiotv_session';

function loadStoredSession(): UserSession | null {
  try {
    const raw = safeStorage.getItem(SESSION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UserSession) : null;
  } catch {
    return null;
  }
}

export function useRadioSession() {
  const [session, setSession] = useState<UserSession | null>(loadStoredSession);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const sessionInFlight = useRef<Promise<UserSession> | null>(null);
  const actionsInFlight = useRef(new Set<string>());
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);

  const clearSession = useCallback(() => {
    sessionRef.current = null;
    setSession(null);
    safeStorage.removeItem(SESSION_STORAGE_KEY);
    setAuthModalOpen(true);
  }, []);

  const handleAuthenticated = useCallback((newSession: UserSession) => {
    sessionRef.current = newSession;
    setSession(newSession);
    safeStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(newSession));
  }, []);

  const ensureSession = useCallback(async (): Promise<UserSession> => {
    if (sessionInFlight.current) {
      return sessionInFlight.current;
    }

    const job = (async () => {
      const saved = sessionRef.current;
      if (saved?.token) {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${saved.token}` },
        });
        const errCopy = UI_STRINGS[getCurrentLocale()].errors;
        if (res.status === 401) {
          clearSession();
          throw new Error(errCopy.sessionExpired);
        }
        if (!res.ok) {
          throw new Error(errCopy.sessionCheckFailed);
        }
        return saved;
      }

      const errCopy = UI_STRINGS[getCurrentLocale()].errors;
      const challengeRes = await fetch('/api/auth/challenge');
      if (!challengeRes.ok) {
        throw new Error(errCopy.guestStartFailed);
      }
      const challenge = await challengeRes.json();
      const solved = await solvePowChallenge(challenge.prefix, challenge.difficulty || 3);
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          nonce: solved.nonce,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.session?.token) {
        throw new Error(translateApiError(data.error) || errCopy.signInFailed);
      }

      const user: UserSession = data.session;
      handleAuthenticated(user);
      return user;
    })();

    sessionInFlight.current = job;
    try {
      return await job;
    } finally {
      sessionInFlight.current = null;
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
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeUser.token}`,
          },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          clearSession();
        }
        if (!res.ok || data.ok !== true) {
          throw new Error(translateApiError(data.error) || errCopy.actionFailed);
        }
        return data as T;
      } catch (error) {
        if (error instanceof TypeError) {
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
