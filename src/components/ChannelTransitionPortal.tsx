import { useEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { resolveChannelPortalCopy } from '../constants/ascii';
import { CHANNEL_ORDER } from '../constants/radio';
import { useI18n } from '../i18n/I18nContext';
import '../styles/deep-portal.css';

export interface ChannelTransition {
  fromChannelId: string;
  toChannelId: string;
  nonce: number;
}

interface Props {
  transition: ChannelTransition | null;
  onComplete: () => void;
}

const stationOrder: readonly string[] = CHANNEL_ORDER;
const duration = 1360;

// Leave the studio film in its own renderer. Only the light and typography move over it.
export function ChannelTransitionPortal({ transition, onComplete }: Props) {
  const { locale, t, channelsCopy } = useI18n();
  const complete = useRef(onComplete);
  complete.current = onComplete;

  useEffect(() => {
    if (!transition) return;
    const finish = () => complete.current();
    const timer = window.setTimeout(finish, duration);
    const hide = () => {
      if (document.hidden) finish();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [transition]);

  if (!transition) return null;
  const { fromChannelId, toChannelId, nonce } = transition;
  const copy = resolveChannelPortalCopy(toChannelId, locale);
  const reverse = stationOrder.indexOf(toChannelId) < stationOrder.indexOf(fromChannelId);
  const style = {
    '--duration': duration + 'ms',
    '--offset': reverse ? '-32px' : '32px',
    '--ink': copy.textHex,
    '--shade': copy.bgHex,
    '--light': copy.accentHex,
  } as CSSProperties;

  return createPortal(
    <div
      key={nonce}
      className="channel-transition-portal"
      style={style}
      data-reverse={reverse || undefined}
      role="status"
      aria-label={t.lounge.portalAria(copy.title)}
    >
      <div className="channel-transition-portal__light" aria-hidden="true" />
      <div className="channel-transition-portal__hud">
        <div className="channel-transition-portal__title">
          {channelsCopy[toChannelId]?.name || copy.title}
        </div>
        <span>{channelsCopy[toChannelId]?.genreTags[toChannelId === 'ch-main' ? 1 : 0]}</span>
      </div>
    </div>,
    document.body
  );
}
