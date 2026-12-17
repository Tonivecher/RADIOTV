import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, MotionConfig, useReducedMotion } from 'framer-motion';
import { AmbientHeader } from './components/AmbientHeader';
import { AtollFlipLogoFlight } from './components/AtollFlipLogoFlight';
import { AtollWebGLContainer } from './components/AtollWebGLContainer';
import { AuthShieldModal } from './components/AuthShieldModal';
import { BootPreloader } from './components/BootPreloader';
import { ChannelLoungeSection } from './components/ChannelLoungeSection';
import {
  ChannelTransition,
  ChannelTransitionPortal,
} from './components/ChannelTransitionPortal';
import { DspEqualizerConsole } from './components/DspEqualizerConsole';
import {
  BackgroundHandle,
  BackgroundMediaInfo,
  EveningBackground,
} from './components/EveningBackground';
import { FloatingMiniDock } from './components/FloatingMiniDock';
import { HeroTransportStage } from './components/HeroTransportStage';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { LiveBeaconIcon, RadioIcon } from './components/icons/RadioIcons';
import { LiveEtherChat } from './components/LiveEtherChat';
import { RecordView } from './components/RecordView';
import { RadioMark } from './components/RadioMark';
import {
  BackgroundMotionControl,
  MagneticMark,
  SpatialMotionProvider,
} from './components/SpatialMotion';
import { StationWordmark } from './components/StationWordmark';
import { LinkLadder } from './components/living/LinkLadder';
import { SlideLabel } from './components/living/SlideLabel';
import { updateReactiveAudioState } from './audio/reactiveTelemetry';
import { resolveThemeForChannel } from './constants/ascii';
import { REACTION_TO_ICON } from './constants/radio';
import { AtollScrollProvider, useAtollScroll } from './hooks/useAtollScroll';
import { useAudioTransport } from './hooks/useAudioTransport';
import { useDspController } from './hooks/useDspController';
import { useIdleScreensaver } from './hooks/useIdleScreensaver';
import { useLiveRadioState } from './hooks/useLiveRadioState';
import { useMediaSession } from './hooks/useMediaSession';
import { useRadioSession } from './hooks/useRadioSession';
import { useI18n } from './i18n/I18nContext';
import { ChatMessageItem, ReactionKind, WaveformMoment } from './types/radio';
import { setGlobeScreensaverMode } from './utils/asciiGlobe';
import { describeSync } from './utils/radioState';
import { safeStorage } from './utils/storage';

export const App: React.FC = () => {
  const reducedMotion = Boolean(useReducedMotion());
  const { locale, t, channelsCopy } = useI18n();

  const [showBootloader, setShowBootloader] = useState(true);
  const [wavesAvailable, setWavesAvailable] = useState(false);
  const [recordView, setRecordView] = useState(false);
  const [bootRevealed, setBootRevealed] = useState(false);
  const [flipFlightNonce, setFlipFlightNonce] = useState(0);
  const [portalTransition, setPortalTransition] = useState<ChannelTransition | null>(null);
  const portalNonceRef = useRef(0);
  const bootVisibleRef = useRef(true);
  const enteredRef = useRef(false);
  const bootAttempt = useRef(0);
  bootVisibleRef.current = showBootloader && !enteredRef.current;

  const contentRef = useRef<HTMLDivElement>(null);
  const backgroundRef = useRef<BackgroundHandle>(null);
  const [bgMedia, setBgMedia] = useState<BackgroundMediaInfo>({
    blobUrl: '',
    sourceUrl: '/media/evening-desktop.mp4',
    posterUrl: '/media/evening-poster.jpg',
  });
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
  const canPlayWaves = wavesAvailable && transport.isPlaying && !portalTransition &&
    !showBootloader && !radioSession.authModalOpen;
  const {
    isIdle: isScreensaver, enter: enterWaves, exit: exitWaves, automatic, toggleAutomatic,
  } = useIdleScreensaver({
    enabled: !showBootloader && !radioSession.authModalOpen && !recordView,
    interactive: canPlayWaves,
  });
  const vinylActive = isScreensaver && canPlayWaves;

  useEffect(() => {
    setGlobeScreensaverMode(isScreensaver);
  }, [isScreensaver]);

  // Atoll Digital Lenis + GSAP Ticker + ScrollTrigger + Smart Bottom Dock
  const atollScroll = useAtollScroll({
    locked: showBootloader || radioSession.authModalOpen || vinylActive || recordView,
    bootComplete: !showBootloader,
    reducedMotion,
  });

  // Keep reactive audio telemetry synced for background ASCII, waveform, 3D container & shaders
  useEffect(() => {
    updateReactiveAudioState({
      isPlaying: transport.isPlaying,
      channelId: radioLive.channelId,
      positionSec: radioLive.livePositionSec,
      durationSec: radioLive.radioState.broadcast.durationSec,
      peaks: radioLive.radioState.peaks,
    });
  }, [
    transport.isPlaying,
    radioLive.channelId,
    radioLive.livePositionSec,
    radioLive.radioState.broadcast.durationSec,
    radioLive.radioState.peaks,
  ]);

  const { switchChannelState } = radioLive;
  const { prepareForChannelSwitch } = transport;

  // Every channel switch updates transport flags before React swaps <audio src>
  const selectChannel = useCallback(
    (next: string) => {
      const previous = radioLive.channelIdRef.current;
      if (next === previous) {
        return;
      }
      if (!showBootloader) {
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
    [radioLive.channelIdRef, showBootloader, prepareForChannelSwitch, switchChannelState]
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
  }, []);

  useEffect(() => {
    if (!showBootloader) {
      contentRef.current
        ?.querySelector<HTMLButtonElement>('.magnetic-cta--hero')
        ?.focus({ preventScroll: true });
    }
  }, [showBootloader]);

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
  };

  const handleReactToMessage = async (messageId: number, kind: ReactionKind) => {
    const data = await radioSession.postAction<{ message: ChatMessageItem }>(
      `react:${messageId}`,
      `/api/radio/chat/${messageId}/react`,
      { reactionType: kind }
    );
    radioLive.applyMessage(data.message);
  };

  const renderReactionIcon = useCallback((kind: ReactionKind, size = 16) => {
    const iconName = REACTION_TO_ICON[kind] || 'react-fire';
    return <RadioIcon name={iconName} size={size} />;
  }, []);

  const prepareResources = () => {
    backgroundRef.current?.prepare();
    transport.prepareAudio();
  };

  const retryResources = () => {
    if (!isVideoReady || videoError) {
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

  const handleEnterEther = async (autoPlay: boolean): Promise<boolean> => {
    if (
      !transport.audioSource ||
      radioLive.loadedStateChannelRef.current !== radioLive.channelIdRef.current ||
      !transport.isAudioReady ||
      !isVideoReady ||
      videoError ||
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
    return true;
  };

  const syncView = describeSync(
    transport.syncSnapshot,
    transport.isPlaying,
    transport.audioBlocked,
    locale
  );

  return (
    <MotionConfig reducedMotion="user">
      <SpatialMotionProvider>
        <AtollScrollProvider value={atollScroll}>
          <div
            className={`spatial-root theme-${theme}`}
            data-screensaver={isScreensaver ? 'true' : undefined}
            data-vinyl={vinylActive ? 'true' : undefined}
            data-record-view={recordView || undefined}
          >
            <EveningBackground
              ref={backgroundRef}
              channelId={radioLive.channelId}
              portalActive={showBootloader || Boolean(portalTransition)}
              suspended={vinylActive}
              retry={videoRetry}
              showControls={!showBootloader && !radioSession.authModalOpen}
              controlsHost={videoControlsHost}
              onMediaChange={setBgMedia}
              onReady={() => {
                setIsVideoReady(true);
                setVideoError('');
              }}
              onError={setVideoError}
              onNeedsGesture={() => transport.setNeedsGesture(true)}
            />

            {/* Assembling 3D Audio Container on Bezier Curve (Three.js + GLTFLoader + Audio-Reactive) */}
            <AtollWebGLContainer
              channelId={radioLive.channelId}
              active={bootRevealed || !showBootloader}
              channelName={channelsCopy[radioLive.channelId]?.name || radioLive.channelId}
              setId={radioLive.radioState.broadcast.setId}
              getActiveAudio={transport.getActiveAudio}
              immersive={vinylActive}
              focused={recordView}
              automatic={automatic}
              onToggleAutomatic={toggleAutomatic}
              onAvailableChange={setWavesAvailable}
              onExit={exitWaves}
            />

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
            <AtollFlipLogoFlight flightNonce={flipFlightNonce} />

            {/* Fullscreen Multi-Stage Boot Preloader */}
            {showBootloader && (
              <BootPreloader
                isStateLoaded={Boolean(transport.audioSource)}
                isVideoReady={isVideoReady}
                errorText={videoError || bootStateError || transport.audioError}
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
              {/* Floating Dynamic Glass Island Navigation Bar */}
              <AmbientHeader>
                <div className="floating-glass-island">
                  {/* Brand Identity */}
                  <div className="island-brand">
                    <span className="island-brand__logo" aria-hidden="true">
                      <MagneticMark>
                        <RadioMark size={34} animate />
                      </MagneticMark>
                    </span>
                    <div className="island-brand__text">
                      <StationWordmark />
                      <span className="island-brand__tag">{t.carTag}</span>
                    </div>
                  </div>

                  {/* 3 Live Broadcast Channels with Smooth Spring-Gliding Active Pill */}
                  <nav className="island-channels" aria-label={t.header.channelsAria}>
                    {radioLive.radioState.channels.length === 0 && (
                      <span className="island-channel-loading">
                        {radioLive.stateError
                          ? t.header.channelsUnavailable
                          : t.header.channelsLoading}
                      </span>
                    )}
                    {radioLive.radioState.channels.map((ch) => {
                      const isActive = radioLive.channelId === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={`island-channel-btn living-hover-btn ${isActive ? 'is-active' : ''}`}
                          onClick={() => selectChannel(ch.id)}
                          aria-pressed={isActive}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="header-channel-pill"
                              className="island-channel-btn__pill"
                              transition={
                                reducedMotion
                                  ? { duration: 0 }
                                  : { type: 'spring', stiffness: 440, damping: 34 }
                              }
                              aria-hidden="true"
                            />
                          )}
                          <span className="island-channel-btn__content">
                            <LiveBeaconIcon size={14} />
                            <LinkLadder text={channelsCopy[ch.id]?.name || ch.name} />
                          </span>
                        </button>
                      );
                    })}
                  </nav>

                  {/* Glass Controls + Language Switcher + Showcase Links */}
                  <div className="island-actions">
                    <div ref={setVideoControlsHost} className="island-video-control" />
                    <BackgroundMotionControl />
                    <LanguageSwitcher variant="header" />
                    <div className="island-links">
                      <a href="#dsp-stage" className="island-link living-hover-btn">
                        <SlideLabel text={t.header.navSound} />
                      </a>
                      <a href="#lounge-stage" className="island-link living-hover-btn">
                        <SlideLabel text={t.header.navChannels} />
                      </a>
                      <button
                        type="button"
                        className="island-link living-hover-btn"
                        onClick={() => {
                          setBootRevealed(false);
                          setShowBootloader(true);
                        }}
                      >
                        <SlideLabel text={t.header.navCar} />
                      </button>
                    </div>
                  </div>
                </div>
              </AmbientHeader>

              {/* Main Scroll-Choreographed Spatial Experience (3D Stack + Sticky Folding) */}
              <main className="spatial-main stack_cards_wrapper">
                <div className="ether-stack-track">
                  <HeroTransportStage
                    channelId={radioLive.channelId}
                    bootReady={bootRevealed || !showBootloader}
                    isStateLoaded={radioLive.isStateLoaded}
                    stateError={radioLive.stateError}
                    audioError={transport.audioError}
                    isPlaying={transport.isPlaying}
                    syncSnapshot={transport.syncSnapshot}
                    syncView={syncView}
                    masterGain={dsp.macros.masterGain}
                    peaks={radioLive.radioState.peaks}
                    heatmap={radioLive.radioState.heatmap}
                    durationSec={radioLive.radioState.broadcast.durationSec}
                    positionSec={radioLive.livePositionSec}
                    moments={radioLive.radioState.moments}
                    onRetryState={() => void radioLive.fetchRadioState(radioLive.channelId)}
                    onRetryAudio={transport.reloadStream}
                    onTogglePlay={transport.togglePlay}
                    onResyncLive={transport.handleResyncLive}
                    onEnterWaves={canPlayWaves ? enterWaves : undefined}
                    onFocusRecord={() => setRecordView(true)}
                    onMasterGainChange={(masterGain) => dsp.handleMacroChange({ masterGain })}
                    onDropMoment={handleDropMoment}
                    onLikeMoment={handleLikeMoment}
                    renderReactionIcon={renderReactionIcon}
                  />
                </div>

                {/* SECTION 02: 10-BAND SPATIAL DSP CONSOLE */}
                <div className="dsp-stack-track">
                  <section
                    id="dsp-stage"
                    className="scroll-reveal-section is-inview dsp-stage-section stack_cards_item"
                    aria-label={t.dsp.sectionAria}
                  >
                    <DspEqualizerConsole
                      isPlaying={transport.isPlaying}
                      isBypassed={dsp.isDspBypassed}
                      onChangeBypass={dsp.handleDspBypass}
                      bands={dsp.bands}
                      macros={dsp.macros}
                      activePresetId={dsp.activePresetId}
                      customPresets={dsp.customPresets}
                      onSelectPreset={dsp.handleSelectPreset}
                      onChangeBand={dsp.handleBandChange}
                      onChangeMacro={dsp.handleMacroChange}
                      onSaveCustomPreset={dsp.handleSaveCustomPreset}
                      onResetFlat={dsp.handleResetFlat}
                    />
                  </section>
                </div>

                {/* SECTION 03: HORIZONTAL CHANNEL ACCORDION & LIVE CHAT */}
                <ChannelLoungeSection
                  channels={radioLive.radioState.channels}
                  channelId={radioLive.channelId}
                  onSelectChannel={selectChannel}
                >
                  <LiveEtherChat
                    messages={radioLive.radioState.messages}
                    listenersCount={radioLive.radioState.listenersCount}
                    session={radioSession.session}
                    activeSetCode={radioLive.radioState.broadcast.code}
                    currentPositionSec={radioLive.livePositionSec}
                    onSendMessage={handleSendMessage}
                    onReactToMessage={handleReactToMessage}
                    onOpenAuthModal={() => radioSession.setAuthModalOpen(true)}
                    renderReactionIcon={renderReactionIcon}
                  />
                </ChannelLoungeSection>
              </main>

              <footer className="radio-footer">
                <MagneticMark>
                  <RadioMark size={28} animate />
                </MagneticMark>
                <span className="radio-footer__wordmark">ToniVecherRadio</span>
                <span>{t.carTag}</span>
              </footer>

              <FloatingMiniDock
                visible={atollScroll.miniDockVisible}
                isPlaying={transport.isPlaying}
                channelId={radioLive.channelId}
                positionSec={radioLive.livePositionSec}
                onTogglePlay={transport.togglePlay}
                onDropQuickMoment={(sec) => handleDropMoment(sec, 'fire', '')}
                renderReactionIcon={renderReactionIcon}
              />
            </div>

            {recordView && (
              <RecordView playing={transport.isPlaying}
                channel={channelsCopy[radioLive.channelId]?.name || radioLive.channelId}
                volume={dsp.macros.masterGain}
                onVolume={masterGain => dsp.handleMacroChange({ masterGain })}
                onToggle={transport.togglePlay}
                onClose={() => {
                  setRecordView(false);
                  requestAnimationFrame(() => contentRef.current
                    ?.querySelector<HTMLButtonElement>('.record-expand')?.focus({ preventScroll: true }));
                }} />
            )}

            {/* PoW Shield Callsign Auth Modal */}
            <AuthShieldModal
              isOpen={radioSession.authModalOpen}
              currentSession={radioSession.session}
              onClose={() => radioSession.setAuthModalOpen(false)}
              onAuthenticated={radioSession.handleAuthenticated}
            />

            <ChannelTransitionPortal
              transition={portalTransition}
              videoSrc={bgMedia.blobUrl || bgMedia.sourceUrl}
              posterUrl={bgMedia.posterUrl}
              onComplete={() => {
                setPortalTransition(null);
              }}
            />
          </div>
        </AtollScrollProvider>
      </SpatialMotionProvider>
    </MotionConfig>
  );
};
