import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useI18n } from '../i18n/I18nContext';
import { safeStorage } from '../utils/storage';

type Part = 'intro' | 'timeline' | 'marks' | 'sound' | 'profiles' | 'bands' | 'spectrum' |
  'effects' | 'channels' | 'note' | 'chat' | 'dock';

// Keep the original controls mounted: closing a panel must never clear a draft or restart DSP.
export function usePlayerFold(part: Part) {
  const { t } = useI18n();
  const id = useId();
  const key = 'radiotv_fold_' + part;
  const [closed, setClosed] = useState(() => safeStorage.getItem(key) === '1');
  const pending = useRef(false);

  useLayoutEffect(() => {
    if (!pending.current) return;
    pending.current = false;
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(frame);
  }, [closed]);

  const toggle = () => {
    pending.current = true;
    safeStorage.setItem(key, closed ? '0' : '1');
    setClosed(!closed);
  };
  const button = (label: string, showLabel = false) => {
    const action = closed ? t.player.expand(label) : t.player.collapse(label);
    return (
      <button type="button" className={showLabel ? 'player-fold player-fold--row' : 'player-fold'}
        data-fold={part} aria-expanded={!closed} aria-controls={id} title={action}
        aria-label={action} onClick={toggle}>
        {showLabel && <span>{label}</span>}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    );
  };
  return { closed, button, panel: { id, hidden: closed, 'data-fold-body': part } };
}
