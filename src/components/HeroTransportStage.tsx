import { sliderKeyValue } from '../utils/controlKeys';
import { usePlayerFold } from './PlayerFold';
import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { SyncSnapshot } from '../audio/liveSync';
import { useI18n } from '../i18n/I18nContext';
import { ReactionKind, WaveformMoment } from '../types/radio';
import { SyncView } from '../utils/radioState';
import {
  PauseSignalIcon,
  PlaySignalIcon,
  ResyncLiveIcon,
  VolumeDspIcon,
} from './icons/RadioIcons';
import { FloatPanel } from './SpatialMotion';
import { WaveformTimeline } from './WaveformTimeline';
import { AtollSplitHeading } from './living/AtollSplitHeading';
import { AttractPlayButton } from './living/AttractPlayButton';
import { DecodeText } from './living/DecodeText';
import { RollingNumber } from './living/RollingNumber';
import { SlideLabel } from './living/SlideLabel';

interface HeroTransportStageProps {
  channelId: string;
  bootReady?: boolean;
  primaryHeading: boolean;
  isStateLoaded: boolean;
  stateError: string;
  audioError: string;
  isPlaying: boolean;
  syncSnapshot: SyncSnapshot;
  syncView: SyncView;
  masterGain: number;
  peaks: number[];
  heatmap: number[];
  durationSec: number;
  positionSec: number;
  moments: WaveformMoment[];
  onRetryState: () => void;
  onRetryAudio: () => void;
  onTogglePlay: () => void;
  onResyncLive: () => void;
  onEnterWaves?: () => void;
  onFocusRecord: () => void;
  onMasterGainChange: (masterGain: number) => void;
  onDropMoment: (timestampSec: number, reactionType: ReactionKind, comment: string) => Promise<void>;
  onLikeMoment: (momentId: number) => Promise<void>;
  renderReactionIcon: (kind: ReactionKind, size?: number) => React.ReactNode;
}

export const HeroTransportStage: React.FC<HeroTransportStageProps> = ({
  channelId,
  bootReady = true,
  primaryHeading,
  isStateLoaded,
  stateError,
  audioError,
  isPlaying,
  syncSnapshot,
  syncView,
  masterGain,
  peaks,
  heatmap,
  durationSec,
  positionSec,
  moments,
  onRetryState,
  onRetryAudio,
  onTogglePlay,
  onResyncLive,
  onEnterWaves,
  onFocusRecord,
  onMasterGainChange,
  onDropMoment,
  onLikeMoment,
  renderReactionIcon,
}) => {
  const reducedMotion = Boolean(useReducedMotion());
  const { t, channelsCopy } = useI18n();
  const introFold = usePlayerFold('intro');
  const genreTags = channelsCopy[channelId]?.genreTags || channelsCopy['ch-main'].genreTags;
  const [rotator, setRotator] = useState(() => ({ channelId, index: 0 }));
  const activeTagIndex = rotator.channelId === channelId ? rotator.index % genreTags.length : 0;
  const activeGenreTag = genreTags[activeTagIndex] || genreTags[0];

  useEffect(() => {
    setRotator({ channelId, index: 0 });
    if (reducedMotion || genreTags.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setRotator((prev) => ({
        channelId,
        index: prev.channelId === channelId ? (prev.index + 1) % genreTags.length : 0,
      }));
    }, 3600);
    return () => window.clearInterval(timer);
  }, [channelId, reducedMotion, genreTags.length]);

  const updateVolumeFromClientX = (el: HTMLDivElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onMasterGainChange(Math.round(ratio * 100));
  };

  const releaseVolumeCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <section
      id="ether-stage"
      className="scroll-reveal-section is-inview hero-stage-section stack_cards_item"
      aria-label={t.hero.sectionAria}
    >
      <div className="hero-foldable-upper">
        <div className="hero-lamp-spotlight" aria-hidden="true">
          <div className="hero-lamp-spotlight__cones">
            <motion.div
              className="hero-lamp-spotlight__wing hero-lamp-spotlight__wing--left"
              initial={reducedMotion ? false : { opacity: 0.4, scaleX: 0.72 }}
              animate={{ opacity: 0.72, scaleX: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.85, ease: 'easeOut' }}
              style={{ transformOrigin: 'right top' }}
            />
            <motion.div
              className="hero-lamp-spotlight__wing hero-lamp-spotlight__wing--right"
              initial={reducedMotion ? false : { opacity: 0.4, scaleX: 0.72 }}
              animate={{ opacity: 0.72, scaleX: 1 }}
              transition={{ duration: reducedMotion ? 0 : 0.85, ease: 'easeOut' }}
              style={{ transformOrigin: 'left top' }}
            />
            <div className="hero-lamp-spotlight__glow" />
          </div>
          <motion.div
            className="hero-lamp-spotlight__bar"
            initial={reducedMotion ? false : { opacity: 0.5, scaleX: 0.55 }}
            animate={{ opacity: 1, scaleX: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.75, ease: 'easeOut' }}
          />
        </div>

        <div className="hero-editorial-grid">
          <FloatPanel className="hero-title-region" depth={0.9}>
            <div className="hero-editorial-grid__left">
              <div className="hero-eyebrow-line">
                <span className="editorial-index num-tabular">01</span>
                <span className="pulse-beacon is-live">
                  <span className="pulse-beacon__core" />
                  <span className="pulse-beacon__ring" />
                </span>
                <span>{isStateLoaded ? t.hero.liveOnAir : t.hero.connecting}</span>
                <span className="hero-eyebrow-sep">/</span>
                <span className="hero-eyebrow-tag-slot">
                  <DecodeText text={activeGenreTag} className="hero-eyebrow-tag" />
                </span>
                {introFold.button(t.player.intro)}
              </div>
              <div {...introFold.panel}>
              <div className="hero-title-stage">
                <AtollSplitHeading
                  as={primaryHeading ? "h1" : "h2"}
                  text="ToniVecherRadio"
                  className="hero-display-title"
                  immediate
                  ready={bootReady}
                  delay={0.08}
                />
              </div>
              <p className="hero-lead-copy">{t.hero.lead}</p>
              </div>
              {stateError && (
                <p className="auth-error-box" role="alert">
                  {stateError}{' '}
                  <button type="button" onClick={onRetryState}>
                    {t.retryShort}
                  </button>
                </p>
              )}
              {audioError && (
                <p className="auth-error-box" role="alert">
                  {audioError}{' '}
                  <button type="button" onClick={onRetryAudio}>
                    {t.retryShort}
                  </button>
                </p>
              )}
            </div>
          </FloatPanel>

          <div className="record-stage">
            <button type="button" className="record-expand" aria-label={t.player.focus}
              title={t.player.focus} aria-haspopup="dialog" onClick={onFocusRecord}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6" />
              </svg>
            </button>
          </div>

          {/* Transport Cluster & Custom Glass Volume Ribbon */}
          <FloatPanel className="hero-control-region" depth={0.7}>
            <div className="hero-transport-cluster">
              <div className={`sync-chip is-${syncView.tone}`} data-sync-state={syncSnapshot.state}>
                <span className="sync-chip__led" aria-hidden="true" />
                <span className="sync-chip__text num-tabular" aria-hidden="true">
                  {syncView.label}
                </span>
                <span className="visually-hidden" role="status" aria-live="polite">
                  {syncView.announce}
                </span>
              </div>

              <AttractPlayButton
                isPlaying={isPlaying}
                onClick={onTogglePlay}
                className={`magnetic-cta magnetic-cta--hero button-circle button-circle--hero ${isPlaying ? 'is-playing' : ''}`}
                ariaLabel={isPlaying ? t.hero.pauseAria : t.hero.playAria}
              >
                <span className="magnetic-cta__halo" aria-hidden="true" />
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={isPlaying ? 'pause' : 'play'}
                    className="transport-button-content"
                    aria-hidden="true"
                    initial={{ opacity: 0, y: reducedMotion ? 0 : 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: reducedMotion ? 0 : -5 }}
                    transition={{ duration: reducedMotion ? 0 : 0.14 }}
                  >
                    <span className="magnetic-cta__label">
                      {isPlaying ? t.hero.pauseLabel : t.hero.playLabel}
                    </span>
                    <span className="magnetic-cta__pod button-circle__icon-wrap">
                      <span className="button-circle__base-icon">
                        {isPlaying ? <PauseSignalIcon size={16} /> : <PlaySignalIcon size={16} />}
                      </span>
                      <span className="button-circle__mask-icon">
                        {isPlaying ? <PauseSignalIcon size={16} /> : <PlaySignalIcon size={16} />}
                      </span>
                    </span>
                  </motion.span>
                </AnimatePresence>
              </AttractPlayButton>

              <div className="hero-secondary-controls">
                {onEnterWaves && (
                  <button type="button" className="glass-pill-btn wave-entry" onClick={onEnterWaves}
                    aria-label={t.waves.enter} title={t.waves.enter}>
                    <svg width="20" height="18" viewBox="0 0 24 20" fill="none" stroke="currentColor"
                      strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                      <path d="M2 7Q7 1 12 7T22 7M2 13Q7 7 12 13T22 13" />
                    </svg>
                    <span>{t.waves.name}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="glass-pill-btn living-hover-btn"
                  onClick={onResyncLive}
                  title={t.hero.resyncTitle}
                >
                  <span className="living-icon-wiggle">
                    <ResyncLiveIcon size={15} />
                  </span>
                  <SlideLabel text={t.hero.resyncLabel} />
                </button>

                <span
                  className="hero-arch-vert-sep"
                  data-hero-vertical-line=""
                  aria-hidden="true"
                />

                <div className="glass-volume-control">
                  <VolumeDspIcon size={16} />
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label={t.hero.volumeAria}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={masterGain}
                    aria-valuetext={`${masterGain}%`}
                    className="glass-volume-ribbon"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      updateVolumeFromClientX(e.currentTarget, e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
                        return;
                      }
                      updateVolumeFromClientX(e.currentTarget, e.clientX);
                    }}
                    onPointerUp={releaseVolumeCapture}
                    onPointerCancel={releaseVolumeCapture}
                    onLostPointerCapture={releaseVolumeCapture}
                    onKeyDown={(e) => {
                      const next = sliderKeyValue(e.key, masterGain, 0, 100, 5, 10);
                      if (next === undefined) return;
                      e.preventDefault();
                      onMasterGainChange(next);
                    }}
                  >
                    <span
                      className="glass-volume-ribbon__fill"
                      style={{ width: `${masterGain}%` }}
                    />
                    <span
                      className="glass-volume-ribbon__thumb"
                      style={{ left: `calc(${masterGain}% - 6px)` }}
                    />
                  </div>
                  <span className="glass-volume-val num-tabular">
                    <RollingNumber value={`${masterGain}%`} />
                  </span>
                </div>
              </div>
            </div>
          </FloatPanel>
        </div>

        <div
          className="atoll-arch-line atoll-arch-line--hero"
          data-hero-first-line=""
          aria-hidden="true"
        />
      </div>

      <WaveformTimeline
        peaks={peaks}
        heatmap={heatmap}
        durationSec={durationSec}
        positionSec={positionSec}
        moments={moments}
        isPlaying={isPlaying}
        onDropMoment={onDropMoment}
        onLikeMoment={onLikeMoment}
        renderReactionIcon={renderReactionIcon}
      />
    </section>
  );
};
