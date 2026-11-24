import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReducedMotion } from 'framer-motion';
import { useI18n } from '../i18n/I18nContext';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useSpatialMotion } from './SpatialMotion';
import MetroHero from './ui/scroll-locked-video-hero';
import '../styles/boot-preloader.css';

interface BootPreloaderProps {
  isStateLoaded: boolean;
  isAudioReady: boolean;
  isVideoReady: boolean;
  errorText?: string;
  needsGesture: boolean;
  onPrepare: () => void;
  onRetry: () => void;
  onEnterEther: (withSound: boolean) => boolean | void | Promise<boolean | void>;
  onReveal?: () => void;
  onComplete?: () => void;
}

const POSTER = '/media/evening-poster.jpg';

export function BootPreloader({
  isStateLoaded,
  isAudioReady,
  isVideoReady,
  errorText,
  needsGesture,
  onPrepare,
  onRetry,
  onEnterEther,
  onReveal,
  onComplete,
}: BootPreloaderProps) {
  const [fontsReady, setFontsReady] = useState(false);
  const [fontError, setFontError] = useState('');
  const [fontRetry, setFontRetry] = useState(0);
  const [posterReady, setPosterReady] = useState(false);
  const [posterError, setPosterError] = useState('');
  const [posterRetry, setPosterRetry] = useState(0);
  const [phase, setPhase] = useState<'closed' | 'opening'>('closed');
  const [starting, setStarting] = useState(false);
  const [entryError, setEntryError] = useState('');

  const primaryButton = useRef<HTMLButtonElement>(null);
  const entering = useRef(false);
  const revealed = useRef(false);
  const completed = useRef(false);
  const readyRef = useRef(false);

  const reducedMotion = Boolean(useReducedMotion());
  const { t } = useI18n();
  const { prepareSensorPermission } = useSpatialMotion();

  useEffect(() => {
    let active = true;
    setFontsReady(false);
    setFontError('');
    // Never deadlock mobile Safari or background tabs if a font face load stalls: allow entry after 2.2s grace.
    const fallbackTimer = window.setTimeout(() => {
      if (active) {
        setFontsReady(true);
        setFontError('');
      }
    }, 2200);

    const load = async () => {
      try {
        const link = document.querySelector<HTMLLinkElement>('#radio-fonts');
        if (!link) {
          throw new Error('Font stylesheet missing');
        }
        if (fontRetry) {
          await new Promise<void>((resolve, reject) => {
            const copy = link.cloneNode() as HTMLLinkElement;
            const url = new URL(link.href);
            url.searchParams.set('retry', String(fontRetry));
            copy.href = url.href;
            copy.media = 'all';
            copy.onload = () => {
              link.remove();
              resolve();
            };
            copy.onerror = () => {
              copy.remove();
              reject(new Error('Font stylesheet unavailable'));
            };
            document.head.append(copy);
          });
        } else {
          if (!link.sheet) {
            await new Promise<void>((resolve, reject) => {
              link.addEventListener('load', () => resolve(), { once: true });
              link.addEventListener(
                'error',
                () => reject(new Error('Font stylesheet unavailable')),
                { once: true }
              );
              if (link.sheet) {
                resolve();
              }
            });
          }
          link.media = 'all';
        }

        let loaded = false;
        for (let attempt = 0; attempt < 3 && active; attempt++) {
          await document.fonts.ready;
          try {
            const faces = await Promise.all([
              document.fonts.load('200 28px "PP Editorial Old"', 'ToniVecherRadio 0123456789'),
              document.fonts.load('300 28px "PP Editorial Old"', 'Вагон Три волны Звук'),
              document.fonts.load('400 16px "Lay Grotesk Trial"', 'ToniVecherRadio 0123456789'),
              document.fonts.load('500 20px "Lay Grotesk Trial"', 'DeepTech Live'),
              document.fonts.load('400 20px Manrope', 'Основной'),
              document.fonts.load('500 20px Manrope', 'Настройте звук'),
              document.fonts.load('400 16px Inter', 'Музыка на вечер'),
            ]);
            loaded = faces.every(
              (group) =>
                group.length > 0 && group.every((face) => face.status === 'loaded')
            );
          } catch {
            loaded = false;
          }
          if (loaded) {
            break;
          }
          if (attempt < 2) {
            await new Promise<void>((resolve) =>
              window.setTimeout(resolve, 150 * (attempt + 1))
            );
          }
        }
        if (active) {
          setFontsReady(true);
          setFontError('');
        }
      } catch {
        // Fallback fonts (system-ui / Manrope / Inter) keep typography legible; never block radio entry.
        if (active) {
          setFontsReady(true);
          setFontError('');
        }
      } finally {
        window.clearTimeout(fallbackTimer);
      }
    };

    void load();
    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
    };
  }, [fontRetry]);

  useEffect(() => {
    let active = true;
    setPosterReady(false);
    setPosterError('');
    const poster = new Image();
    // Background still image must never deadlock entry to music on iOS/background tabs.
    const fallbackTimer = window.setTimeout(() => {
      if (active) {
        setPosterReady(true);
        setPosterError('');
      }
    }, 1800);

    poster.onload = () => {
      window.clearTimeout(fallbackTimer);
      if (active) {
        setPosterReady(true);
        setPosterError('');
      }
      void poster.decode().catch(() => {});
    };

    poster.onerror = () => {
      window.clearTimeout(fallbackTimer);
      if (active) {
        setPosterReady(true);
        setPosterError('');
      }
    };

    poster.src = POSTER;
    return () => {
      active = false;
      poster.onload = null;
      poster.onerror = null;
      window.clearTimeout(fallbackTimer);
    };
  }, [posterRetry]);

  const resources = [
    { label: t.boot.resVisuals, ready: fontsReady && posterReady && isVideoReady },
    { label: t.boot.resBroadcast, ready: isStateLoaded },
    { label: t.boot.resAudio, ready: isAudioReady },
  ];
  const error = errorText || fontError || posterError;
  const ready = resources.every((item) => item.ready) && !error;
  readyRef.current = ready;
  const busy = starting || phase !== 'closed';
  const completedCount = resources.filter((item) => item.ready).length;
  const loadPct = Math.round((completedCount / 3) * 100);

  const finishUnmount = () => {
    if (completed.current) return;
    completed.current = true;
    if (!revealed.current) {
      revealed.current = true;
      onReveal?.();
    }
    onComplete?.();
  };

  const enter = async (withSound: boolean, fromScroll = false) => {
    if (!readyRef.current || entering.current) {
      return;
    }
    entering.current = true;
    setStarting(true);
    setEntryError('');
    try {
      const acceptance = onEnterEther(withSound);
      prepareSensorPermission();
      let accepted = await acceptance;
      if (accepted === false && fromScroll && withSound) {
        accepted = await onEnterEther(false);
      }
      if (accepted === false) {
        throw new Error('Playback not ready');
      }
      if (!revealed.current) {
        revealed.current = true;
        onReveal?.();
      }
      setPhase('opening');
      window.setTimeout(finishUnmount, reducedMotion ? 80 : 940);
    } catch {
      entering.current = false;
      setEntryError(t.boot.entryError);
    } finally {
      setStarting(false);
    }
  };

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') {
      return;
    }
    const controls = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    );
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first) {
      e.preventDefault();
      e.currentTarget.focus();
      return;
    }
    if (
      e.shiftKey &&
      (document.activeElement === first || document.activeElement === e.currentTarget)
    ) {
      e.preventDefault();
      last.focus();
    } else if (
      !e.shiftKey &&
      (document.activeElement === last || document.activeElement === e.currentTarget)
    ) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <MetroHero
      className={`moscow-intro moscow-intro--${phase}`}
      title={t.boot.title}
      scrollHint={ready ? t.boot.openDoors : t.boot.loadingPct(loadPct)}
      scrollSubHint={ready ? t.boot.subReady : t.boot.subLoading}
      tagline={t.boot.tagline}
      canUnlock={ready}
      fastForward={phase === 'opening'}
      onCueClick={ready && !busy ? () => void enter(true, false) : undefined}
      onUnlock={() => void enter(true, true)}
      onKeyDown={handleDialogKeyDown}
      ariaBusy={!ready || busy}
    >
      <LanguageSwitcher variant="preloader" />

      {/* Hidden/accessible progressbar for screen readers & tests */}
      <div
        className="moscow-intro__sr-only"
        role="progressbar"
        aria-label={t.boot.readinessAria}
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={completedCount}
      />

      {/* Discreet bottom-left corner controls matching the bottom-right signature */}
      <div className="moscow-intro__corner-actions">
        {ready ? (
          <>
            <button
              ref={primaryButton}
              type="button"
              className="moscow-intro__primary"
              disabled={busy}
              onClick={() => void enter(true, false)}
            >
              {t.boot.enterSound}
            </button>
            <span className="moscow-intro__corner-sep" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              className="moscow-intro__secondary"
              disabled={busy}
              onClick={() => void enter(false, false)}
            >
              {t.boot.enterMuted}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="moscow-intro__prepare"
            disabled={busy}
            onClick={onPrepare}
          >
            {needsGesture ? t.boot.wakeAudio : t.boot.preparingPct(loadPct)}
          </button>
        )}
      </div>

      {(error || entryError) && (
        <div className="moscow-intro__error" role="alert">
          <p>{error || entryError}</p>
          {error && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!fontsReady) setFontRetry((v) => v + 1);
                if (!posterReady) setPosterRetry((v) => v + 1);
                onRetry();
              }}
            >
              {t.retryLoad}
            </button>
          )}
        </div>
      )}
    </MetroHero>,
    document.body
  );
}
