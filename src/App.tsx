import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AtollFlipLogoFlight } from './components/AtollFlipLogoFlight';
import { PlayerViews, type PlayerView } from './components/PlayerViews';
import { DriftStage, type StudioTarget } from './components/DriftStage';
import { BootPreloader } from './components/BootPreloader';
import { initialSceneLoad, sceneLoad } from './utils/boot';
import type { ChannelTransition } from './components/ChannelTransitionPortal';
import type { BackgroundHandle } from './components/EveningBackground';
import { MotionEnvironmentProvider } from './components/MotionEnvironment';
import type { AudioPreset } from './audio/dspEngine';
import { updateReactiveAudioState } from './audio/reactiveTelemetry';
import { resolveThemeForChannel } from './constants/ascii';
import { useAudioTransport } from './hooks/useAudioTransport';
import { useDspController } from './hooks/useDspController';
import { useIdleScreensaver } from './hooks/useIdleScreensaver';
import { useLiveRadioState } from './hooks/useLiveRadioState';
import { useMediaSession } from './hooks/useMediaSession';
import { useRadioSession } from './hooks/useRadioSession';
import { useI18n } from './i18n/I18nContext';
import { ChatMessageItem, ReactionKind, UserSession, WaveformMoment } from './types/radio';
import { trackEvent, trackPageView } from './utils/analytics';
import { describeSync } from './utils/radioState';
import { safeStorage } from './utils/storage';

const makeAtollContainer = () => React.lazy(() => import('./components/AtollWebGLContainer')
  .then(module => ({ default: module.AtollWebGLContainer })));

function loadAtollContainer(attempt: number) {
  return attempt === 0 ? InitialAtollContainer : makeAtollContainer();
}

const InitialAtollContainer = makeAtollContainer();

const loadAuthShieldModal = () =>
  import('./components/AuthShieldModal').then(module => ({ default: module.AuthShieldModal }));
const loadRecordView = () =>
  import('./components/RecordView').then(module => ({ default: module.RecordView }));
const loadChannelTransitionPortal = () =>
  import('./components/ChannelTransitionPortal').then(module => ({ default: module.ChannelTransitionPortal }));

const LazyAuthShieldModal = React.lazy(loadAuthShieldModal);
const LazyRecordView = React.lazy(loadRecordView);
const LazyChannelTransitionPortal = React.lazy(loadChannelTransitionPortal);

let Studio: typeof import('./components/StudioLayer') | undefined;
let studioDownload: Promise<void> | undefined;

function preloadStudio() {
  studioDownload ??= import('./components/StudioLayer').then(module => {
    Studio = module;
  }).catch(error => {
    studioDownload = undefined;
    throw error;
  });
  return studioDownload;
}

type StudioBoundaryProps = React.PropsWithChildren<{ resetKey: string | number | boolean; onError?: () => void }>;

class StudioBoundary extends React.Component<StudioBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch() { this.props.onError?.(); }

  componentDidUpdate(previous: StudioBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() { return this.state.failed ? null : this.props.children; }
}

export const App: React.FC = () => {
  const [motionQuery] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)'));
  const [reducedMotion, setReducedMotion] = useState(motionQuery.matches);
  useEffect(() => {
    const sync = () => setReducedMotion(motionQuery.matches);
    motionQuery.addEventListener('change', sync);
    return () => motionQuery.removeEventListener('change', sync);
  }, [motionQuery]);
  const { locale, t, channelsCopy } = useI18n();

  const [ambient, setAmbient] = useState<typeof import('./components/studioVisuals') | null>(null);
  const [view, setView] = useState<PlayerView>('panorama');
  const studio = view !== 'panorama';
  const wavesFrom = useRef<'panorama' | 'studio'>('panorama');
  const [wavesFailed, setWavesFailed] = useState(false);
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const studioFailedRef = useRef(false);
  const AtollWebGLContainer = useMemo(() => loadAtollContainer(sceneAttempt), [sceneAttempt]);
  const [visited, setVisited] = useState(false);
  const viewRequest = useRef(0);
  const [destination, setDestination] = useState<StudioTarget | null>(null);
  const [showBootloader, setShowBootloader] = useState(true);
  const [wavesAvailable, setWavesAvailable] = useState<boolean | null>(null);
  const [recordView, setRecordView] = useState(false);
  const [bootRevealed, setBootRevealed] = useState(false);
  const [sceneStatus, reportScene] = React.useReducer(sceneLoad, initialSceneLoad);
  const [flipFlightNonce, setFlipFlightNonce] = useState(0);
  const [portalTransition, setPortalTransition] = useState<ChannelTransition | null>(null);
  const portalNonceRef = useRef(0);
  const bootVisibleRef = useRef(true);
  const enteredRef = useRef(false);
  const bootAttempt = useRef(0);
  bootVisibleRef.current = showBootloader && !enteredRef.current;

  const contentRef = useRef<HTMLDivElement>(null);
  const backgroundRef = useRef<BackgroundHandle>(null);
  const [videoControlsHost, setVideoControlsHost] = useState<HTMLDivElement | null>(null);
  const [videoRetry, setVideoRetry] = useState(0);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [videoError, setVideoError] = useState('');

  const broadcastSyncedRef = useRef<(setKey: string) => void>(() => {});
  const radioLive = useLiveRadioState({
    onBroadcastSynced: (setKey) => broadcastSyncedRef.current(setKey),
  });
  const dsp = useDspController();
  const radioSession = useRadioSession();
  const transport = useAudioTransport({
    channelId: radioLive.channelId,
    channelIdRef: radioLive.channelIdRef,
    anchorChannelRef: radioLive.anchorChannelRef,
    currentSetIdRef: radioLive.currentSetIdRef,
    durationRef: radioLive.durationRef,
    liveClock: radioLive.liveClock,
    fetchInFlightRef: radioLive.fetchInFlightRef,
    fetchRadioState: radioLive.fetchRadioState,
    isStateLoaded: radioLive.isStateLoaded,
    stateChannelId: radioLive.radioState.channelId,
    broadcastSetId: radioLive.radioState.broadcast.setId,
    broadcastStreamUrl: radioLive.radioState.broadcast.streamUrl,
    broadcastStreamUrls: radioLive.radioState.broadcast.streamUrls,
    bands: dsp.bands,
    macros: dsp.macros,
    isDspBypassed: dsp.isDspBypassed,
    enteredRef,
    bootVisibleRef,
  });
  broadcastSyncedRef.current = transport.onBroadcastSynced;

  const theme = resolveThemeForChannel(radioLive.channelId);
  const canPlayWaves = studio && wavesAvailable === true && !reducedMotion &&
    !showBootloader && !radioSession.authModalOpen && !recordView;
  const vinylActive = view === 'waves' && canPlayWaves;
  const needsStudioFilm = view === 'studio' || (view === 'waves' && wavesFrom.current === 'studio');

  useEffect(() => {
    if (!showBootloader) void preloadStudio().catch(() => {});
  }, [showBootloader]);
  useEffect(() => {
    if (!studio) return;
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      void loadAuthShieldModal().catch(() => {});
      void loadRecordView().catch(() => {});
      void loadChannelTransitionPortal().catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm);
      return () => {
        cancelled = true;
        window.cancelIdleCallback(id);
      };
    }
    const timer = window.setTimeout(warm, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [studio]);
  useEffect(() => () => { viewRequest.current++; }, []);

  useEffect(() => {
    if (!needsStudioFilm || ambient) return;
    let live = true;
    void import('./components/studioVisuals')
      .then(module => { if (live) setAmbient(module); })
      .catch(() => { if (live) setVideoError(t.background.bgFailed); });
    return () => { live = false; };
  }, [needsStudioFilm, ambient, t.background.bgFailed, videoRetry]);

  useEffect(() => {
    ambient?.setGlobeScreensaverMode(vinylActive);
  }, [ambient, vinylActive]);

  // Keep reactive audio telemetry synced for background ASCII, waveform, 3D container & shaders
  useEffect(() => {
    const activeSetId =
      radioLive.radioState.channelId === radioLive.channelId
        ? radioLive.radioState.broadcast.setId
        : '';
    updateReactiveAudioState({
      isPlaying: transport.isPlaying,
      channelId: radioLive.channelId,
      setId: activeSetId,
      isBypassed: dsp.isDspBypassed,
      positionSec: radioLive.livePositionSec,
      durationSec: radioLive.radioState.broadcast.durationSec,
      peaks: radioLive.radioState.peaks,
      volume: Math.pow(Math.max(0, Math.min(100, dsp.macros.masterGain)) / 100, 1.6),
      getActiveAudio: transport.getActiveAudio,
    });
  }, [
    transport.isPlaying,
    radioLive.channelId,
    radioLive.radioState.channelId,
    radioLive.radioState.broadcast.setId,
    dsp.isDspBypassed,
    dsp.macros.masterGain,
    radioLive.livePositionSec,
    radioLive.radioState.broadcast.durationSec,
    radioLive.radioState.peaks,
    transport.getActiveAudio,
  ]);

  const { switchChannelState } = radioLive;
  const { prepareForChannelSwitch } = transport;

  const viewRef = useRef<PlayerView>(view);
  viewRef.current = view;
  const dspBypassedRef = useRef<boolean>(dsp.isDspBypassed);
  dspBypassedRef.current = dsp.isDspBypassed;
  const prevPlayingRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (prevPlayingRef.current === null) {
      prevPlayingRef.current = transport.isPlaying;
      return;
    }
    if (prevPlayingRef.current === transport.isPlaying) {
      return;
    }
    prevPlayingRef.current = transport.isPlaying;
    trackEvent(transport.isPlaying ? 'radio_play' : 'radio_pause', {
      channel_id: radioLive.channelIdRef.current,
      view: viewRef.current,
      dsp_enabled: !dspBypassedRef.current,
    });
  }, [transport.isPlaying, radioLive.channelIdRef]);

  // Every channel switch updates transport flags before React swaps <audio src>
  const selectChannel = useCallback(
    (next: string) => {
      const previous = radioLive.channelIdRef.current;
      if (next === previous) {
        return;
      }
      trackEvent('channel_switch', {
        from_channel: previous,
        to_channel: next,
        view,
      });
      if (view === 'studio' && ambient && !showBootloader && !reducedMotion) {
        portalNonceRef.current += 1;
        setPortalTransition({
          fromChannelId: previous,
          toChannelId: next,
          nonce: portalNonceRef.current,
        });
      } else {
        setPortalTransition(null);
      }
      prepareForChannelSwitch();
      switchChannelState(next);
    },
    [radioLive.channelIdRef, view, ambient, showBootloader, reducedMotion, prepareForChannelSwitch, switchChannelState]
  );

  useMediaSession({
    channelId: radioLive.channelId,
    channelIdRef: radioLive.channelIdRef,
    radioState: radioLive.radioState,
    isPlaying: transport.isPlaying,
    livePositionSec: radioLive.livePositionSec,
    liveClock: radioLive.liveClock,
    enteredRef,
    onPlay: () => {
      void transport.startPlayback();
    },
    onPause: transport.pausePlayback,
    onSelectChannel: selectChannel,
    onForceResync: transport.forceResync,
  });

  // Apply active theme to <html data-theme="...">
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    safeStorage.setItem('radiotv_theme', theme);
  }, [theme]);

  // The intro owns the viewport until its doors finish opening.
  useEffect(() => {
    if (!showBootloader) {
      return;
    }
    const html = document.documentElement;
    const previous = {
      overflow: document.body.style.overflow,
      scrollBehavior: html.style.scrollBehavior,
      restoration: history.scrollRestoration,
    };
    document.body.style.overflow = 'hidden';
    html.style.scrollBehavior = 'auto';
    history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);
    const frame = requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previous.overflow;
      html.style.scrollBehavior = previous.scrollBehavior;
      history.scrollRestoration = previous.restoration;
    };
  }, [showBootloader]);

  // IntersectionObserver for section visibility flags
  useEffect(() => {
    if (!studio) return;
    const sections = document.querySelectorAll('.scroll-reveal-section');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-inview');
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -40px 0px' }
    );
    sections.forEach((sec) => observer.observe(sec));

    return () => {
      observer.disconnect();
    };
  }, [studio]);

  useEffect(() => {
    if (!showBootloader) {
      contentRef.current
        ?.querySelector<HTMLButtonElement>(studio ? '.magnetic-cta--hero' : '.drift-play')
        ?.focus({ preventScroll: true });
    }
  }, [showBootloader, studio]);

  const showView = useCallback((next: PlayerView, target: StudioTarget | null) => {
    if (studioFailedRef.current && next !== 'panorama') {
      studioFailedRef.current = false;
      setSceneAttempt((value) => value + 1);
    }
    setWavesFailed(false);
    setPortalTransition(null);
    setDestination(target);
    if (next === 'waves' && view !== 'waves') wavesFrom.current = view;
    if (next === 'panorama') setWavesAvailable(null);
    else setVisited(true);
    if (next !== view) {
      trackEvent('view_change', {
        view: next,
        channel_id: radioLive.channelIdRef.current,
      });
      const virtualPath = next === 'panorama' ? '/' : `/#${next}`;
      const pageLocation = `${window.location.origin}${window.location.pathname}${window.location.search}${next === 'panorama' ? '' : `#${next}`}`;
      trackPageView({
        page_path: virtualPath,
        page_title: document.title,
        page_location: pageLocation,
        locale,
        view: next,
      });
    }
    setView(next);
    if (!target) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [view, locale, radioLive.channelIdRef]);

  const selectView = useCallback((next: PlayerView, target: StudioTarget | null = null) => {
    const request = ++viewRequest.current;
    if (Studio || next === 'panorama') {
      showView(next, target);
      return;
    }
    // Keep Panorama and the audio mounted until the requested screen can commit.
    void preloadStudio().then(() => {
      if (request === viewRequest.current && !bootVisibleRef.current) showView(next, target);
    }).catch(() => {
      if (request === viewRequest.current && next === 'waves') setWavesFailed(true);
    });
  }, [showView]);

  const enterWaves = useCallback(() => selectView('waves'), [selectView]);
  const exitWaves = useCallback(() => selectView(wavesFrom.current), [selectView]);
  const { automatic, toggleAutomatic } = useIdleScreensaver({
    enabled: view === 'studio' && canPlayWaves && transport.isPlaying && !portalTransition,
    onIdle: enterWaves,
  });

  useEffect(() => {
    if (view !== 'waves' || vinylActive) return;
    const fallback = () => {
      exitWaves();
      setWavesFailed(true);
    };
    if (wavesAvailable === false || reducedMotion) {
      fallback();
      return;
    }
    const timer = window.setTimeout(fallback, 8000);
    return () => window.clearTimeout(timer);
  }, [view, vinylActive, wavesAvailable, reducedMotion, exitWaves]);

  useEffect(() => {
    if (!studio || showBootloader || radioSession.authModalOpen || recordView) return;
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || document.fullscreenElement) return;
      if (event.target instanceof HTMLSelectElement) {
        event.target.blur();
        return;
      }
      if (view === 'waves') {
        exitWaves();
        return;
      }
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="slider"], [role="dialog"]')) return;
      selectView('panorama');
    };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, [studio, view, showBootloader, radioSession.authModalOpen, recordView, exitWaves, selectView]);

  useEffect(() => {
    if (view !== 'studio' || !destination) return;
    const focus = {
      chat: '.chat-composer__input', marks: '.waveform-stamp-form__input',
      sound: '[data-fold="sound"]'
    }[destination];
    const parts = destination === 'marks' ? ['timeline', 'marks'] : [destination];
    for (const part of parts) {
      contentRef.current?.querySelector<HTMLButtonElement>('[data-fold="' + part + '"][aria-expanded="false"]')?.click();
    }
    // Allow the section to expand and ScrollTrigger to measure it before scrolling.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const node = contentRef.current?.querySelector<HTMLElement>(focus);
        node?.scrollIntoView({ block: 'center', behavior: 'instant' });
        node?.focus({ preventScroll: true });
        setDestination(null);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [view, destination]);

  const handleDropMoment = async (
    timestampSec: number,
    reactionType: ReactionKind,
    comment: string
  ) => {
    const data = await radioSession.postAction<{
      moment: WaveformMoment;
      heatmap?: number[];
    }>('moment', '/api/radio/moments', {
      channelId: radioLive.channelId,
      setId: radioLive.radioState.broadcast.setId,
      timestampSec,
      reactionType,
      comment,
    });
    radioLive.applyMoment(data);
    trackEvent('waveform_moment_drop', {
      channel_id: radioLive.channelId,
      reaction_type: reactionType,
    });
  };

  const handleLikeMoment = async (momentId: number) => {
    const data = await radioSession.postAction<{
      moment: WaveformMoment;
      heatmap?: number[];
    }>(`like:${momentId}`, `/api/radio/moments/${momentId}/react`, {});
    radioLive.applyMoment(data);
  };

  const handleSendMessage = async (text: string) => {
    const data = await radioSession.postAction<{ message: ChatMessageItem }>(
      'chat',
      '/api/radio/chat',
      {
        channelId: radioLive.channelId,
        text,
      }
    );
    radioLive.applyMessage(data.message);
    trackEvent('chat_message_send', {
      channel_id: radioLive.channelId,
    });
  };

  const handleReactToMessage = async (messageId: number, kind: ReactionKind) => {
    const data = await radioSession.postAction<{ message: ChatMessageItem }>(
      `react:${messageId}`,
      `/api/radio/chat/${messageId}/react`,
      { reactionType: kind }
    );
    radioLive.applyMessage(data.message);
  };

  const prepareResources = () => {
    backgroundRef.current?.prepare();
    transport.prepareAudio();
  };

  const retryResources = () => {
    if (studio && (!isVideoReady || videoError)) {
      setVideoError('');
      setIsVideoReady(false);
      setVideoRetry((value) => value + 1);
    }
    if (!radioLive.isStateLoaded || radioLive.stateError) {
      void radioLive.fetchRadioState(radioLive.channelIdRef.current);
    }
    if (!transport.isAudioReady || transport.audioError) {
      transport.reloadStream();
    }
  };

  const bootStateError = transport.audioSource ? '' : radioLive.stateError;

  const handleDspBypass = useCallback(
    (bypassed: boolean) => {
      dsp.handleDspBypass(bypassed);
      trackEvent('dsp_toggle', { enabled: !bypassed });
    },
    [dsp.handleDspBypass]
  );

  const handleSelectPreset = useCallback(
    (preset: AudioPreset) => {
      dsp.handleSelectPreset(preset);
      trackEvent('dsp_preset_select', { preset_id: preset.id });
    },
    [dsp.handleSelectPreset]
  );

  const handleAuthenticated = useCallback(
    (newSession: UserSession, isGuest = false) => {
      radioSession.handleAuthenticated(newSession);
      trackEvent('auth_complete', { is_guest: isGuest });
    },
    [radioSession.handleAuthenticated]
  );

  const handleEnterEther = async (autoPlay: boolean): Promise<boolean> => {
    if (
      !transport.audioSource ||
      radioLive.loadedStateChannelRef.current !== radioLive.channelIdRef.current ||
      (!transport.isAudioReady && !transport.needsGesture) ||
      bootStateError ||
      transport.audioError
    ) {
      return false;
    }
    const attempt = ++bootAttempt.current;
    const previouslyEntered = enteredRef.current;
    backgroundRef.current?.prepare();
    enteredRef.current = true;
    bootVisibleRef.current = false;
    if (!autoPlay) transport.pausePlayback();
    if (autoPlay && !transport.isPlaying && !(await transport.startPlayback())) {
      if (attempt !== bootAttempt.current) return false;
      transport.rollbackBootAudio();
      enteredRef.current = previouslyEntered;
      bootVisibleRef.current = !previouslyEntered;
      return false;
    }
    if (attempt !== bootAttempt.current) return false;
    trackEvent('enter_ether', {
      auto_play: autoPlay,
      channel_id: radioLive.channelIdRef.current,
    });
    return true;
  };

  const syncView = describeSync(
    transport.syncSnapshot,
    transport.isPlaying,
    transport.audioBlocked,
    locale
  );

  return (
    <MotionEnvironmentProvider reduced={reducedMotion}>
      <div
        className={`spatial-root theme-${theme}`}
        data-river={!studio || undefined}
        data-screensaver={vinylActive ? 'true' : undefined}
        data-view={view}
        data-vinyl={vinylActive ? 'true' : undefined}
        data-record-view={recordView || undefined}
      >
          {needsStudioFilm && ambient && <StudioBoundary resetKey={videoRetry}><ambient.EveningBackground
            ref={backgroundRef}
            channelId={radioLive.channelId}
            portalActive={showBootloader || Boolean(portalTransition)}
            suspended={vinylActive}
            retry={videoRetry}
            showControls={!showBootloader && !radioSession.authModalOpen}
            controlsHost={videoControlsHost}
            onReady={() => {
              setIsVideoReady(true);
              setVideoError('');
            }}
            onError={setVideoError}
            onNeedsGesture={() => transport.setNeedsGesture(true)}
          /></StudioBoundary>}

          {/* Assembling 3D Audio Container on Bezier Curve (Three.js + GLTFLoader + Audio-Reactive) */}
          {studio && <StudioBoundary resetKey={sceneAttempt} onError={() => {
            studioFailedRef.current = true;
            setWavesAvailable(false);
          }}><React.Suspense fallback={null}><AtollWebGLContainer
            channelId={radioLive.channelId}
            active={bootRevealed || !showBootloader}
            onChannel={selectChannel}
            setId={radioLive.radioState.channelId === radioLive.channelId ? radioLive.radioState.broadcast.setId : ''}
            getActiveAudio={transport.getActiveAudio}
            getPresence={radioLive.getPresence}
            immersive={vinylActive}
            focused={recordView}
            automatic={automatic}
            onToggleAutomatic={toggleAutomatic}
            onAvailableChange={setWavesAvailable}
            playing={transport.isPlaying}
            onTogglePlay={transport.togglePlay}
            backLabel={view === 'waves' && wavesFrom.current === 'panorama'
              ? (locale === 'ru' ? 'К панораме' : 'Panorama')
              : (locale === 'ru' ? 'К студии' : 'Studio')}
            onExit={exitWaves}
          /></React.Suspense></StudioBoundary>}

          {/* Primary clean native <audio> element (never bound to AudioContext -> iOS Lock Screen safe) */}
          <audio
            ref={transport.audioRef}
            src={transport.audioSource}
            preload="auto"
            playsInline
            onLoadedMetadata={transport.handleAudioLoadedMetadata}
            onPlay={() => transport.handleAudioPlay('direct')}
            onPause={() => transport.handleAudioPause('direct')}
            onError={() => transport.handleAudioError('direct')}
            onEnded={() => transport.handleAudioEnded('direct')}
          />

          {/* Secondary DSP <audio> element (only armed in foreground when EQ/DSP processing is enabled) */}
          <audio
            key={transport.dspElementRevision}
            ref={transport.dspAudioRef}
            src={transport.dspAudioSource}
            preload={!dsp.isDspBypassed ? 'auto' : 'none'}
            playsInline
            crossOrigin="anonymous"
            onPlay={() => transport.handleAudioPlay('dsp')}
            onPause={() => transport.handleAudioPause('dsp')}
            onError={() => transport.handleAudioError('dsp')}
            onEnded={() => transport.handleAudioEnded('dsp')}
          />

          {/* FLIP Logo Flight Overlay from BootPreloader to AmbientHeader StationWordmark */}
          <AtollFlipLogoFlight flightNonce={flipFlightNonce} reducedMotion={reducedMotion} />

          {/* Fullscreen Multi-Stage Boot Preloader */}
          {showBootloader && (
            <BootPreloader
              isStateLoaded={radioLive.isStateLoaded && Boolean(transport.audioSource)}
              scene={studio ? null : sceneStatus}
              studioVideo={videoError ? 'fallback' : isVideoReady ? 'ready' : 'loading'}
              channelId={radioLive.channelId}
              errorText={bootStateError || transport.audioError}
              needsGesture={transport.needsGesture}
              onPrepare={prepareResources}
              onRetry={retryResources}
              isAudioReady={transport.isAudioReady}
              onEnterEther={handleEnterEther}
              playing={transport.isPlaying}
              onTogglePlay={transport.togglePlay}
              entered={enteredRef.current}
              onCancel={(wasPlaying, wasEntered) => {
                bootAttempt.current++;
                enteredRef.current = wasEntered;
                bootVisibleRef.current = !wasEntered;
                if (!wasPlaying) transport.pausePlayback();
                else if (!transport.isPlaying) void transport.startPlayback();
              }}
              onReveal={(animate) => {
                bootAttempt.current++;
                enteredRef.current = true;
                bootVisibleRef.current = false;
                setBootRevealed(true);
                if (animate) setFlipFlightNonce((n) => n + 1);
              }}
              onComplete={() => setShowBootloader(false)}
            />
          )}

          {!showBootloader && !recordView && !radioSession.authModalOpen && (
            <PlayerViews current={view} loading={view === 'waves' && !vinylActive}
              failed={wavesFailed} onSelect={selectView}
              onDismiss={() => {
                if (view === 'panorama') viewRequest.current++;
                setWavesFailed(false);
                if (view === 'waves' && !vinylActive) exitWaves();
              }} />
          )}

          <div
            ref={contentRef}
            className="radio-content"
            data-boot-hidden={showBootloader && !bootRevealed ? true : undefined}
            inert={showBootloader || radioSession.authModalOpen || vinylActive}
            aria-hidden={
              showBootloader || radioSession.authModalOpen
                ? true
                : undefined
            }
          >
            <StudioBoundary resetKey={videoRetry} onError={() => reportScene({ type: 'fallback' })}>
            <DriftStage
              visible={!studio}
              preparing={showBootloader && !bootRevealed}
              onBoot={reportScene}
              playing={transport.isPlaying}
              reducedMotion={reducedMotion}
              channelId={radioLive.channelId}
              getActiveAudio={transport.getActiveAudio}
              getPresence={radioLive.getPresence}
              setId={radioLive.radioState.channelId === radioLive.channelId ? radioLive.radioState.broadcast.setId : ''}
              code={radioLive.radioState.channelId === radioLive.channelId ? radioLive.radioState.broadcast.code : ''}
              position={radioLive.livePositionSec}
              duration={radioLive.radioState.channelId === radioLive.channelId ? radioLive.radioState.broadcast.durationSec : 0}
              volume={dsp.macros.masterGain}
              error={transport.audioError || (!radioLive.isStateLoaded ? radioLive.stateError : '')}
              onVolume={masterGain => dsp.handleMacroChange({ masterGain })}
              onChannel={selectChannel}
              onToggle={transport.togglePlay}
              onRetry={retryResources}
              onSync={transport.handleResyncLive}
              onStudio={target => selectView('studio', target)}
              onIntro={() => { setBootRevealed(false); setShowBootloader(true); }}
            />
            </StudioBoundary>
            {visited && Studio && (
              <StudioBoundary resetKey={studio} onError={() => selectView('panorama')}>
                <Studio.StudioLayer
                  active={studio}
                  showBootloader={showBootloader}
                  bootRevealed={bootRevealed}
                  reducedMotion={reducedMotion}
                  vinylActive={vinylActive}
                  recordView={recordView}
                  canPlayWaves={canPlayWaves}
                  radioLive={radioLive}
                  transport={transport}
                  dsp={dsp}
                  radioSession={radioSession}
                  syncView={syncView}
                  handleDropMoment={handleDropMoment}
                  handleLikeMoment={handleLikeMoment}
                  handleSendMessage={handleSendMessage}
                  handleReactToMessage={handleReactToMessage}
                  handleDspBypass={handleDspBypass}
                  handleSelectPreset={handleSelectPreset}
                  selectChannel={selectChannel}
                  setVideoControlsHost={setVideoControlsHost}
                  onIntro={() => { setBootRevealed(false); setShowBootloader(true); }}
                  onFocusRecord={() => setRecordView(true)}
                  enterWaves={enterWaves}
                />
              </StudioBoundary>
            )}
          </div>

          {recordView && (
            <StudioBoundary resetKey={recordView} onError={() => setRecordView(false)}>
              <React.Suspense fallback={null}>
                <LazyRecordView playing={transport.isPlaying}
                  channel={channelsCopy[radioLive.channelId]?.name || radioLive.channelId}
                  volume={dsp.macros.masterGain}
                  onVolume={masterGain => dsp.handleMacroChange({ masterGain })}
                  onToggle={transport.togglePlay}
                  onClose={() => {
                    setRecordView(false);
                    requestAnimationFrame(() => contentRef.current
                      ?.querySelector<HTMLButtonElement>('.record-expand')?.focus({ preventScroll: true }));
                  }} />
              </React.Suspense>
            </StudioBoundary>
          )}

          {/* PoW Shield Callsign Auth Modal */}
          {radioSession.authModalOpen && (
            <StudioBoundary resetKey={radioSession.authModalOpen} onError={() => radioSession.setAuthModalOpen(false)}>
              <React.Suspense fallback={null}>
                <LazyAuthShieldModal
                  isOpen={radioSession.authModalOpen}
                  currentSession={radioSession.session}
                  onClose={() => radioSession.setAuthModalOpen(false)}
                  onAuthenticated={handleAuthenticated}
                />
              </React.Suspense>
            </StudioBoundary>
          )}

          {portalTransition && (
            <StudioBoundary resetKey={videoRetry} onError={() => setPortalTransition(null)}>
              <React.Suspense fallback={null}>
                <LazyChannelTransitionPortal
                  transition={portalTransition}
                  onComplete={() => {
                    setPortalTransition(null);
                  }}
                />
              </React.Suspense>
            </StudioBoundary>
          )}
      </div>
    </MotionEnvironmentProvider>
  );
};
