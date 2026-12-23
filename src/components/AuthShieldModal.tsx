import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { translateApiError } from '../i18n/translations';
import { FloatPanel, StudioMotionScope } from './SpatialMotion';
import { UserSession } from '../types/radio';
import { authRequest, isUserSession } from '../utils/authRequest';
import { solvePowChallenge } from '../utils/pow';

interface AuthShieldModalProps {
  isOpen: boolean;
  currentSession: UserSession | null;
  onClose: () => void;
  onAuthenticated: (session: UserSession, isGuest?: boolean) => void;
}

const AVATAR_SWATCHES = [
  '#38BDF8',
  '#10B981',
  '#F59E0B',
  '#D97757',
  '#A3E635',
  '#C084FC',
  '#F43F5E',
];

export const AuthShieldModal: React.FC<AuthShieldModalProps> = ({
  isOpen,
  currentSession,
  onClose,
  onAuthenticated,
}) => {
  const { locale, t } = useI18n();
  const [callsign, setCallsign] = useState<string>(currentSession?.callsign || '');
  const [pin, setPin] = useState<string>('');
  const [avatarColor, setAvatarColor] = useState<string>(
    currentSession?.avatarColor || AVATAR_SWATCHES[0]
  );
  const [honeypot, setHoneypot] = useState<string>('');
  const [statusText, setStatusText] = useState<string>('');
  const [errorText, setErrorText] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const loginRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const focusTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isOpen) return;
    setCallsign(currentSession?.callsign || '');
    setAvatarColor(currentSession?.avatarColor || AVATAR_SWATCHES[0]);
    setPin('');
    setHoneypot('');
    setStatusText('');
    setErrorText('');
  }, [isOpen, currentSession]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus();
    setLoading(false);
    return () => {
      loginRef.current?.abort();
      loginRef.current = null;
      focusTimerRef.current = window.setTimeout(() => {
        focusTimerRef.current = null;
        previous?.focus({ preventScroll: true });
      }, 0);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const closeModal = () => {
    loginRef.current?.abort();
    loginRef.current = null;
    onClose();
  };

  const performLogin = async (targetCallsign: string, targetPin: string, guest = false) => {
    if (loginRef.current) return;
    const controller = new AbortController();
    loginRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setErrorText('');
    setStatusText(t.auth.statusConnecting);
    try {
      const { response: chRes, data: chData } = await authRequest('/api/auth/challenge', { signal });
      if (!chRes.ok || typeof chData.prefix !== 'string' || typeof chData.challengeId !== 'string') {
        throw new Error('Challenge unavailable');
      }

      setStatusText(t.auth.statusVerifying);
      const pow = await solvePowChallenge(chData.prefix, typeof chData.difficulty === 'number' ? chData.difficulty : 3, signal);

      setStatusText(t.auth.statusFinishing);
      const { response: loginRes, data: loginData } = await authRequest(guest ? '/api/auth/guest' : '/api/auth/login', {
        signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callsign: targetCallsign,
          pin: targetPin,
          avatarColor,
          challengeId: chData.challengeId,
          nonce: pow.nonce,
          websiteHoneypot: honeypot,
        }),
      });

      signal.throwIfAborted();
      if (!loginRes.ok || !isUserSession(loginData.session)) {
        setErrorText(translateApiError(loginData.error, locale) || t.auth.authFailed);
        setStatusText('');
        return;
      }

      onAuthenticated(loginData.session, Boolean(loginData.isGuest ?? guest));
      onClose();
    } catch {
      if (signal.aborted) return;
      setStatusText('');
      setErrorText(t.auth.networkFailed);
    } finally {
      if (loginRef.current === controller) {
        loginRef.current = null;
        setLoading(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = callsign.trim();
    if (cleaned.length < 2) {
      setErrorText(t.auth.shortCallsign);
      return;
    }
    await performLogin(cleaned, pin.trim());
  };

  const handleQuickSelector = async () => {
    await performLogin('', '', true);
  };

  return (
    <div
      ref={dialogRef}
      className="auth-modal-backdrop"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeModal();
          return;
        }
        if (e.key !== 'Tab') {
          return;
        }
        const controls = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not([aria-hidden="true"]):not(:disabled)'
          )
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t.auth.dialogAria}
    >
      <StudioMotionScope>
        <FloatPanel className="auth-modal" depth={0.6}>
        <div className="auth-modal__top">
          <div>
            <span className="auth-modal__code">{t.carTag}</span>
            <h2 className="auth-modal__title">{t.auth.title}</h2>
          </div>
          <button type="button" className="auth-modal__close" aria-label={t.auth.closeAria} onClick={closeModal}>
            ×
          </button>
        </div>

        <p className="auth-modal__desc">{t.auth.desc}</p>

        <form className="auth-modal__form" onSubmit={handleSubmit}>
          {/* Honeypot field hidden from humans */}
          <input
            type="text"
            name="website_url_confirm"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            className="auth-honeypot"
            aria-hidden="true"
          />

          <label className="auth-field">
            <span className="auth-field__label">{t.auth.callsignLabel}</span>
            <input
              type="text"
              className="auth-field__input"
              placeholder={t.auth.callsignPlaceholder}
              maxLength={20}
              value={callsign}
              onChange={(e) => setCallsign(e.target.value)}
              required
            />
          </label>

          <label className="auth-field">
            <span className="auth-field__label">{t.auth.pinLabel}</span>
            <input
              type="password"
              inputMode="numeric"
              className="auth-field__input"
              placeholder={t.auth.pinPlaceholder}
              required
              minLength={6}
              maxLength={16}
              pattern="[0-9]{6,16}"
              autoComplete="current-password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>

          <div className="auth-field">
            <span className="auth-field__label">{t.auth.colorLabel}</span>
            <div className="auth-swatches">
              {AVATAR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`auth-swatch ${avatarColor === hex ? 'is-selected' : ''}`}
                  style={{ backgroundColor: hex }}
                  onClick={() => setAvatarColor(hex)}
                  aria-label={t.auth.colorAria(hex)}
                  aria-pressed={avatarColor === hex}
                />
              ))}
            </div>
          </div>

          {statusText && <div className="auth-status-box" role="status">{statusText}</div>}
          {errorText && <div className="auth-error-box" role="alert">{errorText}</div>}

          <div className="auth-modal__actions">
            <button type="submit" className="auth-submit-btn" disabled={loading}>
              {loading ? t.auth.signingIn : t.auth.submit}
            </button>
            <button
              type="button"
              className="auth-guest-btn"
              disabled={loading}
              onClick={handleQuickSelector}
            >
              {t.auth.guestBtn}
            </button>
          </div>
        </form>
        </FloatPanel>
      </StudioMotionScope>
    </div>
  );
};
