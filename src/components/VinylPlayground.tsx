import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { CreatorCredit } from './CreatorCredit';

export function createWaveInput() {
  return { x: 0, y: 0, depth: 0, held: false, motion: 0, tap: 0, release: 0 };
}
export type WaveInput = ReturnType<typeof createWaveInput>;

interface Props {
  input: WaveInput;
  channelId: string;
  onChannel: (id: string) => void;
  playing: boolean;
  onTogglePlay: () => void;
  backLabel: string;
  automatic: boolean;
  onToggleAutomatic: () => void;
  onExit: () => void;
}

const clamp = (n: number) => Math.max(-1, Math.min(1, n));

export function VinylPlayground({
  input, channelId, onChannel, playing, onTogglePlay, backLabel, automatic, onToggleAutomatic, onExit,
}: Props) {
  const { t, locale, channelsCopy } = useI18n();
  const playLabel = playing ? (locale === 'ru' ? 'Пауза' : 'Pause') : (locale === 'ru' ? 'Слушать' : 'Play');
  const surface = useRef<HTMLDivElement>(null);
  const owner = useRef<number | null>(null);
  const touches = useRef(new Map<number, [number, number]>());
  const pinch = useRef({ span: 0, depth: 0 });
  const [full, setFull] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [showHint, setShowHint] = useState(true);

  useEffect(() => {
    const field = surface.current!;
    const stage = field.closest<HTMLElement>('.spatial-root')!;
    const sync = () => setFull(document.fullscreenElement === stage);
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      input.depth = clamp(input.depth - event.deltaY * (event.deltaMode ? .06 : .002));
    };
    const previous = document.activeElement;
    const hintTimer = window.setTimeout(() => setShowHint(false), 8800);
    field.focus({ preventScroll: true });
    field.addEventListener('wheel', wheel, { passive: false });
    document.addEventListener('fullscreenchange', sync);
    sync();
    return () => {
      window.clearTimeout(hintTimer);
      document.removeEventListener('fullscreenchange', sync);
      field.removeEventListener('wheel', wheel);
      if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
      Object.assign(input, createWaveInput());
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [input]);

  useEffect(() => {
    if (!full) {
      setQuiet(false);
      return;
    }
    let timer: number;
    const reveal = () => {
      setQuiet(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setQuiet(true), 3200);
    };
    const nearControls = (event: PointerEvent) => {
      if (event.clientY < 110) reveal();
    };
    reveal();
    window.addEventListener('pointermove', nearControls, true);
    window.addEventListener('pointerdown', reveal, true);
    window.addEventListener('keydown', reveal);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', nearControls, true);
      window.removeEventListener('pointerdown', reveal, true);
      window.removeEventListener('keydown', reveal);
    };
  }, [full]);

  const span = () => {
    const [a, b] = touches.current.values();
    return Math.max(12, Math.hypot(a[0] - b[0], a[1] - b[1]));
  };

  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const b = event.currentTarget.getBoundingClientRect();
    input.x = clamp(2 * (event.clientX - b.left) / b.width - 1);
    input.y = clamp(1 - 2 * (event.clientY - b.top) / b.height);
    input.motion++;
  };

  const release = (event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (!touches.current.delete(event.pointerId)) return;
    if (touches.current.size > 0) {
      owner.current = touches.current.keys().next().value ?? null;
      return;
    }
    owner.current = null;
    input.held = false;
    input.release++;
  };

  const toggleFull = async () => {
    const stage = surface.current?.closest<HTMLElement>('.spatial-root');
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      // Embedded browsers can refuse a fullscreen request. The in-page view stays interactive.
      setFull(document.fullscreenElement === stage);
    }
  };

  return (
    <div className="wave-room" data-lenis-prevent="" data-quiet={quiet || undefined}>
      <div
        ref={surface}
        className="wave-field"
        tabIndex={0}
        role="application"
        aria-label={t.waves.name}
        aria-description={t.waves.keys}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.button !== 0 || touches.current.size >= 2) return;
          touches.current.set(e.pointerId, [e.clientX, e.clientY]);
          e.currentTarget.setPointerCapture(e.pointerId);
          if (touches.current.size === 2) {
            pinch.current = { span: span(), depth: input.depth };
            return;
          }
          owner.current = e.pointerId;
          point(e);
          input.held = true;
          input.tap++;
          setShowHint(false);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          if (touches.current.has(e.pointerId)) {
            touches.current.set(e.pointerId, [e.clientX, e.clientY]);
            if (touches.current.size === 2) {
              input.depth = clamp(pinch.current.depth + 1.45 * Math.log(span() / pinch.current.span));
              return;
            }
          }
          if (owner.current === e.pointerId || (owner.current === null && e.pointerType === 'mouse')) point(e);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          switch (e.key) {
            case 'ArrowRight': input.x = clamp(input.x + .12); break;
            case 'ArrowLeft': input.x = clamp(input.x - .12); break;
            case 'ArrowUp': input.y = clamp(input.y + .12); break;
            case 'ArrowDown': input.y = clamp(input.y - .12); break;
            case '+': case '=': input.depth = clamp(input.depth + .2); break;
            case '-': input.depth = clamp(input.depth - .2); break;
            case ' ':
              if (!e.repeat) input.tap++;
              break;
            default: return;
          }
          e.preventDefault();
          input.motion++;
          setShowHint(false);
        }}
      />
      <div className="vinyl-caption">
        <div className="wave-station">
          ToniVecherRadio
          <label className="wave-channel">
            <span key={channelId}>{channelsCopy[channelId]?.name}</span>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M2 4l4 4 4-4" />
            </svg>
            <select aria-label={t.header.channelsAria} value={channelId}
              onChange={event => onChannel(event.target.value)}>
              {Object.entries(channelsCopy).map(([id, ch]) => (
                <option key={id} value={id}>{ch.name}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="wave-actions">
          <button type="button" className="wave-play" onClick={onTogglePlay} aria-label={playLabel} title={playLabel}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d={playing ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3.2v17.6L21 12z'} />
            </svg>
          </button>
          <button type="button" className="wave-auto" aria-pressed={automatic}
            aria-label={t.waves.automatic} title={t.waves.automatic} onClick={onToggleAutomatic}>
            <span aria-hidden="true" />{t.waves.auto}
          </button>
          {document.fullscreenEnabled && (
            <button type="button" className="wave-expand" onClick={toggleFull}
              aria-label={full ? t.waves.shrink : t.waves.full} title={full ? t.waves.shrink : t.waves.full}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={full ? 'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
              </svg>
            </button>
          )}
          <button type="button" className="wave-back" onClick={onExit}>
            <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 9H3m5-5L3 9l5 5" />
            </svg>
            {backLabel}
          </button>
        </div>
      </div>
      {showHint && <div className="wave-hint" aria-hidden="true">{t.waves.hint}</div>}
      <CreatorCredit className="wave-credit" />
    </div>
  );
}
