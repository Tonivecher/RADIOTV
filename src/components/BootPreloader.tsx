import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReducedMotion } from 'framer-motion';
import { useI18n } from '../i18n/I18nContext';
import { safeStorage } from '../utils/storage';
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
  playing: boolean;
  onTogglePlay: () => void;
  entered: boolean;
  onCancel: (wasPlaying: boolean, wasEntered: boolean) => void;
  onReveal: (animate: boolean) => void;
  onComplete?: () => void;
}

const MOTION_KEY = 'radiotv_intro_motion';
const icons = {
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l12 8-12 8Z',
  hide: 'M3 3l18 18M9 5.6A10 10 0 0 1 12 5c6 0 10 7 10 7a21 21 0 0 1-3 3.8M6 7c-2.5 2-4 5-4 5s4 7 10 7a10 10 0 0 0 5-1.3M10 10a3 3 0 0 0 4 4',
  show: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  back: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  close: 'M6 6l12 12M6 18 18 6',
  sound: 'M3 9h4l5-4v14l-5-4H3ZM16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12',
  muted: 'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  );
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
  playing,
  onTogglePlay,
  entered,
  onCancel,
  onReveal,
  onComplete,
}: BootPreloaderProps) {
  const [fontsReady, setFontsReady] = useState(false);
  const [fontError, setFontError] = useState('');
  const [fontRetry, setFontRetry] = useState(0);
  const [posterReady, setPosterReady] = useState(false);
  const [posterError, setPosterError] = useState('');
  const [posterRetry, setPosterRetry] = useState(0);
  const [phase, setPhase] = useState<'closed' | 'riding' | 'opening'>('closed');
  const [starting, setStarting] = useState(false);
  const [entryError, setEntryError] = useState('');

  const [clean, setClean] = useState(false);
  const [moved, setMoved] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const [motion, setMotion] = useState(() => safeStorage.getItem(MOTION_KEY));
  const attempt = useRef(0);
  const previous = useRef({ playing, entered });
  const eye = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const entering = useRef(false);
  const revealed = useRef(false);
  const readyRef = useRef(false);

  const reducedMotion = Boolean(useReducedMotion());
  const still = motion === 'off' || (motion !== 'on' && reducedMotion);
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

  const reveal = (animate: boolean) => {
    if (revealed.current) return;
    revealed.current = true;
    ++attempt.current;
    onReveal(animate && !clean);
    if (!animate) {
      onComplete?.();
      return;
    }
    setPhase('opening');
  };

  useEffect(() => {
    if (busy && !clean) cancel.current?.focus({ preventScroll: true });
  }, [busy, clean]);

  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;
  const arrive = () => {
    if (entering.current && phase === 'riding') reveal(!still);
  };
  const arriveRef = useRef(arrive);
  arriveRef.current = arrive;
  useEffect(() => {
    if (phase === 'closed') return;
    // Keep an exit even if canvas drawing is unavailable or the tab stops receiving frames.
    const timer = window.setTimeout(() => {
      if (phase === 'opening') completeRef.current?.();
      else arriveRef.current();
    }, phase === 'opening' ? 680 : 3100);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const reset = () => {
    if (revealed.current) return;
    ++attempt.current;
    if (entering.current) onCancel(previous.current.playing, previous.current.entered);
    entering.current = false;
    setStarting(false);
    setPhase('closed');
    setEntryError('');
    setResetToken((n) => n + 1);
    setClean(false);
    eye.current?.focus({ preventScroll: true });
  };

  const enter = async (withSound: boolean, fromScroll = false) => {
    if (!readyRef.current || entering.current || revealed.current) return;
    const token = ++attempt.current;
    previous.current = { playing, entered };
    entering.current = true;
    setStarting(true);
    setEntryError('');
    try {
      const acceptance = onEnterEther(withSound);
      if (!still) prepareSensorPermission();
      let accepted = await acceptance;
      if (token !== attempt.current) return;
      if (accepted === false && fromScroll && withSound) {
        accepted = await onEnterEther(false);
      }
      if (token !== attempt.current) return;
      if (accepted === false) throw new Error('Playback not ready');
      if (still) reveal(false);
      else setPhase('riding');
    } catch {
      if (token !== attempt.current) return;
      reset();
      setEntryError(t.boot.entryError);
    } finally {
      if (token === attempt.current) setStarting(false);
    }
  };

  // Activating a door button can remove the focused element before the ride ends.
  const escape = useRef<() => void>(() => {});
  escape.current = () => {
    if (clean) setClean(false);
    else if (busy || moved) reset();
    else reveal(false);
  };
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      escape.current();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, []);

  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const controls = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input')
    ).filter((el) => !el.closest('[inert]') && el.getClientRects().length);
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
      fastForward={phase === 'riding'}
      still={still}
      clean={clean}
      resetToken={resetToken}
      onReset={reset}
      onMoved={setMoved}
      onArrive={arrive}
      onCueClick={ready && !busy ? () => void enter(true, false) : undefined}
      onUnlock={() => void enter(true, true)}
      onKeyDown={handleDialogKeyDown}
      ariaBusy={!ready || busy}
    >
      <div className="moscow-intro__toolbar">
        <div className="metro-tools" inert={clean}>
          {(busy || moved) && (
            <button ref={cancel} type="button" className="metro-glass metro-reset" onClick={reset}>
              <Icon name="back" />{busy ? t.boot.cancel : t.boot.rewind}
            </button>
          )}
          <LanguageSwitcher variant="preloader" />
          <button type="button" className="metro-glass metro-motion"
            aria-label={still ? t.boot.resume : t.boot.stop} title={still ? t.boot.resume : t.boot.stop}
            onClick={() => {
              const next = still ? 'on' : 'off';
              safeStorage.setItem(MOTION_KEY, next);
              setMotion(next);
              if (!still && busy) reveal(false);
            }}>
            <Icon name={still ? 'play' : 'pause'} />
          </button>
        </div>
        <button ref={eye} type="button" className="metro-glass metro-eye"
          aria-label={clean ? t.boot.show : t.boot.hide} title={clean ? t.boot.show : t.boot.hide}
          onClick={() => setClean((value) => !value)}>
          <Icon name={clean ? 'show' : 'hide'} />
        </button>
        <button type="button" className="metro-glass metro-skip" inert={clean}
          aria-label={t.boot.skip} title={t.boot.skip} onClick={() => reveal(false)}>
          <span>{t.boot.skip}</span><Icon name="close" />
        </button>
      </div>

      {/* Hidden/accessible progressbar for screen readers & tests */}
      <div
        className="moscow-intro__sr-only"
        role="progressbar"
        aria-label={t.boot.readinessAria}
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={completedCount}
      />

      <div className="moscow-intro__corner-actions" inert={clean || starting || phase === 'opening'}>
        {phase === 'riding' ? (
          <button type="button" className="metro-audio" onClick={onTogglePlay}
            aria-label={playing ? t.hero.pauseAria : t.hero.playAria}>
            <Icon name={playing ? 'sound' : 'muted'} />
            {playing ? t.hero.pauseAria : t.hero.playAria}
          </button>
        ) : ready ? (
          <>
            <button
              type="button"
              className="moscow-intro__primary"
              disabled={busy}
              onClick={() => void enter(true, false)}
            >
              <Icon name="sound" />{t.boot.enterSound}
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
              <Icon name="muted" />{t.boot.enterMuted}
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
        <div className="moscow-intro__error" role="alert" inert={clean}>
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
