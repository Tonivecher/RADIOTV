import { useCallback, type ComponentProps } from 'react';
import { motion } from 'framer-motion';
import { AmbientHeader } from './AmbientHeader';
import { ChannelLoungeSection } from './ChannelLoungeSection';
import { DspEqualizerConsole } from './DspEqualizerConsole';
import { FloatingMiniDock } from './FloatingMiniDock';
import { HeroTransportStage } from './HeroTransportStage';
import { LanguageSwitcher } from './LanguageSwitcher';
import { LiveBeaconIcon, RadioIcon } from './icons/RadioIcons';
import { LiveEtherChat } from './LiveEtherChat';
import { RadioMark } from './RadioMark';
import { CreatorCredit } from './CreatorCredit';
import { BackgroundMotionControl, MagneticMark, StudioMotionScope } from './SpatialMotion';
import { StationWordmark } from './StationWordmark';
import { LinkLadder } from './living/LinkLadder';
import { SlideLabel } from './living/SlideLabel';
import { REACTION_TO_ICON } from '../constants/radio';
import { AtollScrollProvider, useAtollScroll } from '../hooks/useAtollScroll';
import type { useAudioTransport } from '../hooks/useAudioTransport';
import type { useDspController } from '../hooks/useDspController';
import type { useLiveRadioState } from '../hooks/useLiveRadioState';
import type { useRadioSession } from '../hooks/useRadioSession';
import type { ReactionKind, WaveformMoment } from '../types/radio';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  active: boolean;
  showBootloader: boolean;
  bootRevealed: boolean;
  reducedMotion: boolean;
  vinylActive: boolean;
  recordView: boolean;
  canPlayWaves: boolean;
  radioLive: ReturnType<typeof useLiveRadioState>;
  transport: ReturnType<typeof useAudioTransport>;
  dsp: ReturnType<typeof useDspController>;
  radioSession: ReturnType<typeof useRadioSession>;
  syncView: ComponentProps<typeof HeroTransportStage>['syncView'];
  handleDropMoment: ComponentProps<typeof HeroTransportStage>['onDropMoment'];
  handleLikeMoment: (momentId: WaveformMoment['id']) => Promise<void>;
  handleSendMessage: ComponentProps<typeof LiveEtherChat>['onSendMessage'];
  handleReactToMessage: ComponentProps<typeof LiveEtherChat>['onReactToMessage'];
  handleDspBypass: ComponentProps<typeof DspEqualizerConsole>['onChangeBypass'];
  handleSelectPreset: ComponentProps<typeof DspEqualizerConsole>['onSelectPreset'];
  selectChannel: (id: string) => void;
  setVideoControlsHost: (host: HTMLDivElement | null) => void;
  onIntro: () => void;
  onFocusRecord: () => void;
  enterWaves: () => void;
}

export function StudioLayer({
  active, showBootloader, bootRevealed, reducedMotion, vinylActive, recordView, canPlayWaves,
  radioLive, transport, dsp, radioSession, syncView, handleDropMoment,
  handleLikeMoment, handleSendMessage, handleReactToMessage, handleDspBypass, handleSelectPreset,
  selectChannel, setVideoControlsHost, onIntro, onFocusRecord, enterWaves,
}: Props) {
  const { t, channelsCopy } = useI18n();
  const renderReactionIcon = useCallback((kind: ReactionKind, size = 16) => {
    const iconName = REACTION_TO_ICON[kind] || 'react-fire';
    return <RadioIcon name={iconName} size={size} />;
  }, []);
  const atollScroll = useAtollScroll({
    active,
    locked: showBootloader || radioSession.authModalOpen || vinylActive || recordView,
    bootComplete: active && !showBootloader,
    reducedMotion,
  });

  return (
    <StudioMotionScope>
      <AtollScrollProvider value={atollScroll}>
      <div className="studio-layer" hidden={!active}>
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
                  onClick={onIntro}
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
              primaryHeading={active}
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
              onFocusRecord={onFocusRecord}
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
                onChangeBypass={handleDspBypass}
                bands={dsp.bands}
                macros={dsp.macros}
                activePresetId={dsp.activePresetId}
                customPresets={dsp.customPresets}
                onSelectPreset={handleSelectPreset}
                onChangeBand={dsp.handleBandChange}
                onChangeMacro={dsp.handleMacroChange}
                onSaveCustomPreset={dsp.handleSaveCustomPreset}
                onResetFlat={dsp.handleResetFlat}
              />
            </section>
          </div>

          {/* SECTION 03: HORIZONTAL CHANNEL ACCORDION & LIVE CHAT */}
          <ChannelLoungeSection
            active={active}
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
          <span className="radio-footer__sep" aria-hidden="true">·</span>
          <CreatorCredit className="radio-footer__credit" showArrow />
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
    </AtollScrollProvider>
    </StudioMotionScope>
  );
}
