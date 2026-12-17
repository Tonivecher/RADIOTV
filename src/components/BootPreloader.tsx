import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReducedMotion } from 'framer-motion';
import { useI18n } from '../i18n/I18nContext';
import { safeStorage } from '../utils/storage';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useSpatialMotion } from './SpatialMotion';
import { sceneParts, type ResourceState, type SceneLoad } from '../utils/boot';
import MetroHero, { type FrameLoad } from './ui/scroll-locked-video-hero';
import '../styles/boot-preloader.css';

interface BootPreloaderProps {
  isStateLoaded: boolean;
  isAudioReady: boolean;
  scene: SceneLoad | null;
  studioVideo: ResourceState;
  channelId: string;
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

const FIRST_VISIT = 'radiotv_intro_loaded';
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

export function BootPreloader({
  isStateLoaded,
  isAudioReady,
  scene, studioVideo, channelId,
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
  const [firstVisit] = useState(() => !safeStorage.getItem(FIRST_VISIT));
  const [fonts, setFonts] = useState<ResourceState>('loading');
  const [poster, setPoster] = useState<boolean | null>(null);
  const [frames, setFrames] = useState<FrameLoad>({ loaded: 0, failed: 0, total: 1 });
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
  const { t, locale } = useI18n();
  const { prepareSensorPermission } = useSpatialMotion();

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const faces = await Promise.all([
          document.fonts.load('200 28px "PP Editorial Old"', 'ToniVecherRadio 0123456789'),
          document.fonts.load('300 28px "PP Editorial Old"', 'Вагон Три волны Звук'),
          document.fonts.load('400 16px "Lay Grotesk Trial"', 'ToniVecherRadio 0123456789'),
          document.fonts.load('500 16px Inter', 'Музыка на вечер'),
        ]);
        if (active) setFonts(faces.every(group => group.length && group.every(face => face.status === 'loaded')) ? 'ready' : 'fallback');
      } catch {
        if (active) setFonts('fallback');
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  const labels = t.boot.parts;
  const visuals: Array<[string, ResourceState]> = [
    [labels.fonts, fonts],
    [labels.poster, poster === null ? 'loading' : poster ? 'ready' : 'fallback'],
    ...(scene
      ? sceneParts.map((name): [string, ResourceState] => [labels[name], scene[name]])
      : [[labels.video, studioVideo] as [string, ResourceState]]),
  ];
  const resources: Array<[string, ResourceState]> = [
    ...visuals,
    [t.boot.resBroadcast, isStateLoaded ? 'ready' : 'loading'],
    [t.boot.resAudio, isAudioReady ? 'ready' : 'loading'],
  ];
  // Equal shares per startup component. The carriage contributes one share
  // continuously as its frames decode. Failed resources never earn credit.
  const available = resources.filter(([, state]) => state === 'ready').length;
  const loadPct = Math.floor(100 * (available + frames.loaded / frames.total) / (resources.length + 1));
  const missing = frames.failed > 0 || visuals.some(([, state]) => state === 'fallback');
  const busyFrames = frames.loaded + frames.failed < frames.total;
  const pending = resources.find(([, state]) => state === 'loading');
  const step = busyFrames ? labels.frames(frames.loaded, frames.total) : pending?.[0];
  const error = errorText;
  const ready = !busyFrames && !error && isStateLoaded && (isAudioReady || needsGesture)
    && visuals.every(([, state]) => state !== 'loading');
  const busy = starting || phase !== 'closed';
  readyRef.current = ready;
  useEffect(() => {
    if (ready && loadPct === 100) safeStorage.setItem(FIRST_VISIT, '1');
  }, [ready, loadPct]);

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
      onFrames={setFrames}
      onPoster={setPoster}
      scrollHint={t.boot.openDoors}
      scrollSubHint={loadPct === 100 ? t.boot.subReady : `${loadPct}% · ${missing ? t.boot.reduced : t.boot.tapAudio}`}
      loadingCue={!ready ? (
        <div className="metro-load">
          <div className="metro-load-line">
            <span>{error ? t.boot.interrupted : step}</span>
            <strong>{loadPct}%</strong>
          </div>
          <div className="metro-meter" aria-hidden="true">
            <span style={{ transform: `scaleX(${loadPct / 100})` }} />
          </div>
          <span className="metro-wait">{firstVisit ? t.boot.firstWait : t.boot.subLoading}</span>
        </div>
      ) : undefined}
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

      <a className="metro-lite" href={`/lite.html?lang=${locale}&channel=${encodeURIComponent(channelId)}`}
        inert={clean || busy}>
        {t.boot.lite}<span aria-hidden="true"> ↗</span>
      </a>
      <div
        className="moscow-intro__sr-only"
        role="progressbar"
        aria-label={t.boot.readinessAria}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={loadPct}
        aria-valuetext={`${loadPct}% ${step || (missing ? t.boot.reduced : t.boot.subReady)}`}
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
        ) : needsGesture && !isAudioReady ? (
          <button
            type="button"
            className="moscow-intro__prepare"
            disabled={busy}
            onClick={onPrepare}
          >
            {t.boot.wakeAudio}
          </button>
        ) : null}
      </div>

      {(error || entryError) && (
        <div className="moscow-intro__error" role="alert" inert={clean}>
          <p>{error || entryError}</p>
          {error && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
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
