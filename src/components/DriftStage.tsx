import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CHANNEL_ORDER } from '../constants/radio';
import { useI18n } from '../i18n/I18nContext';
import type {
  CabinProjectionFrame,
  CameraMode,
  LockedCabinTarget,
  SceneHandle,
  SceneInput,
  SceneOptions,
} from '../river/scene';
import type { VinylSource } from '../audio/grooveEnvelope';
import { localizeSetCode } from '../i18n/translations';
import { formatTimecode } from '../utils/pow';
import { safeStorage } from '../utils/storage';
import { LanguageSwitcher } from './LanguageSwitcher';
import { RadioMark } from './RadioMark';
import { CreatorCredit } from './CreatorCredit';
import { CabinGlassStage, OrbitalCallout } from './CabinGlassStage';
import '../styles/drift.css';

const icons = {
  play: <path fill="currentColor" stroke="none" d="M6 3.2v17.6L21 12z" />,
  pause: <path fill="currentColor" stroke="none" d="M5 4h5v16H5zm9 0h5v16h-5z" />,
  volume: <path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14" />,
  mute: <path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6" />,
  eq: <path d="M5 3v6m0 4v8m7-18v11m0 4v3m7-18v3m0 4v11M2.5 9h5m2 8h5m2-10h5" />,
  chat: (
    <path d="M6 18H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-5 4zM7 9h10m-10 4h6" />
  ),
  heart: <path d="M12 20C8 17 2 13 2 8.5a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4.5-6 8.5-10 11.5z" />,
  close: <path d="M5 5l14 14m0-14L5 19" />,
  down: <path d="M5 9l7 7 7-7" />,
  left: <path d="M20 12H4m7-7-7 7 7 7" />,
  right: <path d="M4 12h16m-7-7 7 7-7 7" />,
  hide: <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" />,
  back: <path d="M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6" />,
  reset: <path d="M4 10a8.3 8.3 0 1 1 1 7M4 4v6h6" />,
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  wave: <path d="M2 12h2l2-6 3 13 3-16 3 16 3-11 2 4h2" />,
  camera: <path d="M5 5.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM16 10l6-3.5v11L16 14" />,
  auto: <path d="M3 11a9 9 0 0 1 15-5l2 2m0-5v5h-5m6 5a9 9 0 0 1-15 5l-2-2m0 5v-5h5" />,
  face: <path d="M3 14v-3a9 9 0 1 1 18 0v3M3 14a2 2 0 0 1 2-2h2v8H5a2 2 0 0 1-2-2zm18 0a2 2 0 0 0-2-2h-2v8h2a2 2 0 0 0 2-2z" />,
  floor: <path d="M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM5 20a7 6 0 0 1 14 0M18 5a3.5 3.5 0 0 1 0 6.5m2 3a5 5 0 0 1 2.5 4M6 5a3.5 3.5 0 0 0 0 6.5m-2 3a5 5 0 0 0-2.5 4" />,
  check: <path d="m5 12 4.5 4.5L19 7" />,
  deck: <path d="M7 6a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm10 1a2 2 0 1 1 0-4 2 2 0 0 1 0 4zM1 7l5 3 6-2m-6 2 2 5-4 6m4-6 4 5m2-10 4 1 4-5m-4 5-2 5-2 6m2-6 5 5" />,
  roof: <path d="M10 4a2 2 0 1 1 4 0 2 2 0 0 1-4 0zM4 5l7 4 4-1 5-5m-9 6 2 5-5 5m5-5 3 5M3 22h18" />,
  ship: <path d="M5 11V6h14v5M9 6V3h6v3m-9 11L3 12l9-3 9 3-3 5m-6-8v8M2 20q2.5 2 5 0t5 0 5 0 5 0" />,
  form: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <ellipse cx="12" cy="12" rx="11" ry="3.3" transform="rotate(-32 12 12)" />
    </>
  ),
  train: (
    <>
      <rect x="5" y="2.7" width="14" height="15" rx="3" />
      <path d="M5 11h14M12 3v8M6 22l3-4m9 4-3-4M9 14.5h.2m5.6 0h.2" />
    </>
  ),
};

export function DriftIcon({ name, size = 21 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.6}
    >
      {icons[name]}
    </svg>
  );
}

const stations: readonly string[] = CHANNEL_ORDER;
const cameras: readonly CameraMode[] = ['auto', 'face', 'hands', 'floor', 'deck', 'roof', 'ship', 'train'];
const cycles = [1, 2, 4, 8];
const signatureForms = [
  [0, 1],
  [3, 5],
  [4, 2],
];
const caption = {
  enter: (d: number) => ({ opacity: 0, x: d * 32, y: 7 }),
  present: {
    opacity: 1,
    x: 0,
    y: 0,
    transition: { duration: 0.58, delay: 0.12, ease: [0.2, 0.8, 0.2, 1] as const },
  },
  leave: (d: number) => ({ opacity: 0, x: -d * 18, y: -4, transition: { duration: 0.21 } }),
};
const shapes = {
  ru: ['Узел', 'Восьмёрка', 'Цветок', 'Кольцо', 'Петли', 'Сфера'],
  en: ['Knot', 'Figure eight', 'Flower', 'Ring', 'Loops', 'Sphere'],
};
const labels = {
  ru: {
    scene: 'Панорама',
    camera: 'Камера',
    views: {
      auto: 'Авто', face: 'DJ крупно', hands: 'Руки на пульте', floor: 'Из-за плеча',
      deck: 'Танцы на палубе', roof: 'Танцы на вагонах', ship: 'Корабль целиком', train: 'Поезд целиком',
    },
    deckCuts: ['Предыдущий вид палубы', 'Следующий вид палубы'],
    roofCuts: ['Предыдущая танцовщица', 'Следующая танцовщица'],
    resumeCamera: 'Вернуть автоматическую камеру',
    train: 'Остановить поезд',
    resume: 'Продолжить путь',
    menu: 'Меню',
    close: 'Закрыть',
    form: 'Форма',
    auto: 'Автосмена форм',
    spin: 'Вращай форму',
    size: 'Размер',
    grain: 'Рельеф',
    spectrum: 'Спектр на линии',
    show: 'Показать форму',
    reset: 'Сбросить форму',
    prev: 'Предыдущая форма',
    next: 'Следующая форма',
    hint: 'Потяни, чтобы повернуть. Двойное нажатие вернёт исходный вид.',
    motion: 'Движение сцены',
    sky: 'Смена дня и ночи',
    tuning: 'Подключение...',
    pace: 'Полный цикл',
    min: 'мин',
    car: 'Вернуться в вагон',
    live: 'В эфире',
    sync: 'К прямому эфиру',
    play: 'Слушать',
    pause: 'Пауза',
    mute: 'Выключить звук',
    unmute: 'Включить звук',
    volume: 'Громкость',
    hide: 'Скрыть интерфейс',
    reveal: 'Вернуть интерфейс',
    mark: 'Отметить момент',
    chat: 'Чат канала',
    eq: 'Эквалайзер',
    retry: 'Повторить',
    restore: 'Загрузить 3D заново',
  },
  en: {
    scene: 'Panorama',
    camera: 'Camera',
    views: {
      auto: 'Auto', face: 'DJ close-up', hands: 'Hands on decks', floor: 'Over the shoulder',
      deck: 'Deck dancers', roof: 'Train dancers', ship: 'Full ship', train: 'Full train',
    },
    deckCuts: ['Previous deck view', 'Next deck view'],
    roofCuts: ['Previous dancer', 'Next dancer'],
    resumeCamera: 'Resume automatic camera',
    train: 'Stop the train',
    resume: 'Resume train',
    menu: 'Menu',
    close: 'Close',
    form: 'Shape',
    auto: 'Cycle shapes',
    spin: 'Rotate the shape',
    size: 'Size',
    grain: 'Texture',
    spectrum: 'Show spectrum',
    show: 'Show shape',
    reset: 'Reset shape',
    prev: 'Previous shape',
    next: 'Next shape',
    hint: 'Drag to rotate. Double tap to reset.',
    motion: 'Scene motion',
    sky: 'Day and night',
    tuning: 'Tuning in...',
    pace: 'Full cycle',
    min: 'min',
    car: 'Back to the train car',
    live: 'On air',
    sync: 'Jump to live',
    play: 'Play',
    pause: 'Pause',
    mute: 'Mute',
    unmute: 'Unmute',
    volume: 'Volume',
    hide: 'Hide controls',
    reveal: 'Show controls',
    mark: 'Mark a moment',
    chat: 'Channel chat',
    eq: 'Equalizer',
    retry: 'Retry',
    restore: 'Reload 3D',
  },
};
export type StudioTarget = 'chat' | 'marks' | 'sound';
interface Props extends VinylSource {
  visible: boolean;
  preparing: boolean;
  onBoot: (event: import('../utils/boot').SceneEvent) => void;
  playing: boolean;
  reducedMotion: boolean;
  position: number;
  duration: number;
  code: string;
  volume: number;
  error: string;
  onVolume: (volume: number) => void;
  onChannel: (id: string) => void;
  onToggle: () => void;
  onRetry: () => void;
  onSync: () => void;
  onStudio: (target: StudioTarget) => void;
  onIntro: () => void;
}
const defaultShape = { zoom: 1, texture: 0.8, auto: true, form: 0, showForm: true };
const switches = ['auto', 'showForm', 'spectrum', 'skyPaused', 'stopped', 'reduced'] as const;
const key = (name: string) => 'radiotv_drift_' + name;

function initialOptions(): SceneOptions {
  const minutes = Number(safeStorage.getItem(key('skyMinutes')));
  const values: SceneOptions = {
    ...defaultShape,
    camera: 'auto',
    cameraTake: 0,
    reduced: false,
    skyPaused: false,
    skyMinutes: cycles.includes(minutes) ? minutes : 2,
    spectrum: true,
    stopped: false,
    revision: 0,
  };
  for (const name of switches) {
    const saved = safeStorage.getItem(key(name));
    if (saved !== null) values[name] = saved === '1';
  }
  return values;
}

export function DriftStage(p: Props) {
  const { locale, channelsCopy, t } = useI18n();
  const l = labels[locale];
  const [settings, setSettings] = useState(initialOptions);
  const [render, setRender] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [attempt, retry] = useState(0);
  const [panel, setPanel] = useState<'menu' | 'form' | 'camera' | null>(null);
  const [clean, setClean] = useState(false);
  const [lockedCabin, setLockedCabin] = useState<LockedCabinTarget>(null);
  const [, setActiveSoloist] = useState<number | null>(null);
  const projectionSink = useRef<((frame: CabinProjectionFrame | null) => void) | null>(null);
  const consumeCabinEscape = useRef<(() => boolean) | null>(null);
  const selectCabinMode = (target: LockedCabinTarget) => {
    setPanel(null);
    setLockedCabin(target);
  };
  const root = useRef<HTMLElement>(null);
  const cameraToggle = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const bars = useRef<HTMLCanvasElement>(null);
  const player = useRef<SceneHandle | null>(null);
  const clocks = useRef({ train: 0, elapsed: 0, sky: 0 });
  const lastVolume = useRef(75);
  const restoreFocus = useRef(false);
  const ch = Math.max(0, stations.indexOf(p.channelId));
  const previous = useRef(ch);
  const direction = ch >= previous.current ? 1 : -1;
  useEffect(() => {
    if (previous.current === ch) return;
    previous.current = ch;
    // Keep a manually locked sculpture. Otherwise start this station's signature morph.
    setSettings((s) => {
      if (!s.auto || !s.showForm || s.reduced || p.reducedMotion) return s;
      const [primary, alternate] = signatureForms[ch];
      return { ...s, form: s.form === primary ? alternate : primary };
    });
  }, [ch, p.reducedMotion]);
  const options = useMemo<SceneInput>(
    () => ({
      ...settings,
      clean,
      lockedCabin,
      preparing: p.preparing,
      reduced: p.reducedMotion || settings.reduced,
      ch,
      getActiveAudio: p.getActiveAudio,
      channelId: p.channelId,
      setId: p.setId,
      playing: p.playing,
    }),
    [settings, clean, lockedCabin, p.preparing, p.reducedMotion, ch, p.getActiveAudio, p.channelId, p.setId, p.playing]
  );
  const update = (patch: Partial<SceneOptions>) => setSettings((s) => ({ ...s, ...patch }));
  const reset = () => setSettings((s) => ({ ...s, ...defaultShape, revision: s.revision + 1 }));
  const toggleForm = () => setPanel((v) => (v === 'form' ? null : 'form'));
  const cuts = settings.camera === 'deck' ? l.deckCuts : settings.camera === 'roof' ? l.roofCuts : null;
  const stepCamera = useCallback((step: number) => {
    setSettings((s) => ({ ...s, cameraTake: s.cameraTake + step }));
  }, []);
  const selectCamera = useCallback((camera: CameraMode) => {
    setSettings((s) => ({
      ...s, camera,
      cameraTake: s.camera === camera ? s.cameraTake : 0,
      stopped: camera === 'auto' ? false : s.stopped,
    }));
    setPanel(null);
    if (root.current?.querySelector('.drift-camera :focus, .drift-camera-auto:focus'))
      cameraToggle.current?.focus({ preventScroll: true });
  }, []);
  const actions = useRef({ options, select: p.onChannel, clean });
  actions.current = { options, select: p.onChannel, clean };

  useEffect(() => {
    safeStorage.setItem(key('skyMinutes'), String(settings.skyMinutes));
    for (const name of switches) safeStorage.setItem(key(name), settings[name] ? '1' : '0');
  }, [
    settings.auto,
    settings.showForm,
    settings.spectrum,
    settings.skyPaused,
    settings.skyMinutes,
    settings.stopped,
    settings.reduced,
  ]);

  useEffect(() => {
    if (!p.visible) return;
    let live = true;
    const report = p.onBoot;
    report({ type: 'start' });
    const failed = (error: unknown) => {
      if (live) {
        setRender('fallback');
        report({ type: 'fallback' });
        setPanel(null);
        console.warn('Panorama unavailable', error);
      }
    };
    setRender('loading');
    void import('../river/scene')
      .then(({ startScene }) => {
        if (!live || !host.current || !bars.current) return;
        const scene = startScene(host.current, bars.current, actions.current.options, clocks.current, {
          update,
          reset,
          failed,
          channel: (index) => actions.current.select(stations[index]),
          cabin: (index) => selectCabinMode(index),
          activeSoloist: setActiveSoloist,
          cabinProjection: (frame) => projectionSink.current?.(frame),
          editor: () => {
            if (!actions.current.clean) toggleForm();
          },
          dismiss: () => setPanel(null),
          asset: (name, loaded) => {
            if (live) report({ type: 'asset', name, loaded });
          },
          lost: (lost) => {
            if (!live) return;
            if (lost) report({ type: 'fallback' });
            setRender(lost ? 'fallback' : 'ready');
          },
        });
        player.current = scene;
        report(scene ? { type: 'asset', name: 'scene', loaded: true } : { type: 'fallback' });
        setRender(scene ? 'ready' : 'fallback');
      })
      .catch(failed);
    return () => {
      live = false;
      player.current?.destroy();
      player.current = null;
    };
  }, [p.visible, p.onBoot, attempt]);
  useEffect(() => {
    player.current?.update(options);
  }, [options]);
  useEffect(() => {
    if (!p.visible) {
      setPanel(null);
      setClean(false);
      setLockedCabin(null);
      setActiveSoloist(null);
      return;
    }
    const keydown = (event: KeyboardEvent) => {
      if (
        lockedCabin === null && render === 'ready' && !p.preparing && (!panel || panel === 'camera') &&
        !event.defaultPrevented && !event.repeat && !event.isComposing &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        !(event.target instanceof Element && event.target.closest(
          'input, textarea, select, [contenteditable], [role="textbox"], [role="dialog"]'
        ))
      ) {
        if (/^[0-7]$/.test(event.key)) {
          event.preventDefault();
          selectCamera(cameras[Number(event.key)]);
          return;
        }
        if (cuts && !panel && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault();
          stepCamera(event.key === 'ArrowLeft' ? -1 : 1);
          return;
        }
      }
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (consumeCabinEscape.current?.()) return;
      if (typeof lockedCabin === 'number') {
        setLockedCabin('train');
      } else if (lockedCabin === 'train') {
        setLockedCabin(null);
        window.requestAnimationFrame(() => {
          root.current
            ?.querySelector<HTMLButtonElement>('button.orbital-callout')
            ?.focus({ preventScroll: true });
        });
      } else if (panel) {
        root.current?.querySelector<HTMLButtonElement>('.drift-' + panel + '-toggle')?.focus();
        setPanel(null);
      } else if (clean) setClean(false);
    };
    const close = (e: PointerEvent) => {
      if (
        e.target instanceof Element &&
        !e.target.closest(
          '.drift-panel, .drift-menu-toggle, .drift-form-toggle, .drift-camera-toggle, .drift-tip, .drift-world'
        )
      )
        setPanel(null);
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('pointerdown', close);
    };
  }, [panel, clean, lockedCabin, p.visible, p.preparing, render, selectCamera, cuts, stepCamera]);
  useEffect(() => {
    if (!p.visible) return;
    if (clean || restoreFocus.current) {
      root.current
        ?.querySelector<HTMLButtonElement>(clean ? '.drift-reveal' : '.drift-clean')
        ?.focus({ preventScroll: true });
    }
    restoreFocus.current = clean;
  }, [p.visible, clean]);
  if (!p.visible) return null;
  const fallback = render === 'fallback';
  const manual = settings.camera !== 'auto';
  const train = settings.stopped ? l.resume : l.train;
  const channel = channelsCopy[p.channelId];
  const title = (s: string) => ({ 'aria-label': s, title: s });
  const showStudio = (target: StudioTarget) => {
    setPanel(null);
    p.onStudio(target);
  };
  const option = (name: string, pressed: boolean, action: () => void, disabled = false, cls = '') => (
    <button
      type="button"
      className={'drift-option ' + cls}
      aria-pressed={pressed}
      onClick={action}
      disabled={disabled}
    >
      {name}
      <i />
    </button>
  );
  const mute = () => {
    if (p.volume > 0) {
      lastVolume.current = p.volume;
      p.onVolume(0);
    } else p.onVolume(lastVolume.current);
  };
  return (
    <main
      className="drift-stage"
      ref={root}
      data-ch={ch}
      data-camera={settings.camera}
      data-render={render}
      data-clean={clean || undefined}
      data-cabin={lockedCabin !== null || undefined}
      data-still={options.reduced || undefined}
      aria-label={l.scene}
      data-lenis-prevent=""
    >
      <div className="drift-viewport" ref={host} aria-hidden="true" />
      <div className="drift-chrome" inert={clean || lockedCabin !== null}>
        <header className="drift-header">
          <div className="drift-brand">
            <RadioMark size={32} />
            <span data-target-heading="">ToniVecherRadio</span>
          </div>
          <button
            className="drift-form-toggle"
            {...title(l.form)}
            aria-expanded={panel === 'form'}
            onClick={toggleForm}
            disabled={fallback}
          >
            <DriftIcon name="form" />
            <span>{l.form}</span>
            <DriftIcon name="down" size={15} />
          </button>
          <div
            className="drift-camera"
            onBlur={(e) => {
              if (panel === 'camera' && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
                setPanel(null);
            }}
          >
            <button
              ref={cameraToggle}
              className="drift-camera-toggle"
              {...title(l.camera + ' · ' + l.views[settings.camera])}
              aria-expanded={panel === 'camera'}
              aria-controls={panel === 'camera' ? 'drift-cameras' : undefined}
              disabled={render !== 'ready'}
              onClick={() => setPanel(panel === 'camera' ? null : 'camera')}
            >
              <DriftIcon name="camera" />
              <span>{manual ? l.views[settings.camera] : l.camera}</span>
              <DriftIcon name="down" size={15} />
            </button>
            {panel === 'camera' && (
              <div id="drift-cameras" className="drift-panel drift-cameras" role="group" aria-label={l.camera}>
                {cameras.map((mode, index) => (
                  <button
                    key={mode}
                    aria-pressed={settings.camera === mode}
                    aria-keyshortcuts={String(index)}
                    onClick={() => selectCamera(mode)}
                  >
                    <DriftIcon name={mode === 'hands' ? 'eq' : mode} size={19} />
                    <span>{l.views[mode]}</span>
                    {settings.camera === mode && <DriftIcon name="check" size={17} />}
                    <kbd aria-hidden="true">{index}</kbd>
                  </button>
                ))}
              </div>
            )}
          </div>
          {manual ? (
            <button className="drift-camera-auto" {...title(l.resumeCamera)} onClick={() => selectCamera('auto')}>
              <DriftIcon name="auto" size={17} />
              <span>{l.views.auto}</span>
            </button>
          ) : (
            <button
              className="drift-train"
              {...title(train)}
              aria-pressed={settings.stopped}
              disabled={options.reduced || fallback}
              onClick={() => update({ stopped: !settings.stopped })}
            >
              <DriftIcon name="train" />
              <span>{train}</span>
            </button>
          )}
          <button
            className="drift-menu-toggle"
            {...title(panel === 'menu' ? l.close : l.menu)}
            aria-expanded={panel === 'menu'}
            onClick={() => setPanel(panel === 'menu' ? null : 'menu')}
          >
            <DriftIcon name={panel === 'menu' ? 'close' : 'menu'} />
          </button>
          {panel === 'form' && (
            <section className="drift-panel drift-shapes" aria-label={l.form}>
              <div className="drift-row">
                <strong>{l.form}</strong>
                <button {...title(l.reset)} onClick={reset}>
                  <DriftIcon name="reset" size={19} />
                </button>
                <button {...title(l.close)} onClick={() => setPanel(null)}>
                  <DriftIcon name="close" />
                </button>
              </div>
              <div className="drift-row drift-step">
                <button
                  {...title(l.prev)}
                  onClick={() => update({ form: (settings.form + 5) % 6, showForm: true })}
                >
                  <DriftIcon name="left" />
                </button>
                <span>{shapes[locale][settings.form]}</span>
                <button
                  {...title(l.next)}
                  onClick={() => update({ form: (settings.form + 1) % 6, showForm: true })}
                >
                  <DriftIcon name="right" />
                </button>
              </div>
              <label>
                {l.grain}
                <input
                  type="range"
                  min="0"
                  max="140"
                  value={Math.round(settings.texture * 100)}
                  onChange={(e) => update({ texture: +e.target.value / 100 })}
                />
              </label>
              <label>
                {l.size}
                <input
                  type="range"
                  min="62"
                  max="125"
                  value={Math.round(settings.zoom * 100)}
                  onChange={(e) => update({ zoom: +e.target.value / 100 })}
                />
              </label>
              {option(l.show, settings.showForm, () => update({ showForm: !settings.showForm }))}
              {option(
                l.auto,
                settings.auto && !options.reduced,
                () => update({ auto: !settings.auto }),
                options.reduced
              )}
              {option(
                l.spectrum,
                settings.spectrum && !options.reduced,
                () => update({ spectrum: !settings.spectrum }),
                options.reduced
              )}
              <p>{l.hint}</p>
            </section>
          )}
          {panel === 'menu' && (
            <section className="drift-panel drift-menu" aria-label={l.menu}>
              <div className="drift-row">
                <LanguageSwitcher />
                <button {...title(l.close)} onClick={() => setPanel(null)}>
                  <DriftIcon name="close" />
                </button>
              </div>
              <button
                onClick={() => {
                  setPanel(null);
                  p.onIntro();
                }}
              >
                {l.car}
                <DriftIcon name="train" size={18} />
              </button>
              {option(
                l.sky,
                !settings.skyPaused && !options.reduced && !fallback,
                () => update({ skyPaused: !settings.skyPaused }),
                options.reduced || fallback,
                'drift-sky'
              )}
              {!settings.skyPaused && !options.reduced && !fallback && (
                <div className="drift-pace" role="group" aria-label={l.pace}>
                  <span>{l.pace}</span>
                  {cycles.map((minutes) => (
                    <button
                      type="button"
                      key={minutes}
                      aria-pressed={settings.skyMinutes === minutes}
                      aria-label={minutes + ' ' + l.min}
                      onClick={() => update({ skyMinutes: minutes })}
                    >
                      {minutes}
                    </button>
                  ))}
                  <span>{l.min}</span>
                </div>
              )}
              {option(
                l.motion,
                !options.reduced && !fallback,
                () => update({ reduced: !settings.reduced }),
                p.reducedMotion || fallback
              )}
              {fallback && (
                <button onClick={() => retry((n) => n + 1)}>
                  {l.restore}
                  <DriftIcon name="reset" />
                </button>
              )}
              <label className="drift-compact-volume">
                {l.volume}
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={p.volume}
                  onChange={(e) => p.onVolume(+e.target.value)}
                />
              </label>
              <CreatorCredit className="drift-menu__credit" showArrow />
            </section>
          )}
        </header>
        <section className="drift-destination">
          <button className="drift-live" onClick={p.onSync} {...title(l.sync)}>
            <i />
            {l.live}
            {p.code && (
              <>
                <b>/</b>
                {localizeSetCode(p.code, locale)}
              </>
            )}
          </button>
          <div className="drift-caption" aria-live="polite" aria-atomic="true">
            <AnimatePresence initial={false} mode="popLayout" custom={direction}>
              <motion.div
                key={options.reduced ? 'static' : p.channelId}
                variants={caption}
                custom={direction}
                initial="enter"
                animate="present"
                exit="leave"
              >
                <h1>{channel?.name}</h1>
                <p>{channel?.genreTags[ch === 0 ? 1 : 0]}</p>
              </motion.div>
            </AnimatePresence>
          </div>
          {!fallback && (
            <OrbitalCallout
              disabled={fallback}
              onApproach={() => selectCabinMode('train')}
            />
          )}
        </section>
        {cuts && !panel && !fallback && (
          <div className="drift-camera-cuts" role="group" aria-label={l.views[settings.camera]}>
            {cuts.map((label, index) => (
              <button
                key={label}
                {...title(label)}
                aria-keyshortcuts={index ? 'ArrowRight' : 'ArrowLeft'}
                onClick={() => stepCamera(index ? 1 : -1)}
              >
                <DriftIcon name={index ? 'right' : 'left'} />
              </button>
            ))}
          </div>
        )}
        {p.error && (
          <div className="drift-error" role="alert">
            {p.error}
            <button onClick={p.onRetry}>{l.retry}</button>
          </div>
        )}
        <div className="drift-bottom">
          <nav className="drift-map" aria-label={t.header.channelsAria}>
            <canvas className="drift-spectrum" ref={bars} aria-hidden="true" />
            <div className="drift-marker" aria-hidden="true" />
            {stations.map((id, index) => (
              <button
                key={id}
                className="drift-channel"
                aria-pressed={p.channelId === id}
                title={channelsCopy[id].genreTags[index === 0 ? 1 : 0]}
                onClick={() => p.onChannel(id)}
              >
                <i />
                <span>{channelsCopy[id].name}</span>
              </button>
            ))}
          </nav>
          <div className="drift-controls">
            <button className="drift-play" {...title(p.playing ? l.pause : l.play)} onClick={p.onToggle}>
              <DriftIcon name={p.playing ? 'pause' : 'play'} size={31} />
            </button>
            <div className="drift-time">
              {p.duration > 0 ? (
                <>
                  {formatTimecode(p.position)}
                  <em>/</em>
                  <span>{formatTimecode(p.duration)}</span>
                </>
              ) : (
                l.tuning
              )}
            </div>
            <div className="drift-volume">
              <button {...title(p.volume ? l.mute : l.unmute)} onClick={mute}>
                <DriftIcon name={p.volume ? 'volume' : 'mute'} size={20} />
              </button>
              <input
                aria-label={l.volume}
                type="range"
                min="0"
                max="100"
                value={p.volume}
                onChange={(e) => p.onVolume(+e.target.value)}
              />
            </div>
            {!fallback && (
              <button className="drift-tip" onClick={toggleForm}>
                <DriftIcon name="form" size={19} />
                {l.spin}
              </button>
            )}
            <div className="drift-tools">
              <button {...title(l.mark)} onClick={() => showStudio('marks')}>
                <DriftIcon name="heart" size={22} />
              </button>
              <button {...title(l.chat)} onClick={() => showStudio('chat')}>
                <DriftIcon name="chat" size={22} />
              </button>
              <button {...title(l.eq)} onClick={() => showStudio('sound')}>
                <DriftIcon name="eq" size={22} />
              </button>
              <button
                className="drift-clean"
                {...title(l.hide)}
                onClick={() => {
                  setPanel(null);
                  setClean(true);
                }}
              >
                <DriftIcon name="hide" size={22} />
              </button>
            </div>
          </div>
          <CreatorCredit className="drift-credit" />
        </div>
      </div>
      {!fallback && !clean && (
        <CabinGlassStage
          mode={lockedCabin}
          reduced={options.reduced}
          sinkRef={projectionSink}
          escapeRef={consumeCabinEscape}
          onSelectMode={selectCabinMode}
          onReturnFocusToCallout={() => {
            window.requestAnimationFrame(() => {
              root.current
                ?.querySelector<HTMLButtonElement>('button.orbital-callout')
                ?.focus({ preventScroll: true });
            });
          }}
        />
      )}
      {clean && (
        <button className="drift-reveal" {...title(l.reveal)} onClick={() => setClean(false)}>
          <DriftIcon name="back" />
        </button>
      )}
    </main>
  );
}
