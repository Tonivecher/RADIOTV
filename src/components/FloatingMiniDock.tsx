import { usePlayerFold } from './PlayerFold';
import React, { useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useAtollScrollContext } from '../hooks/useAtollScroll';
import { useI18n } from '../i18n/I18nContext';
import { ReactionKind } from '../types/radio';
import { formatTimecode } from '../utils/pow';
import { PauseSignalIcon, PlaySignalIcon } from './icons/RadioIcons';
import { LinkLadder } from './living/LinkLadder';
import { RollingNumber } from './living/RollingNumber';

interface FloatingMiniDockProps {
  visible: boolean;
  isPlaying: boolean;
  channelId: string;
  positionSec: number;
  onTogglePlay: () => void;
  onDropQuickMoment: (timestampSec: number) => Promise<void>;
  renderReactionIcon: (kind: ReactionKind, size?: number) => React.ReactNode;
}

/**
 * Smart Atoll Bottom Bar (`initBottomBarLenis` in `main.js` lines 2067-2088):
 * Driven by Lenis direction & velocity — hides smoothly on downward scroll past first screen,
 * and glides out immediately on `--power4-out` at the slightest upward movement (`dir === -1 && |v| > 0.05`).
 */
export const FloatingMiniDock: React.FC<FloatingMiniDockProps> = ({
  visible,
  isPlaying,
  channelId,
  positionSec,
  onTogglePlay,
  onDropQuickMoment,
  renderReactionIcon,
}) => {
  const reducedMotion = Boolean(useReducedMotion());
  const { t, channelsCopy } = useI18n();
  const dockFold = usePlayerFold('dock');
  const { scrollToTop } = useAtollScrollContext();
  const [dockError, setDockError] = useState('');

  const handleMarkClick = () => {
    setDockError('');
    void onDropQuickMoment(Math.floor(positionSec)).catch((error) => {
      setDockError(
        error instanceof Error ? error.message : t.dock.markFailed
      );
    });
  };

  return (
    <>
      {dockError && (
        <p className="auth-error-box dock-action-error" role="alert">
          {dockError}
        </p>
      )}
      <aside
        id="bottom-services-bar"
        className={`floating-mini-dock ${visible ? 'is-visible in-view' : ''}`}
        data-reduced={reducedMotion ? 'true' : undefined}
        aria-label={t.dock.aria}
        inert={!visible}
        aria-hidden={!visible}
      >
        <div className="floating-mini-dock__left">
          <button
            type="button"
            className="mini-dock-play-btn button-circle button-circle--solo"
            onClick={onTogglePlay}
            aria-label={isPlaying ? t.dock.pauseAria : t.dock.playAria}
          >
            <span className="button-circle__icon-wrap" aria-hidden="true">
              <span className="button-circle__base-icon">
                {isPlaying ? <PauseSignalIcon size={16} /> : <PlaySignalIcon size={16} />}
              </span>
              <span className="button-circle__mask-icon">
                {isPlaying ? <PauseSignalIcon size={16} /> : <PlaySignalIcon size={16} />}
              </span>
            </span>
          </button>
          <div className="mini-dock-meta">
            <strong>ToniVecherRadio</strong>
            <span className="num-tabular">
              {channelsCopy[channelId]?.name || t.dock.fallbackChannel} ·{' '}
              <RollingNumber value={formatTimecode(positionSec)} />
            </span>
          </div>
        </div>

        <div {...dockFold.panel} className="floating-mini-dock__right">
          <button
            type="button"
            className="glass-pill-btn living-hover-btn"
            onClick={handleMarkClick}
            aria-label={t.dock.mark}
          >
            {renderReactionIcon('fire', 14)}
            <LinkLadder text={t.dock.mark} />
          </button>
          <button
            type="button"
            className="glass-pill-btn living-hover-btn"
            onClick={scrollToTop}
          >
            <LinkLadder text={t.dock.top} />
          </button>
        </div>
        {dockFold.button(t.player.dock)}
      </aside>
    </>
  );
};
